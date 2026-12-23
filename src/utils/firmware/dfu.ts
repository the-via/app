import {FirmwareError} from './errors';
import {flashBase, hex, type Sector} from './images';
import {input, output, type UsbDevice} from './usb';

export type Phase =
  | 'Copying'
  | 'Finalizing'
  | 'Erasing'
  | 'Writing'
  | 'Verifying'
  | 'Restarting';
export type Progress = (phase: Phase, done: number, total: number) => void;

export function verifyBytes(
  data: DataView,
  expected: Uint8Array,
  address: number,
) {
  for (let i = 0; i < expected.length; i++) {
    if (data.getUint8(i) !== expected[i])
      throw new FirmwareError('Verification failed at 0x{{address}}.', {
        address: hex(address + i),
      });
  }
}

// USB DFU 1.1 state machine. DfuSe and Atmel FLIP use different block formats.
export class Dfu {
  constructor(
    private device: UsbDevice,
    private iface: number,
    readonly transferSize: number,
  ) {}

  private setup(request: number, value: number) {
    return {
      requestType: 'class',
      recipient: 'interface',
      index: this.iface,
      request,
      value,
    } as const;
  }
  async send(request: number, block = 0, bytes = new Uint8Array(0)) {
    output(
      await this.device.controlTransferOut(this.setup(request, block), bytes),
      bytes.length,
    );
  }
  async read(request: number, block: number, length: number) {
    return input(
      await this.device.controlTransferIn(this.setup(request, block), length),
      length,
    );
  }

  async idle() {
    const getState = async () => (await this.read(3, 0, 6)).getUint8(4);
    let state = await getState();
    if (state === 10) {
      await this.send(4); // CLRSTATUS
      state = await getState();
    }
    if (state === 2) return;
    await this.send(6); // ABORT
    if ((await getState()) !== 2)
      throw new Error('Bootloader is not idle. Re-enter DFU mode.');
  }
  async poll(ready: number[], pending: number[], avrErase = false) {
    const deadline = Date.now() + 60000;
    for (;;) {
      const status = await this.read(3, 0, 6);
      const code = status.getUint8(0),
        state = status.getUint8(4);
      if (code && !(avrErase && code === 9 && state === 4))
        throw new FirmwareError('DFU error 0x{{code}} (state {{state}}).', {
          code: hex(code, 2),
          state,
        });
      if (ready.includes(state)) return state;
      if (!pending.includes(state))
        throw new FirmwareError('Unexpected DFU state {{state}}.', {state});
      const delay = Math.max(
        1,
        status.getUint8(1) + status.getUint16(2, true) * 256,
      );
      if (Date.now() + delay >= deadline)
        throw new Error('Timed out waiting for the bootloader.');
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  async download(block: number, bytes: Uint8Array) {
    await this.send(1, block, bytes);
    await this.poll([5], [3, 4]);
  }
  async manifest(block: number, leavesOnManifest = false) {
    await this.send(1, block);
    try {
      const state = await this.poll(
        leavesOnManifest ? [2, 7, 8] : [2, 8],
        [6, 7],
      );
      if (state === 8) await this.device.reset();
    } catch (error) {
      // A non-tolerant bootloader may detach while serving the final status.
      // Only accept a real disconnect after the final download was acknowledged.
      if (
        this.device.opened ||
        !(error instanceof DOMException) ||
        !['NetworkError', 'NotFoundError', 'InvalidStateError'].includes(
          error.name,
        )
      )
        throw error;
    }
  }
}

export async function flashStandard(
  dfu: Dfu,
  image: Uint8Array,
  progress: Progress,
) {
  let block = 0;
  progress('Writing', 0, image.length);
  for (let offset = 0; offset < image.length; offset += dfu.transferSize) {
    const bytes = image.subarray(offset, offset + dfu.transferSize);
    await dfu.download(block++, bytes);
    progress('Writing', offset + bytes.length, image.length);
  }
  progress('Restarting', 0, 1);
  await dfu.manifest(block);
  return false;
}

async function dfuseCommand(dfu: Dfu, opcode: number, address: number) {
  const bytes = new Uint8Array(5);
  bytes[0] = opcode;
  new DataView(bytes.buffer).setUint32(1, address, true);
  await dfu.download(0, bytes);
}

export async function leaveDfuse(dfu: Dfu) {
  await dfu.idle();
  await dfuseCommand(dfu, 0x21, flashBase);
  await dfu.manifest(0, true);
}

async function eraseSectors(dfu: Dfu, sectors: Sector[], progress: Progress) {
  progress('Erasing', 0, sectors.length);
  for (const [index, sector] of sectors.entries()) {
    await dfuseCommand(dfu, 0x41, sector.address);
    progress('Erasing', index + 1, sectors.length);
  }
}

async function readDfuse(
  dfu: Dfu,
  length: number,
  check: (data: DataView, offset: number) => void,
  progress: Progress,
) {
  await dfu.idle();
  let block = 2;
  for (let offset = 0; offset < length; offset += dfu.transferSize) {
    const size = Math.min(dfu.transferSize, length - offset);
    // Some ROMs use wLength as the stride. Address short final blocks explicitly.
    if (!offset || size < dfu.transferSize || block > 0xffff) {
      if (offset) await dfu.idle();
      await dfuseCommand(dfu, 0x21, flashBase + offset);
      await dfu.idle();
      block = 2;
    }
    check(await dfu.read(2, block++, size), offset);
    progress('Verifying', offset + size, length);
  }
  await dfu.idle();
}

export async function massEraseDfuse(
  dfu: Dfu,
  sectors: Sector[],
  progress: Progress,
) {
  // Address each sector to cover even ROMs without the optional chip-erase command.
  await dfu.idle();
  await eraseSectors(dfu, sectors, progress);
  const length = sectors.reduce((total, sector) => total + sector.size, 0);
  let blank: number;
  await readDfuse(
    dfu,
    length,
    (data, offset) => {
      // STM32 families use either all ones or all zeros for erased flash.
      if (!offset) blank = data.getUint8(0);
      for (let i = 0; i < data.byteLength; i++) {
        if ((blank !== 255 && blank !== 0) || data.getUint8(i) !== blank) {
          throw new FirmwareError(
            'Erase verification failed at 0x{{address}}.',
            {address: hex(flashBase + offset + i)},
          );
        }
      }
    },
    progress,
  );
}

export async function flashDfuse(
  dfu: Dfu,
  image: Uint8Array,
  sectors: Sector[],
  canUpload: boolean,
  progress: Progress,
  alreadyErased = false,
) {
  const affected = sectors.filter(
    (sector) => sector.address < flashBase + image.length,
  );
  if (!alreadyErased) await eraseSectors(dfu, affected, progress);
  progress('Writing', 0, image.length);
  for (let offset = 0; offset < image.length; offset += dfu.transferSize) {
    const bytes = image.subarray(offset, offset + dfu.transferSize);
    await dfuseCommand(dfu, 0x21, flashBase + offset);
    await dfu.download(2, bytes);
    progress('Writing', offset + bytes.length, image.length);
  }
  const verify = canUpload && affected.every((sector) => sector.readable);
  if (verify) {
    await readDfuse(
      dfu,
      image.length,
      (data, offset) =>
        verifyBytes(
          data,
          image.subarray(offset, offset + data.byteLength),
          flashBase + offset,
        ),
      progress,
    );
  }
  progress('Restarting', 0, 1);
  await leaveDfuse(dfu);
  return verify;
}

// FLIP v1 commands and frame layout used by dfu-programmer and LUFA DFU.
export function openAvr(dfu: Dfu, capacity: number, eepromSize: number) {
  let sequence = 0;
  const send = (bytes: Uint8Array) => dfu.send(1, sequence++, bytes);
  async function readRange(eeprom: boolean, start: number, end: number) {
    await send(
      Uint8Array.of(3, eeprom ? 2 : 0, start >>> 8, start, end >>> 8, end),
    );
    return dfu.read(2, sequence++, end - start + 1);
  }
  async function exit() {
    await send(Uint8Array.of(4, 3, 0));
    await send(new Uint8Array(0));
  }
  async function eraseFlash(progress: Progress) {
    await dfu.idle();
    progress('Erasing', 0, 1);
    await send(Uint8Array.of(4, 0, 255));
    await dfu.poll([2, 5], [3, 4], true);
  }
  async function transfer(
    phase: 'Writing' | 'Verifying',
    data: Uint8Array,
    eeprom: boolean,
    progress: Progress,
  ) {
    // FLIP uses at most 1 KiB of payload per request. Smaller EEPROM writes
    // also bound the time a control transfer spends programming individual bytes.
    const blockSize = eeprom ? 64 : 1024;
    for (let offset = 0; offset < data.length; offset += blockSize) {
      if (!eeprom && offset % 65536 === 0) {
        await send(Uint8Array.of(6, 3, 0, offset >>> 16));
        await dfu.poll([2, 5], [3, 4]);
      }
      const bytes = data.subarray(offset, offset + blockSize);
      const end = offset + bytes.length - 1;
      if (phase === 'Writing') {
        const frame = new Uint8Array(32 + bytes.length + 16);
        frame.set([1, eeprom ? 1 : 0, offset >>> 8, offset, end >>> 8, end]);
        frame.set(bytes, 32);
        frame.set(
          [0, 0, 0, 0, 16, 68, 70, 85, 1, 16, 255, 255, 255, 255, 255, 255],
          32 + bytes.length,
        );
        await send(frame);
        await dfu.poll([2, 5], [3, 4]);
      } else {
        verifyBytes(await readRange(eeprom, offset, end), bytes, offset);
      }
      progress(
        eeprom && phase === 'Writing' ? 'Erasing' : phase,
        end + 1,
        data.length,
      );
    }
  }
  return {
    exit,
    erase: async (progress: Progress) => {
      await eraseFlash(progress);
      const blank = new Uint8Array(eepromSize).fill(255);
      await transfer('Writing', blank, true, progress);
      await transfer('Verifying', blank, true, progress);
      await transfer(
        'Verifying',
        new Uint8Array(capacity).fill(255),
        false,
        progress,
      );
      await dfu.idle();
    },
    write: async (
      image: Uint8Array,
      progress: Progress,
      alreadyErased = false,
    ) => {
      if (!alreadyErased) await eraseFlash(progress);
      progress('Writing', 0, image.length);
      await transfer('Writing', image, false, progress);
      await transfer('Verifying', image, false, progress);
      progress('Restarting', 0, 1);
      await exit();
      return true;
    },
  };
}
