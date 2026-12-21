import {FirmwareError} from './errors';
// The subset of WebUSB used by the firmware transports.
export interface UsbAlternate {
  alternateSetting: number;
  interfaceClass: number;
  interfaceSubclass: number;
  interfaceProtocol: number;
  interfaceName?: string;
  endpoints: {endpointNumber: number; direction: string; type: string}[];
}

interface Setup {
  requestType: 'standard' | 'class';
  recipient: 'device' | 'interface';
  request: number;
  value: number;
  index: number;
}

export interface UsbDevice {
  vendorId: number;
  productId: number;
  deviceClass: number;
  deviceSubclass: number;
  deviceProtocol: number;
  productName?: string;
  opened: boolean;
  configurations: {
    configurationValue: number;
    interfaces: {interfaceNumber: number; alternates: UsbAlternate[]}[];
  }[];
  configuration?: {configurationValue: number};
  open(): Promise<void>;
  close(): Promise<void>;
  reset(): Promise<void>;
  selectConfiguration(value: number): Promise<void>;
  claimInterface(index: number): Promise<void>;
  selectAlternateInterface(index: number, alternate: number): Promise<void>;
  controlTransferIn(setup: Setup, length: number): Promise<InputResult>;
  controlTransferOut(setup: Setup, data?: Uint8Array): Promise<OutputResult>;
  transferIn(endpoint: number, length: number): Promise<InputResult>;
  transferOut(endpoint: number, data: Uint8Array): Promise<OutputResult>;
}

export interface WebUsb extends EventTarget {
  getDevices(): Promise<UsbDevice[]>;
  requestDevice(options: {
    filters: {vendorId: number; productId: number}[];
  }): Promise<UsbDevice>;
}

interface InputResult {
  status: string;
  data?: DataView;
}
interface OutputResult {
  status: string;
  bytesWritten: number;
}

export function input(result: InputResult, expected?: number): DataView {
  if (
    result.status !== 'ok' ||
    !result.data ||
    (expected !== undefined && result.data.byteLength !== expected)
  ) {
    throw new FirmwareError('Incomplete USB response ({{status}}).', {
      status: result.status,
    });
  }
  return result.data;
}

export function output(result: OutputResult, expected: number) {
  if (result.status !== 'ok' || result.bytesWritten !== expected) {
    throw new FirmwareError('Incomplete USB write ({{status}}).', {
      status: result.status,
    });
  }
}

export const descriptor = async (
  device: UsbDevice,
  type: number,
  number: number,
  length: number,
  language = 0,
) =>
  input(
    await device.controlTransferIn(
      {
        requestType: 'standard',
        recipient: 'device',
        request: 6,
        value: (type << 8) | number,
        index: language,
      },
      length,
    ),
  );

export async function dfuDescriptor(
  device: UsbDevice,
  configIndex: number,
  iface: number,
  alternate: number,
) {
  const header = await descriptor(device, 2, configIndex, 9);
  const bytes = await descriptor(
    device,
    2,
    configIndex,
    header.getUint16(2, true),
  );
  let currentInterface = -1;
  let currentAlternate = -1;
  let nameIndex = 0;
  let functional: DataView | undefined;
  let shared: DataView | undefined;
  for (let offset = 0; offset + 2 <= bytes.byteLength; ) {
    const length = bytes.getUint8(offset);
    const type = bytes.getUint8(offset + 1);
    if (length < 2 || offset + length > bytes.byteLength)
      throw new Error('Invalid USB descriptor.');
    if (type === 4 && length >= 9) {
      currentInterface = bytes.getUint8(offset + 2);
      currentAlternate = bytes.getUint8(offset + 3);
      if (currentInterface === iface && currentAlternate === alternate)
        nameIndex = bytes.getUint8(offset + 8);
    } else if (type === 0x21 && currentInterface === iface && length >= 7) {
      const entry = new DataView(
        bytes.buffer,
        bytes.byteOffset + offset,
        length,
      );
      if (currentAlternate === alternate) functional = entry;
      shared ??= entry;
    }
    offset += length;
  }
  // Some devices provide one functional descriptor for all alternates.
  const info = functional ?? shared;
  if (!info || !(info.getUint8(2) & 1) || !info.getUint16(5, true)) {
    throw new Error('Missing DFU download capabilities.');
  }
  return {
    nameIndex,
    transferSize: info.getUint16(5, true),
    canUpload: !!(info.getUint8(2) & 2),
  };
}

export async function interfaceName(device: UsbDevice, index: number) {
  if (!index) throw new Error('Missing internal flash descriptor.');
  const languages = await descriptor(device, 3, 0, 255);
  const string = await descriptor(
    device,
    3,
    index,
    255,
    languages.getUint16(2, true),
  );
  return new TextDecoder('utf-16le').decode(
    new Uint8Array(string.buffer, string.byteOffset + 2, string.byteLength - 2),
  );
}
