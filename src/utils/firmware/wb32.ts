import {FirmwareError} from './errors';
import {flashBase, hex} from './images';
import {input, output, type UsbDevice} from './usb';
import {verifyBytes, type Progress} from './dfu';

// Westberry's ROM protocol uses bulk endpoint 1 and 256-byte flash pages.
export async function openWb32(device: UsbDevice) {
  const command = async (packet: Uint8Array, length: number) => {
    output(await device.transferOut(1, packet), packet.length);
    const reply = input(await device.transferIn(1, 1024));
    if (reply.byteLength < 2) throw new Error('Incomplete WB32 reply.');
    if (reply.getUint8(1))
      throw new FirmwareError('WB32 error 0x{{code}}.', {
        code: hex(reply.getUint8(1), 2),
      });
    if (reply.byteLength !== length)
      throw new Error('Invalid WB32 reply length.');
    return reply;
  };
  const info = await command(Uint8Array.of(1, 0), 16);
  if (info.getUint8(2) !== 13 || (info.getUint32(4, true) & 0x3fff) !== 0x2980)
    throw new Error('Unrecognized WB32 chip.');
  const capacity = info.getUint32(8, true);
  if (!capacity || capacity % 256)
    throw new Error('Invalid WB32 flash capacity.');
  const packet = (
    opcode: number,
    address: number,
    count: number,
    length: number,
  ) => {
    const bytes = new Uint8Array(length);
    const view = new DataView(bytes.buffer);
    bytes[0] = opcode;
    view.setUint32(4, address, true);
    if (length === 10) view.setUint16(8, count, true);
    else if (length >= 12) view.setUint32(8, count, true);
    return bytes;
  };
  const readPage = async (address: number) => {
    const reply = await command(packet(0x72, address, 256, 10), 258);
    return new DataView(reply.buffer, reply.byteOffset + 2, 256);
  };
  async function exit() {
    await command(packet(0x83, 1000, 0, 8), 2);
  }
  return {
    capacity,
    exit,
    erase: async (progress: Progress) => {
      progress('Erasing', 0, 1);
      const chipErase = packet(0x5e, 0, 0, 12);
      chipErase[1] = 0xf0;
      await command(chipErase, 2);
      const blank = new Uint8Array(256).fill(255);
      for (let offset = 0; offset < capacity; offset += 256) {
        verifyBytes(
          await readPage(flashBase + offset),
          blank,
          flashBase + offset,
        );
        progress('Verifying', offset + 256, capacity);
      }
    },
    write: async (
      image: Uint8Array,
      progress: Progress,
      alreadyErased = false,
    ) => {
      progress('Writing', 0, image.length);
      for (let offset = 0; offset < image.length; offset += 256) {
        const address = flashBase + offset;
        const bytes = image.subarray(offset, offset + 256);
        const frame = packet(0x6a, address, 256, 268);
        const page = frame.subarray(12);
        if (alreadyErased) page.fill(255);
        else if (bytes.length < 256) {
          const old = await readPage(address);
          page.set(new Uint8Array(old.buffer, old.byteOffset, 256));
        }
        page.set(bytes);
        if (!alreadyErased) await command(packet(0x5e, address, 1, 12), 2);
        await command(frame, 2);
        verifyBytes(await readPage(address), page, address);
        progress('Writing', offset + bytes.length, image.length);
      }
      progress('Restarting', 0, 1);
      await exit();
      return true;
    },
  };
}
