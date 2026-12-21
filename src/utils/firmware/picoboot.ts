import {input, output, type UsbDevice, type UsbAlternate} from './usb';
import {verifyBytes, type Progress} from './dfu';

// Raspberry Pi SDK boot/picoboot.h. A command has a 32-byte header, an
// optional data stage, then an acknowledgement in the opposite direction.
export function openPicoboot(device: UsbDevice, alt: UsbAlternate) {
  const endpoint = (direction: string) =>
    alt.endpoints.find(
      (ep) => ep.direction === direction && ep.type === 'bulk',
    )!.endpointNumber;
  const rx = endpoint('in'),
    tx = endpoint('out');
  let token = 0;
  async function send(data: Uint8Array) {
    output(await device.transferOut(tx, data), data.length);
  }
  async function command(
    id: number,
    args: number[] = [],
    payload?: Uint8Array,
  ) {
    const header = new Uint8Array(32);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x431fd10b, true);
    view.setUint32(4, ++token, true);
    header[8] = id;
    header[9] = id === 1 ? 1 : args.length * 4;
    view.setUint32(12, payload?.length ?? 0, true);
    args.forEach((value, i) => view.setUint32(16 + i * 4, value, true));
    await send(header);
    if (id === 0x84 && payload) {
      const data = input(
        await device.transferIn(rx, payload.length),
        payload.length,
      );
      payload.set(
        new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
      );
      await send(new Uint8Array(1));
    } else {
      if (payload) await send(payload);
      input(await device.transferIn(rx, 1), 0);
    }
  }
  const exit = () =>
    device.productId === 3
      ? command(2, [0, 0, 500])
      : command(10, [0, 500, 0, 0]);
  const sector = 4096,
    base = 0x10000000;
  return {
    destination: 'BOOTSEL',
    capacity: 16 * 1024 * 1024,
    exit,
    async write(bytes: Uint8Array, progress: Progress) {
      if (bytes.length % 256) throw new Error('Invalid Pi firmware alignment.');
      await command(1, [1]);
      try {
        await command(6);
        progress('Writing', 0, bytes.length);
        for (let i = 0; i < bytes.length; i += sector) {
          const chunk = bytes.subarray(i, i + sector);
          await command(3, [base + i, sector]);
          await command(6);
          await command(5, [base + i, chunk.length], chunk);
          progress('Writing', i + chunk.length, bytes.length);
        }
        // The ROM reads flash in command mode, like picotool.
        await command(6);
        for (let i = 0; i < bytes.length; i += sector) {
          const chunk = bytes.subarray(i, i + sector);
          const readback = new Uint8Array(chunk.length);
          await command(0x84, [base + i, chunk.length], readback);
          verifyBytes(new DataView(readback.buffer), chunk, base + i);
          progress('Verifying', i + chunk.length, bytes.length);
        }
      } catch (e) {
        await command(1, [0]).catch(() => undefined);
        throw e;
      }
      progress('Restarting', 1, 1);
      await exit();
      return true;
    },
  };
}
