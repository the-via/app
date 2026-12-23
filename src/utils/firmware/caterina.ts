import {verifyBytes, type Progress} from './dfu';

interface Port {
  open(options: {baudRate: number}): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
}
interface Serial {
  requestPort(options: {
    filters: {usbVendorId: number; usbProductId: number}[];
  }): Promise<Port>;
}
export const getSerial = () =>
  (navigator as Navigator & {serial?: Serial}).serial;
export const caterinaCapacity = 0x7000;
// Caterina bootloader IDs from QMK Toolbox, excluding application serial ports.
const filters = [
  [0x1209, 0x2302],
  [0x1b4f, 0x9203],
  [0x1b4f, 0x9205],
  [0x1b4f, 0x9207],
  [0x1ffb, 0x0101],
  [0x2341, 0x0036],
  [0x2341, 0x0037],
  [0x239a, 0x000c],
  [0x239a, 0x000d],
  [0x239a, 0x000e],
  [0x2a03, 0x0036],
  [0x2a03, 0x0037],
  [0x2a03, 0x0040],
].map(([usbVendorId, usbProductId]) => ({usbVendorId, usbProductId}));

export async function flashCaterina(bytes: Uint8Array, progress: Progress) {
  const serial = getSerial();
  if (!serial) throw new Error('Web Serial is unavailable.');
  if (!bytes.length || bytes.length > caterinaCapacity || bytes.length % 2)
    throw new Error('Invalid Caterina application size.');
  const port = await serial.requestPort({filters}).catch((error) => {
    if (error instanceof DOMException && error.name === 'NotFoundError')
      return undefined;
    throw error;
  });
  if (!port) return false;
  await port.open({baudRate: 57600});
  try {
    const reader = port.readable.getReader();
    const writer = port.writable.getWriter();
    async function exchange(op: string, args: number[], length: number) {
      const timeout = setTimeout(
        () => void reader.cancel().catch(() => undefined),
        5000,
      );
      try {
        await writer.write(Uint8Array.of(op.charCodeAt(0), ...args));
        const response = new Uint8Array(length);
        for (let i = 0; i < length; ) {
          const {value, done} = await reader.read();
          if (done || !value?.length || i + value.length > length)
            throw new Error(
              'Caterina stopped responding. Reset the board and retry.',
            );
          response.set(value, i);
          i += value.length;
        }
        return response;
      } finally {
        clearTimeout(timeout);
      }
    }
    const ack = async (op: string, ...args: number[]) => {
      if ((await exchange(op, args, 1))[0] !== 13)
        throw new Error('Caterina rejected the command.');
    };
    try {
      // AVR109 returns the signature in reverse order. Check the MCU and
      // programming page size before sending any destructive command.
      const sig = await exchange('s', [], 3);
      const block = await exchange('b', [], 3);
      if (
        sig[0] !== 0x87 ||
        sig[1] !== 0x95 ||
        sig[2] !== 0x1e ||
        block[0] !== 89 ||
        block[1] !== 0 ||
        block[2] !== 128
      )
        throw new Error('Expected an ATmega32U4 Caterina bootloader.');
      await ack('P');
      progress('Erasing', 0, 1);
      await ack('e');
      for (const verify of [false, true]) {
        await ack('A', 0, 0);
        for (let i = 0; i < bytes.length; i += 128) {
          const page = bytes.subarray(i, i + 128);
          const args = [0, page.length, 70]; // big-endian size, flash memory ('F')
          if (verify) {
            const result = await exchange('g', args, page.length);
            verifyBytes(new DataView(result.buffer), page, i);
          } else await ack('B', ...args, ...page);
          progress(
            verify ? 'Verifying' : 'Writing',
            i + page.length,
            bytes.length,
          );
        }
      }
      progress('Restarting', 1, 1);
      await ack('L');
      await ack('E');
      return true;
    } finally {
      reader.releaseLock();
      writer.releaseLock();
    }
  } finally {
    await port.close().catch(() => undefined);
  }
}
