export interface Profile {
  name: string;
  vendorId: number;
  productId: number;
  protocol: 'picoboot' | 'dfuse' | 'standard' | 'avr' | 'wb32';
  alternate: number;
  capacity?: number;
  eepromSize?: number;
}

const avr = (
  name: string,
  productId: number,
  capacity: number,
  eepromSize: number,
): Profile => ({
  name,
  vendorId: 0x03eb,
  productId,
  protocol: 'avr',
  alternate: 0,
  capacity,
  eepromSize,
});

export const profiles: Profile[] = [
  {
    name: 'RP2040',
    vendorId: 0x2e8a,
    productId: 0x0003,
    protocol: 'picoboot',
    alternate: 0,
  },
  {
    name: 'RP2350',
    vendorId: 0x2e8a,
    productId: 0x000f,
    protocol: 'picoboot',
    alternate: 0,
  },
  {
    name: 'STM32 DFU',
    vendorId: 0x0483,
    productId: 0xdf11,
    protocol: 'dfuse',
    alternate: 0,
  },
  {
    name: 'APM32 DFU',
    vendorId: 0x314b,
    productId: 0x0106,
    protocol: 'dfuse',
    alternate: 0,
  },
  {
    name: 'AT32 DFU',
    vendorId: 0x2e3c,
    productId: 0xdf11,
    protocol: 'dfuse',
    alternate: 0,
  },
  {
    name: 'GD32V DFU',
    vendorId: 0x28e9,
    productId: 0x0189,
    protocol: 'dfuse',
    alternate: 0,
  },
  {
    name: 'STM32duino',
    vendorId: 0x1eaf,
    productId: 0x0003,
    protocol: 'standard',
    alternate: 2,
  },
  {
    name: 'Kiibohd DFU',
    vendorId: 0x1c11,
    productId: 0xb007,
    protocol: 'standard',
    alternate: 0,
  },
  {
    name: 'WB32 DFU',
    vendorId: 0x342d,
    productId: 0xdfa0,
    protocol: 'wb32',
    alternate: 0,
  },
  // Usable flash excludes the factory boot section, using the larger reservation for shared IDs.
  avr('ATmega32U4', 0x2ff4, 0x7000, 1024),
  avr('ATmega32U2', 0x2ff0, 0x7000, 1024),
  avr('ATmega32U6', 0x2ff2, 0x7000, 1024),
  avr('ATmega16U4', 0x2ff3, 0x3000, 512),
  avr('ATmega16U2', 0x2fef, 0x3000, 512),
  avr('ATmega8U2', 0x2fee, 0x1000, 512),
  avr('AT90USB1286/1287', 0x2ffb, 0x1e000, 4096),
  avr('AT90USB646/647', 0x2ff9, 0xe000, 2048),
  avr('AT90USB162', 0x2ffa, 0x3000, 512),
  avr('AT90USB82', 0x2ff7, 0x1000, 512),
];

export const flashBase = 0x08000000;
export const hex = (value: number, digits = 8) =>
  value.toString(16).toUpperCase().padStart(digits, '0');

export function parseHex(source: string, capacity: number) {
  const image = new Uint8Array(capacity).fill(0xff);
  const written = new Uint8Array(capacity);
  let base = 0,
    end = 0,
    eof = false;
  for (const raw of source.trim().split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (eof || !/^:(?:[\da-f]{2}){5,}$/i.test(line))
      throw new Error('Invalid Intel HEX record.');
    const record = Uint8Array.from(line.slice(1).match(/../g)!, (pair) =>
      parseInt(pair, 16),
    );
    const [count, high, low, type] = record;
    if (count + 5 !== record.length || record.reduce((a, b) => a + b, 0) & 0xff)
      throw new Error('Invalid Intel HEX length or checksum.');
    const offset = high * 256 + low;
    const data = record.subarray(4, 4 + count);
    if (type === 0) {
      const start = base + offset;
      if (start + count > capacity)
        throw new Error('Image exceeds application flash.');
      for (let i = 0; i < count; i++) {
        if (written[start + i] && image[start + i] !== data[i])
          throw new Error('Conflicting Intel HEX records.');
        written[start + i] = 1;
      }
      image.set(data, start);
      end = Math.max(end, start + count);
    } else if (type === 1 && count === 0 && !offset) {
      eof = true;
    } else if ((type === 2 || type === 4) && count === 2 && !offset) {
      base = (data[0] * 256 + data[1]) * (type === 2 ? 16 : 65536);
    } else if (!(count === 4 && !offset && (type === 3 || type === 5))) {
      throw new Error('Unsupported Intel HEX record.');
    }
  }
  if (
    !eof ||
    !end ||
    !written[0] ||
    !written[1] ||
    (image[0] === 255 && image[1] === 255)
  ) {
    throw new Error('Incomplete AVR application image.');
  }
  // AVR flash is programmed in words.
  return image.slice(0, end + (end % 2));
}

export function binaryPayload(bytes: Uint8Array, profile: Profile) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const size = bytes.length;
  if (
    size >= 16 &&
    bytes[size - 8] === 0x55 &&
    bytes[size - 7] === 0x46 &&
    bytes[size - 6] === 0x44
  ) {
    const vendor = view.getUint16(size - 12, true);
    const product = view.getUint16(size - 14, true);
    if (
      bytes[size - 5] !== 16 ||
      (vendor !== 0xffff && vendor !== profile.vendorId) ||
      (product !== 0xffff && product !== profile.productId)
    )
      throw new Error('DFU suffix does not match the bootloader.');
    let crc = 0xffffffff;
    for (const byte of bytes.subarray(0, size - 4)) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++)
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    if (crc >>> 0 !== view.getUint32(size - 4, true))
      throw new Error('Invalid DFU suffix checksum.');
    bytes = bytes.subarray(0, size - 16);
  }
  if (bytes.length < 8) throw new Error('Incomplete binary image.');
  return bytes;
}

export interface Sector {
  address: number;
  size: number;
  readable: boolean;
}
export function parseFlashMap(name: string) {
  // DfuSe alternate 0 describes internal flash in groups such as 04*016Kg.
  const [label, ...regions] = name.trim().split('/');
  if (
    !/^@\s*(internal flash|flash memory|embedded flash)\s*$/i.test(label) ||
    !regions.length ||
    regions.length % 2 !== 0
  )
    throw new Error('Unrecognized internal flash map.');
  const sectors: Sector[] = [];
  let address = flashBase;
  for (let region = 0; region < regions.length; region += 2) {
    const start = regions[region].trim();
    if (!/^0x[\da-f]+$/i.test(start) || Number(start) !== address) {
      if (sectors.length) return {sectors, complete: false};
      throw new Error('Unrecognized internal flash map.');
    }
    for (const group of regions[region + 1].split(',')) {
      const match = /^(\d+)\s*\*\s*(\d+)\s*([BKM]?)\s*([a-g])$/i.exec(
        group.trim(),
      );
      if (!match) throw new Error('Invalid flash sector descriptor.');
      const [, count, units, scale, permission] = match;
      const size =
        Number(units) * ({B: 1, K: 1024, M: 1048576}[scale.toUpperCase()] ?? 1);
      const flags = permission.toLowerCase().charCodeAt(0) - 96;
      if ((flags & 6) !== 6) {
        if (sectors.length) return {sectors, complete: false};
        throw new Error('Internal flash is not writable.');
      }
      if (
        !size ||
        !Number(count) ||
        sectors.length + Number(count) > 32768 ||
        address + size * Number(count) > 0x100000000
      )
        throw new Error('Invalid flash sector range.');
      for (let i = 0; i < Number(count); i++) {
        sectors.push({address, size, readable: !!(flags & 1)});
        address += size;
      }
    }
  }
  if (!sectors.length) throw new Error('Unrecognized internal flash map.');
  return {sectors, complete: true};
}
