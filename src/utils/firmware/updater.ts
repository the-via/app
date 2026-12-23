import {FirmwareError} from './errors';
import {
  Dfu,
  openAvr,
  massEraseDfuse,
  flashDfuse,
  flashStandard,
  leaveDfuse,
  type Progress,
} from './dfu';
import {
  binaryPayload,
  flashBase,
  parseFlashMap,
  hex,
  parseHex,
  profiles,
  type Profile,
} from './images';
import {dfuDescriptor, interfaceName, type UsbDevice, type WebUsb} from './usb';
import {openPicoboot} from './picoboot';
import {maxUf2Size, parseUf2} from './uf2';
import {caterinaCapacity} from './caterina';
import {openWb32} from './wb32';

export const getWebUsb = () => (navigator as Navigator & {usb?: WebUsb}).usb;

interface Target {
  capacity: number;
  destination: string;
  exit?: () => Promise<void>;
  erase?: (progress: Progress) => Promise<void>;
  write(
    image: Uint8Array,
    progress: Progress,
    alreadyErased: boolean,
  ): Promise<boolean>;
}

const bootloaderProfile = (device: UsbDevice) =>
  profiles.find(
    (p) => p.vendorId === device.vendorId && p.productId === device.productId,
  );

function findBootloaderInterface(device: UsbDevice, profile: Profile) {
  for (const [configIndex, config] of device.configurations.entries()) {
    for (const iface of config.interfaces) {
      const alt = iface.alternates.find((alt) => {
        if (alt.alternateSetting !== profile.alternate) return false;
        if (profile.protocol === 'picoboot')
          return (
            alt.interfaceClass === 0xff &&
            alt.endpoints.length === 2 &&
            ['in', 'out'].every((direction) =>
              alt.endpoints.some(
                (ep) => ep.direction === direction && ep.type === 'bulk',
              ),
            )
          );
        if (profile.protocol === 'wb32') {
          return ['in', 'out'].every((direction) =>
            alt.endpoints.some(
              (ep) =>
                ep.endpointNumber === 1 &&
                ep.direction === direction &&
                ep.type === 'bulk',
            ),
          );
        }
        if (
          profile.protocol === 'avr' &&
          config.interfaces.length === 1 &&
          alt.endpoints.length === 0
        ) {
          if (alt.interfaceClass === 0xff) return true;
          // The factory ATmega32U4 declares FLIP at device level (FF/01/00)
          // and leaves its sole control-only interface at 00/00/00.
          if (alt.interfaceClass === 0) {
            return (
              device.deviceClass === 0xff &&
              device.deviceSubclass === 1 &&
              device.deviceProtocol === 0 &&
              alt.interfaceSubclass === 0 &&
              alt.interfaceProtocol === 0
            );
          }
        }
        return (
          alt.interfaceClass === 0xfe &&
          alt.interfaceSubclass === 1 &&
          (alt.interfaceProtocol === 2 ||
            (profile.protocol === 'avr' && alt.interfaceProtocol === 0))
        );
      });
      if (alt) return {configIndex, config, iface, alt};
    }
  }
}

export function watchDfuDevices(
  usb: WebUsb,
  onChange: (devices: Map<UsbDevice, string>) => void,
  onJumpTimeout?: () => void,
) {
  let generation = 0;
  let scanning = false;
  let finalScan = false;
  const refresh = async () => {
    const current = ++generation;
    scanning = true;
    try {
      const devices = await usb.getDevices();
      if (current !== generation) return;
      const detected = new Map<UsbDevice, string>();
      for (const device of devices) {
        const profile = bootloaderProfile(device);
        if (profile && findBootloaderInterface(device, profile))
          detected.set(device, device.productName || profile.name);
      }
      onChange(detected);
    } catch {
      if (current === generation) onChange(new Map());
    } finally {
      if (current === generation) {
        scanning = false;
        if (finalScan) {
          finalScan = false;
          onJumpTimeout?.();
        }
      }
    }
  };
  usb.addEventListener('connect', refresh);
  usb.addEventListener('disconnect', refresh);
  void refresh();
  // A bootloader can enumerate without a WebUSB connect event. Only poll
  // during a jump, and let the last scan settle before showing the warning.
  let poll: ReturnType<typeof setInterval> | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  if (onJumpTimeout) {
    deadline = setTimeout(() => {
      clearInterval(poll);
      finalScan = true;
      void refresh();
    }, 5000);
    poll = setInterval(() => {
      if (!scanning) void refresh();
    }, 500);
  }
  return () => {
    generation++;
    clearInterval(poll);
    clearTimeout(deadline);
    usb.removeEventListener('connect', refresh);
    usb.removeEventListener('disconnect', refresh);
  };
}

async function target(device: UsbDevice, profile: Profile): Promise<Target> {
  const match = findBootloaderInterface(device, profile);
  if (!match)
    throw new Error(
      'The selected device does not expose the expected bootloader interface.',
    );
  const {configIndex, config, iface, alt} = match;
  if (device.configuration?.configurationValue !== config.configurationValue)
    await device.selectConfiguration(config.configurationValue);
  await device.claimInterface(iface.interfaceNumber);
  // Selecting alternate zero explicitly stalls on some single-alt AVR bootloaders.
  if (profile.alternate || iface.alternates.length > 1)
    await device.selectAlternateInterface(
      iface.interfaceNumber,
      profile.alternate,
    );
  if (profile.protocol === 'picoboot') return openPicoboot(device, alt);
  if (profile.protocol === 'wb32')
    return {destination: '0x08000000', ...(await openWb32(device))};
  if (profile.protocol === 'avr') {
    // FLIP uses its own 1024-byte payload plus a 32-byte header and 16-byte suffix.
    const dfu = new Dfu(device, iface.interfaceNumber, 1072);
    await dfu.read(3, 0, 6);
    return {
      capacity: profile.capacity!,
      destination: '0x00000000',
      ...openAvr(dfu, profile.capacity!, profile.eepromSize!),
    };
  }
  const info = await dfuDescriptor(
    device,
    configIndex,
    iface.interfaceNumber,
    profile.alternate,
  );
  const dfu = new Dfu(device, iface.interfaceNumber, info.transferSize);
  if (profile.protocol === 'dfuse') {
    const name =
      alt.interfaceName || (await interfaceName(device, info.nameIndex));
    const {sectors, complete} = parseFlashMap(name);
    return {
      capacity: Math.min(
        sectors.reduce((size, sector) => size + sector.size, 0),
        65534 * info.transferSize,
      ),
      destination: '0x' + hex(flashBase),
      exit: () => leaveDfuse(dfu),
      erase:
        complete && info.canUpload && sectors.every((sector) => sector.readable)
          ? (progress) => massEraseDfuse(dfu, sectors, progress)
          : undefined,
      write: async (bytes, progress, alreadyErased) => {
        await dfu.idle();
        return flashDfuse(
          dfu,
          bytes,
          sectors,
          info.canUpload,
          progress,
          alreadyErased,
        );
      },
    };
  }
  return {
    capacity: 65535 * info.transferSize,
    destination: alt.interfaceName || 'DFU alt ' + profile.alternate,
    exit: profile.name === 'Kiibohd DFU' ? () => dfu.send(0, 1000) : undefined,
    write: async (bytes: Uint8Array, progress: Progress) => {
      await dfu.idle();
      return flashStandard(dfu, bytes, progress);
    },
  };
}

async function withTarget<T>(
  device: UsbDevice,
  profile: Profile,
  run: (session: Awaited<ReturnType<typeof target>>) => Promise<T>,
) {
  await device.open();
  try {
    return await run(await target(device, profile));
  } finally {
    if (device.opened) await device.close().catch(() => undefined);
  }
}

export async function connectBootloader() {
  const usb = getWebUsb();
  if (!usb) throw new Error('WebUSB is unavailable.');
  const device = await usb.requestDevice({
    filters: profiles.map(({vendorId, productId}) => ({vendorId, productId})),
  });
  const profile = bootloaderProfile(device);
  if (!profile) throw new Error('Unsupported bootloader.');
  return withTarget(
    device,
    profile,
    async ({capacity, destination, erase, exit}) => ({
      canMassErase: !!erase,
      supportsExit: !!exit,
      device,
      profile,
      capacity,
      destination,
    }),
  );
}

export type Bootloader = Awaited<ReturnType<typeof connectBootloader>>;

const erasedDevices = new WeakSet<UsbDevice>();

export function getDfuDisconnectAction(board: Bootloader) {
  if (erasedDevices.has(board.device)) return 'erased';
  return board.supportsExit ? 'exit' : 'manual-reset';
}

export async function disconnectBootloader(board: Bootloader) {
  if (getDfuDisconnectAction(board) !== 'exit') return false;
  return withTarget(board.device, board.profile, async ({exit}) => {
    if (!exit) return false;
    await exit();
    return true;
  });
}

export type FlashTarget = Bootloader | 'caterina' | 'uf2';
export function extension(target: FlashTarget) {
  if (target === 'uf2') return '.uf2';
  if (target === 'caterina') return '.hex';
  return target.profile.protocol === 'picoboot'
    ? '.uf2'
    : target.profile.protocol === 'avr'
    ? '.hex'
    : '.bin';
}

export async function prepareImage(file: File, board: FlashTarget) {
  const ext = extension(board);
  if (!file.name.toLowerCase().endsWith(ext))
    throw new FirmwareError(
      'Choose a {{extension}} file for this bootloader.',
      {extension: ext},
    );
  if (board === 'caterina') {
    if (file.size > 16 * caterinaCapacity)
      throw new Error('Invalid firmware file size.');
    return parseHex(await file.text(), caterinaCapacity);
  }
  if (board === 'uf2' || board.profile.protocol === 'picoboot') {
    if (file.size > maxUf2Size) throw new Error('Invalid UF2 file size.');
    return parseUf2(
      new Uint8Array(await file.arrayBuffer()),
      board === 'uf2'
        ? undefined
        : board.profile.productId === 3
        ? 'RP2040'
        : 'RP2350',
    ).image;
  }
  const isHex = board.profile.protocol === 'avr';
  if (
    !file.size ||
    file.size >
      Math.min(
        32 * 1024 * 1024,
        isHex ? 16 * board.capacity : board.capacity + 16,
      )
  )
    throw new Error('Invalid firmware file size.');
  const bytes = isHex
    ? parseHex(await file.text(), board.capacity)
    : binaryPayload(new Uint8Array(await file.arrayBuffer()), board.profile);
  if (bytes.length > board.capacity)
    throw new Error('Image exceeds application flash.');
  const cortexBase =
    board.profile.name === 'STM32duino' ? flashBase + 0x2000 : flashBase;
  if (
    board.profile.protocol === 'wb32' ||
    board.profile.name === 'STM32duino' ||
    (board.profile.protocol === 'dfuse' && board.profile.name !== 'GD32V DFU')
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const handler = view.getUint32(4, true);
    if (
      !(handler & 1) ||
      handler - 1 < cortexBase ||
      handler - 1 >= cortexBase + bytes.length
    )
      throw new Error(
        'Reset vector does not point into this application image.',
      );
  }
  return bytes;
}

export type FirmwareOperation =
  | {kind: 'erase'}
  | {kind: 'flash'; image: Uint8Array; massErase?: boolean};

export async function runFirmwareOperation(
  board: Bootloader,
  operation: FirmwareOperation,
  progress: Progress,
) {
  return withTarget(board.device, board.profile, async (session) => {
    if (
      board.destination !== session.destination ||
      board.capacity !== session.capacity
    )
      throw new Error(
        'Bootloader target changed. Reconnect and select the image again.',
      );
    if (
      operation.kind === 'flash' &&
      (!operation.image.length || operation.image.length > session.capacity)
    )
      throw new Error('Invalid firmware file size.');
    const massErase = operation.kind === 'erase' || !!operation.massErase;
    if (massErase) {
      if (!board.canMassErase || !session.erase)
        throw new Error('Full chip erase is unavailable for this bootloader.');
      await session.erase(progress);
      erasedDevices.add(board.device);
    }
    if (operation.kind === 'erase') return true;
    const verified = await session.write(operation.image, progress, massErase);
    erasedDevices.delete(board.device);
    return verified;
  });
}
