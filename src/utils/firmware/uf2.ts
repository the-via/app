import type {Progress} from './dfu';

const rp2040 = 0xe48bff56;
const rp2350 = [0xe48bff59, 0xe48bff5a, 0xe48bff5b];
const flash = 0x10000000;
export const maxUf2Size = 32 * 1024 * 1024;

// Keep UF2 framing intact for mass storage. Only flatten contiguous, base-address
// firmware for PICOBOOT, which bypasses the drive's family and address checks.
export function parseUf2(bytes: Uint8Array, chip?: 'RP2040' | 'RP2350') {
  if (!bytes.length || bytes.length % 512 || bytes.length > maxUf2Size)
    throw new Error('Invalid UF2 file size.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let count = bytes.length / 512;
  let family: number | undefined;
  const blocks = new Set<number>();
  const ranges: [number, number][] = [];
  const image = chip ? new Uint8Array(count * 256) : bytes;
  let dummy = false;
  for (let offset = 0; offset < bytes.length; offset += 512) {
    const word = (index: number) => view.getUint32(offset + index, true);
    if (
      word(0) !== 0x0a324655 ||
      word(4) !== 0x9e5d5157 ||
      word(508) !== 0x0ab16f30
    )
      throw new Error('Invalid UF2 block signature.');
    const flags = word(8),
      address = word(12),
      size = word(16),
      index = word(20);
    const id = flags & 0x2000 ? word(28) : 0;
    // picotool prepends an independent dummy block for erratum RP2350-E10.
    if (
      !offset &&
      id === 0xe48bff57 &&
      (flags & ~0x8000) === 0x2000 &&
      size === 256 &&
      !index &&
      word(24) === 2 &&
      bytes.subarray(32, 288).every((b) => b === 0xef)
    ) {
      dummy = true;
      count--;
      continue;
    }
    if (
      flags & ~0xe000 ||
      !size ||
      size > (flags & 0x4000 ? 452 : 476) ||
      address + size > 0x100000000 ||
      word(24) !== count ||
      index >= count ||
      blocks.has(index) ||
      (family !== undefined && family !== id)
    )
      throw new Error('Invalid, mixed or incomplete UF2 firmware.');
    family = id;
    blocks.add(index);
    ranges.push([address, address + size]);
    if (chip) {
      if (chip === 'RP2040' ? id !== rp2040 : !rp2350.includes(id))
        throw new Error(
          'The selected firmware is intended for a different processor. Please select the correct UF2 file for your keyboard.',
        );
      if (size !== 256 || address !== flash + index * 256)
        throw new Error('Select a complete, unpartitioned Pi flash image.');
      image.set(bytes.subarray(offset + 32, offset + 288), index * 256);
    }
  }
  if (dummy && !rp2350.includes(family!))
    throw new Error('Invalid RP2350 firmware.');
  ranges.sort((a, b) => a[0] - b[0]);
  if (ranges.some(([start], i) => i && start < ranges[i - 1][1]))
    throw new Error('Overlapping UF2 blocks.');
  return {image: chip ? image.subarray(0, count * 256) : image, family};
}

type DirectoryPicker = (options: {
  mode: 'readwrite';
}) => Promise<FileSystemDirectoryHandle>;
export const getDirectoryPicker = () =>
  (window as Window & {showDirectoryPicker?: DirectoryPicker})
    .showDirectoryPicker;

export async function copyUf2(
  bytes: Uint8Array,
  progress: Progress,
): Promise<'canceled' | 'copied' | 'unconfirmed'> {
  const pick = getDirectoryPicker();
  if (!pick)
    throw new Error('Directory selection is unavailable in this browser.');
  const drive = await pick.call(window, {mode: 'readwrite'}).catch((error) => {
    if (error instanceof DOMException && error.name === 'AbortError')
      return undefined;
    throw error;
  });
  if (!drive) return 'canceled';
  const {family} = parseUf2(bytes);
  const marker = await drive
    .getFileHandle('INFO_UF2.TXT')
    .catch(() => drive.getFileHandle('info_uf2.txt'))
    .catch(() => {
      throw new Error(
        'Select the root of a mounted UF2 bootloader drive containing INFO_UF2.TXT.',
      );
    });
  const info = await (await marker.getFile()).slice(0, 4096).text();
  if (!/UF2 Bootloader|^Board-ID:/im.test(info))
    throw new Error('Select the root of a mounted UF2 bootloader drive.');
  if (
    (/RP2040/i.test(info) && family !== rp2040) ||
    (/RP2350/i.test(info) && !rp2350.includes(family!))
  )
    throw new Error(
      'The selected firmware is intended for a different processor. Please select the correct UF2 file for your keyboard.',
    );
  const file = await drive.getFileHandle(
    'V' + crypto.randomUUID().slice(0, 7) + '.UF2',
    {create: true},
  );
  const writer = await file.createWritable();
  let finalChunk = false;
  try {
    progress('Copying', 0, bytes.length);
    for (let i = 0; i < bytes.length; i += 65536) {
      const chunk = bytes.subarray(i, i + 65536);
      finalChunk = i + chunk.length === bytes.length;
      await writer.write(chunk);
      progress('Copying', i + chunk.length, bytes.length);
    }
    progress('Finalizing', 1, 1);
    await writer.close();
    return 'copied';
  } catch (error) {
    await writer.abort().catch(() => undefined);
    // A UF2 loader can reboot as soon as the last block arrives, before
    // the browser finishes the write or commits the file on close.
    if (finalChunk) {
      try {
        const current = await marker.getFile();
        await current.slice(0, 1).arrayBuffer();
      } catch {
        return 'unconfirmed';
      }
    }
    throw error;
  }
}
