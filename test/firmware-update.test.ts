import test from 'node:test';
import assert from 'node:assert/strict';
import {HID} from '../src/shims/node-hid';
import {getFlashModeSupport} from '../src/utils/custom-menu';
import {
  Dfu,
  openAvr,
  massEraseDfuse,
  flashDfuse,
  flashStandard,
  leaveDfuse,
} from '../src/utils/firmware/dfu';
import {
  binaryPayload,
  flashBase,
  parseFlashMap,
  parseHex,
  profiles,
} from '../src/utils/firmware/images';
import {openWb32} from '../src/utils/firmware/wb32';
import {
  connectBootloader,
  getDfuDisconnectAction,
  prepareImage,
  runFirmwareOperation,
  watchDfuDevices,
  disconnectBootloader,
} from '../src/utils/firmware/updater';
import type {UsbDevice, WebUsb} from '../src/utils/firmware/usb';

const progress = () => {};
test('a passive HID scan after a bootloader jump leaves the chooser closed', async (t) => {
  t.mock.method(HID, 'getFilteredDevices', async () => []);
  const chooser = t.mock.method(HID, 'requestDevice', async () => undefined);
  assert.deepEqual(await HID.devices(), []);
  assert.equal(chooser.mock.callCount(), 0);
  await HID.devices(true);
  assert.equal(chooser.mock.callCount(), 1);
  await HID.devices();
  assert.equal(chooser.mock.callCount(), 1);
});
test('board switch distinguishes absent, hidden and version-gated jump commands', () => {
  const jump = {
    type: 'button',
    label: 'Flash Mode',
    content: ['dfu', 2, 17],
    options: [0],
  };
  const rule = '{id_firmware_version} >= 5';
  const menus = [{showIf: rule, content: [jump]}];
  assert.deepEqual(getFlashModeSupport([], {}), {kind: 'unsupported'});
  assert.deepEqual(getFlashModeSupport(menus, {id_firmware_version: [4]}), {
    kind: 'version',
    condition: rule,
  });
  assert.deepEqual(getFlashModeSupport(menus, undefined, 4), {
    kind: 'version',
    condition: rule,
  });
  assert.deepEqual(getFlashModeSupport(menus, {id_firmware_version: [5]}), {
    kind: 'available',
    command: [2, 17, 0],
  });
  assert.deepEqual(
    getFlashModeSupport([{...jump, showIf: '{mode} == 1'}], {mode: [0]}),
    {kind: 'hidden'},
  );
  assert.deepEqual(getFlashModeSupport([jump], undefined), {kind: 'unread'});
  const range = '{id_firmware_version} > 3 && {id_firmware_version} < 8';
  assert.deepEqual(
    getFlashModeSupport([{...jump, showIf: range}], {id_firmware_version: [8]}),
    {kind: 'version', condition: range},
  );
  assert.equal(
    getFlashModeSupport([...menus, jump], {id_firmware_version: [4]}).kind,
    'available',
  );
});
function getFlashModeCommand(menus: unknown[], data: Record<string, number[]>) {
  const support = getFlashModeSupport(menus, data);
  return support.kind === 'available' ? support.command : undefined;
}

test('bootloader shortcut follows the selected definition and its visibility guards', () => {
  const button = {
    type: 'button',
    content: ['id_flash_mode', 0, 36],
    options: [0],
  };
  const menus = [
    {
      showIf: '{id_firmware_version} >= 2',
      content: [{content: [button]}],
    },
  ];
  assert.deepEqual(
    getFlashModeCommand(menus, {id_firmware_version: [5]}),
    [0, 36, 0],
  );
  assert.equal(
    getFlashModeCommand(menus, {id_firmware_version: [1]}),
    undefined,
  );
  assert.equal(getFlashModeCommand(menus, {}), undefined);
  assert.equal(
    getFlashModeCommand([{...button, showIf: '{enabled} == 1'}], {
      enabled: [0],
    }),
    undefined,
  );
  assert.equal(
    getFlashModeCommand(
      [{...button, content: ['id_factory_reset', 0, 36]}],
      {},
    ),
    undefined,
  );
  assert.equal(
    getFlashModeCommand([{...button, type: 'toggle'}], {}),
    undefined,
  );
  assert.deepEqual(
    getFlashModeCommand(
      [{type: 'button', content: ['id_flash_mode', 2, 13]}],
      {},
    ),
    [2, 13, 1],
  );
});
test('bootloader and flash labels resolve the visible button’s own address and value', () => {
  const first = {
    label: 'ENTER BootLoader',
    type: 'button',
    content: ['enter_dfu', 4, 17],
    options: [0],
    showIf: '{mode} == 1',
  };
  const second = {
    label: 'Restart in FLASH mode',
    type: 'button',
    content: ['custom_action', 7, 42],
    options: [3],
  };
  const menu = [{label: 'Maintenance', content: [first, second]}];
  assert.deepEqual(getFlashModeCommand(menu, {mode: [1]}), [4, 17, 0]);
  assert.deepEqual(getFlashModeCommand(menu, {mode: [0]}), [7, 42, 3]);
  assert.equal(
    getFlashModeCommand([{...second, type: 'toggle'}], {}),
    undefined,
  );
  assert.equal(
    getFlashModeCommand(
      [{label: 'Flash', content: [{...second, label: 'Reset'}]}],
      {},
    ),
    undefined,
  );
});

test('a jump introduced in firmware 5 honors both button and ancestor guards', () => {
  const button = {
    type: 'button',
    label: 'Enter bootloader',
    content: ['enter_dfu', 0, 17],
    options: [0],
  };
  const guard = {showIf: '{id_firmware_version} >= 5'};
  for (const menus of [
    [{...button, ...guard}],
    [{...guard, content: [{content: [button]}]}],
  ]) {
    for (const version of [0, 1, 2, 3, 4, 5, 6]) {
      assert.deepEqual(
        getFlashModeCommand(menus, {id_firmware_version: [version]}),
        version >= 5 ? [0, 17, 0] : undefined,
      );
    }
    assert.equal(getFlashModeCommand(menus, {}), undefined);
  }
});

const view = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const stm32 = profiles.find((p) => p.name === 'STM32 DFU')!;

test('discovers ATm32U4DFU passively and connects using only GETSTATUS', async () => {
  // Descriptor values from QMK's bootloader_atmega32u4_1.0.0.hex.
  const alt = {
    alternateSetting: 0,
    interfaceClass: 0,
    interfaceSubclass: 0,
    interfaceProtocol: 0,
    endpoints: [],
  };
  const iface = {interfaceNumber: 0, alternates: [alt]};
  const config = {configurationValue: 1, interfaces: [iface]};
  const calls: string[] = [];
  let opened = false;
  const device = {
    vendorId: 0x03eb,
    productId: 0x2ff4,
    productName: 'ATm32U4DFU',
    deviceClass: 0xff,
    deviceSubclass: 1,
    deviceProtocol: 0,
    configurations: [config],
    configuration: config,
    get opened() {
      return opened;
    },
    async open() {
      opened = true;
    },
    async close() {
      opened = false;
    },
    async claimInterface(index: number) {
      assert.equal(index, 0);
      calls.push('claim');
    },
    async controlTransferIn(setup, length) {
      assert.deepEqual(setup, {
        requestType: 'class',
        recipient: 'interface',
        index: 0,
        request: 3,
        value: 0,
      });
      assert.equal(length, 6);
      calls.push('GETSTATUS');
      return {
        status: 'ok',
        data: view(Uint8Array.of(0, 0, 0, 0, 2, 0)),
      };
    },
  } satisfies Partial<UsbDevice>;
  const usb = Object.assign(new EventTarget(), {
    async getDevices() {
      return [
        device,
        {...device, deviceClass: 0},
        {...device, configurations: [{...config, interfaces: [iface, iface]}]},
        {...device, vendorId: stm32.vendorId, productId: stm32.productId},
      ] as UsbDevice[];
    },
    async requestDevice() {
      return device as UsbDevice;
    },
  });
  const names = new Promise<string[]>((resolve) => {
    const stop = watchDfuDevices(usb, (devices) => {
      stop();
      resolve([...devices.values()]);
    });
  });
  assert.deepEqual(await names, ['ATm32U4DFU']);
  assert.deepEqual(calls, []);
  const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {usb},
  });
  try {
    const board = await connectBootloader();
    assert.equal(board.profile.productId, 0x2ff4);
    assert.equal(board.canMassErase, true);
    assert.equal(getDfuDisconnectAction(board), 'exit');
    assert.equal(board.capacity, 0x7000);
    assert.deepEqual(calls, ['claim', 'GETSTATUS']);
    assert.equal(device.opened, false);
  } finally {
    if (original) Object.defineProperty(globalThis, 'navigator', original);
    else Reflect.deleteProperty(globalThis, 'navigator');
  }
});

const stm32Device = (name: string, protocol: number) =>
  ({
    vendorId: stm32.vendorId,
    productId: stm32.productId,
    productName: name,
    configurations: [
      {
        interfaces: [
          {
            alternates: [
              {
                alternateSetting: 0,
                interfaceClass: 0xfe,
                interfaceSubclass: 1,
                interfaceProtocol: protocol,
              },
            ],
          },
        ],
      },
    ],
  } as UsbDevice);

test('DFU detection tracks authorized bootloaders across re-enumeration', async () => {
  const runtime = stm32Device('Keyboard', 1);
  const first = stm32Device('First bootloader', 2);
  const second = stm32Device('Second bootloader', 2);
  const scans: ((devices: UsbDevice[]) => void)[] = [];
  const usb = Object.assign(new EventTarget(), {
    getDevices: () =>
      new Promise<UsbDevice[]>((resolve) => scans.push(resolve)),
    requestDevice: () => {
      throw new Error('Passive detection opened the chooser');
    },
  }) satisfies WebUsb;
  const changes: UsbDevice[][] = [];
  const stop = watchDfuDevices(usb, (devices) =>
    changes.push([...devices.keys()]),
  );
  scans.shift()!([runtime]);
  await Promise.resolve();
  usb.dispatchEvent(new Event('disconnect'));
  usb.dispatchEvent(new Event('connect'));
  const [stale, newest] = scans.splice(0);
  newest([first, second, runtime]);
  await Promise.resolve();
  stale([]);
  await Promise.resolve();
  usb.dispatchEvent(new Event('disconnect'));
  scans.shift()!([second]);
  await Promise.resolve();
  usb.dispatchEvent(new Event('connect'));
  stop();
  scans.shift()!([first, second]);
  await Promise.resolve();
  usb.dispatchEvent(new Event('connect'));
  assert.deepEqual(scans, []);
  assert.deepEqual(changes, [[], [first, second], [second]]);
});

test('jump polling finds a bootloader without a USB event and stops on cleanup', async (t) => {
  t.mock.timers.enable({apis: ['setInterval', 'setTimeout']});
  const lily = stm32Device('STM32 BOOTLOADER', 2);
  const devices: UsbDevice[] = [];
  const usb = Object.assign(new EventTarget(), {
    getDevices: t.mock.fn(async () => [...devices]),
    requestDevice: async () => assert.fail('Unexpected USB chooser'),
  });
  const timeout = t.mock.fn();
  const found: UsbDevice[] = [];
  const stop = watchDfuDevices(
    usb,
    (scan) => found.push(...scan.keys()),
    timeout,
  );
  await Promise.resolve();
  devices.push(lily);
  t.mock.timers.tick(499);
  assert.equal(usb.getDevices.mock.callCount(), 1);
  t.mock.timers.tick(1);
  await Promise.resolve();
  assert.deepEqual(found, [lily]);
  stop();
  t.mock.timers.tick(5000);
  assert.equal(usb.getDevices.mock.callCount(), 2);
  assert.equal(timeout.mock.callCount(), 0);
});

test('jump timeout waits for the final scan and then leaves only USB events active', async (t) => {
  t.mock.timers.enable({apis: ['setInterval', 'setTimeout']});
  const usb = Object.assign(new EventTarget(), {
    getDevices: t.mock.fn(async () => []),
    requestDevice: async () => assert.fail('Unexpected USB chooser'),
  });
  const timeout = t.mock.fn();
  const stop = watchDfuDevices(usb, () => {}, timeout);
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
    t.mock.timers.tick(500);
  }
  assert.equal(timeout.mock.callCount(), 0);
  await Promise.resolve();
  assert.equal(timeout.mock.callCount(), 1);
  assert.equal(usb.getDevices.mock.callCount(), 11);
  t.mock.timers.tick(5000);
  assert.equal(usb.getDevices.mock.callCount(), 11);
  usb.dispatchEvent(new Event('connect'));
  await Promise.resolve();
  assert.equal(usb.getDevices.mock.callCount(), 12);
  assert.equal(timeout.mock.callCount(), 1);
  stop();
});
const {sectors} = parseFlashMap(
  '@Internal Flash /0x08000000/4*016Kg,1*064Kg,3*128Kg',
);

test('validates Intel HEX checksums, gaps, boundaries and EOF before erasing', () => {
  const valid = ':020000000CC032\n:01000400A556\n:00000001FF';
  assert.deepEqual([...parseHex(valid, 16)], [12, 192, 255, 255, 165, 255]);
  for (const bad of [
    valid.replace('A556', 'A555'),
    valid.replace(':00000001FF', ''),
    valid.replace('0CC032', '0CC032\n:0100000001FE'),
  ]) {
    assert.throws(() => parseHex(bad, 16));
  }
  assert.throws(() => parseHex(valid, 4), /exceeds/);
});

test('rejects mismatched suffix and non-application flash maps', () => {
  const file = Uint8Array.of(
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    255,
    255,
    17,
    223,
    131,
    4,
    0,
    1,
    85,
    70,
    68,
    16,
    0,
    0,
    0,
    0,
  );
  assert.throws(() => binaryPayload(file, stm32), /checksum/);
  assert.throws(() => binaryPayload(file, profiles[1]), /does not match/);
  assert.equal(sectors.length, 8);
  assert.equal(sectors[5].address, flashBase + 0x20000);
  assert.throws(() => parseFlashMap('@Option Bytes /0x1ffff800/1*016 e'));
  assert.throws(() => parseFlashMap('@Internal Flash /0x08000000/1*016Ka'));
});

function mockDfu(standard = false, corrupt = false) {
  const written = new Uint8Array(0x8000).fill(0xcc);
  const erased: number[] = [];
  let pointer = 0,
    state = 2,
    nextState = 2,
    expectedBlock = 0,
    reset = false;
  const device = {
    opened: true,
    async reset() {
      reset = true;
    },
    async controlTransferOut(
      {value, request}: {value: number; request: number},
      bytes: Uint8Array,
    ) {
      if (request === 6) state = 2;
      else {
        assert.equal(request, 1);
        assert.ok([2, 5].includes(state));
        if (!bytes.length) {
          assert.equal(value, standard ? expectedBlock : 0);
          state = 6;
          nextState = standard ? 8 : 7;
        } else {
          state = 3;
          nextState = 5;
          if (!standard && value === 0) {
            pointer = view(bytes).getUint32(1, true) - flashBase;
            if (bytes[0] === 0x41) {
              erased.push(pointer);
              written.fill(255, pointer, pointer + 16384);
            } else assert.equal(bytes[0], 0x21);
          } else {
            if (standard) {
              assert.equal(value, expectedBlock++);
              written.set(bytes, value * 64);
            } else {
              assert.equal(value, 2);
              written.set(bytes, pointer);
            }
          }
        }
      }
      return {status: 'ok', bytesWritten: bytes.length};
    },
    async controlTransferIn(
      {value, request}: {value: number; request: number},
      length: number,
    ) {
      if (request === 3) {
        const reported = state;
        if ([3, 6].includes(state)) state = nextState;
        return {
          status: 'ok',
          data: view(Uint8Array.of(0, 0, 0, 0, reported, 0)),
        };
      }
      assert.equal(request, 2);
      assert.ok([2, 9].includes(state));
      state = 9;
      const start = pointer + (value - 2) * length;
      const data = written.slice(start, start + length);
      if (corrupt) data[0] ^= 1;
      return {status: 'ok', data: view(data)};
    },
  };
  return {
    dfu: new Dfu(device as UsbDevice, 0, 64),
    written,
    erased,
    reset: () => reset,
  };
}

test('standalone DfuSe exit leaves application flash untouched', async () => {
  const mock = mockDfu();
  await leaveDfuse(mock.dfu);
  assert.deepEqual(mock.erased, []);
  assert.ok(mock.written.every((b) => b === 0xcc));
});

test('Kiibohd detaches and STM32duino requests a manual reset', async () => {
  for (const name of ['Kiibohd DFU', 'STM32duino']) {
    const profile = profiles.find((p) => p.name === name)!;
    const requests: number[][] = [];
    const descriptor = Uint8Array.of(
      9,
      2,
      27,
      0,
      1,
      1,
      0,
      128,
      50,
      9,
      4,
      0,
      profile.alternate,
      0,
      254,
      1,
      2,
      0,
      9,
      33,
      3,
      0,
      0,
      64,
      0,
      26,
      1,
    );
    const device = {
      opened: false,
      async open() {
        this.opened = true;
      },
      async close() {
        this.opened = false;
      },
      configurations: [
        {
          configurationValue: 1,
          interfaces: [
            {
              interfaceNumber: 0,
              alternates: [
                {
                  alternateSetting: profile.alternate,
                  interfaceClass: 254,
                  interfaceSubclass: 1,
                  interfaceProtocol: 2,
                },
              ],
            },
          ],
        },
      ],
      configuration: {configurationValue: 1},
      async claimInterface() {},
      async selectAlternateInterface() {},
      async controlTransferIn(setup: {request: number}, len: number) {
        assert.equal(setup.request, 6);
        return {status: 'ok', data: view(descriptor.slice(0, len))};
      },
      async controlTransferOut(
        setup: {request: number; value: number},
        bytes: Uint8Array,
      ) {
        requests.push([setup.request, setup.value, bytes.length]);
        return {status: 'ok', bytesWritten: bytes.length};
      },
    };
    const board = {
      device: device as unknown as UsbDevice,
      profile,
      capacity: 65535 * 64,
      destination: 'DFU alt ' + profile.alternate,
      canMassErase: false,
      supportsExit: name === 'Kiibohd DFU',
    };
    assert.equal(
      getDfuDisconnectAction(board),
      board.supportsExit ? 'exit' : 'manual-reset',
    );
    const requested = await disconnectBootloader(board);
    assert.equal(requested, name === 'Kiibohd DFU');
    assert.deepEqual(requests, requested ? [[0, 1000, 0]] : []);
    assert.equal(device.opened, false);
  }
});

test('DfuSe erases only touched sectors and verifies a short final block', async () => {
  const mock = mockDfu();
  const image = Uint8Array.from({length: 177}, (_, i) => i);
  assert.equal(
    await flashDfuse(mock.dfu, image, sectors, true, progress),
    true,
  );
  assert.deepEqual(mock.erased, [0]);
  assert.deepEqual(mock.written.slice(0, image.length), image);
  assert.equal(mock.written[16384], 0xcc);
  await assert.rejects(
    flashDfuse(mockDfu(false, true).dfu, image, sectors, true, progress),
    /Verification failed/,
  );
});

test('full DfuSe erase reaches settings outside the image and stays in DFU', async () => {
  const full = parseFlashMap('@Internal Flash /0x08000000/2*016Kg');
  assert.equal(full.complete, true);
  assert.equal(
    parseFlashMap('@Internal Flash /0x08000000/1*016Kg,1*016Ka').complete,
    false,
  );
  assert.equal(
    parseFlashMap('@Internal Flash /0x08000000/1*016Kg/0x08100000/1*016Kg')
      .complete,
    false,
  );
  const mock = mockDfu();
  await massEraseDfuse(mock.dfu, full.sectors, progress);
  assert.deepEqual(mock.erased, [0, 16384]);
  assert.ok(mock.written.every((byte) => byte === 255));
  assert.equal(mock.reset(), false);
  const image = new Uint8Array(177).fill(0xa5);
  await flashDfuse(mock.dfu, image, full.sectors, true, progress, true);
  assert.deepEqual(mock.erased, [0, 16384]);
  assert.deepEqual(mock.written.slice(0, image.length), image);
  assert.ok(mock.written.slice(image.length).every((byte) => byte === 255));
  await assert.rejects(
    massEraseDfuse(mockDfu(false, true).dfu, full.sectors, progress),
    /Erase verification failed/,
  );
});

test('standard DFU writes sequential blocks and waits for manifestation', async () => {
  const mock = mockDfu(true);
  const image = new Uint8Array(131).fill(0xab);
  assert.equal(await flashStandard(mock.dfu, image, progress), false);
  assert.deepEqual(mock.written.slice(0, 131), image);
  assert.equal(mock.reset(), true);
});

test('AVR FLIP writes and reads back both 64 KiB banks before starting the application', async () => {
  const flash = new Uint8Array(0x1e000);
  const eeprom = new Uint8Array(4096).fill(0xcd);
  let memory = flash,
    eraseCount = 0;
  const image = Uint8Array.from({length: 0x10004}, (_, i) => i % 251);
  let page = 0,
    start = 0,
    readSize = 0,
    erased = false,
    reset = false,
    sequence = 0;
  const device = {
    async controlTransferOut({value}: {value: number}, bytes: Uint8Array) {
      assert.equal(value, sequence++);
      if (!bytes.length) {
        assert.equal(reset, true);
      } else if (bytes[0] === 4 && bytes[1] === 0) {
        eraseCount++;
        erased = true;
        flash.fill(255);
      } else if (bytes[0] === 4 && bytes[1] === 3) reset = true;
      else if (bytes[0] === 6) page = bytes[3] * 65536;
      else {
        const base = bytes[1] === 0 ? page : 0;
        assert.ok(erased);
        start = base + view(bytes).getUint16(2);
        readSize = base + view(bytes).getUint16(4) - start + 1;
        if (bytes[0] === 1) {
          assert.ok([0, 1].includes(bytes[1]));
          memory = bytes[1] === 1 ? eeprom : flash;
          assert.equal(bytes.length, readSize + 48);
          assert.deepEqual([...bytes.slice(-12, -8)], [16, 68, 70, 85]);
          memory.set(bytes.subarray(32, 32 + readSize), start);
        } else {
          assert.equal(bytes[0], 3);
          assert.ok([0, 2].includes(bytes[1]));
          memory = bytes[1] === 2 ? eeprom : flash;
        }
      }
      return {status: 'ok', bytesWritten: bytes.length};
    },
    async controlTransferIn(
      {request, value}: {request: number; value: number},
      length: number,
    ) {
      if (request === 3)
        return {status: 'ok', data: view(Uint8Array.of(0, 0, 0, 0, 2, 0))};
      assert.equal(value, sequence++);
      assert.equal(length, readSize);
      return {status: 'ok', data: view(memory.subarray(start, start + length))};
    },
  };
  const target = openAvr(
    new Dfu(device as UsbDevice, 0, 1072),
    flash.length,
    eeprom.length,
  );
  await target.exit();
  assert.ok(reset);
  assert.equal(eraseCount, 0);
  reset = false;
  assert.equal(await target.write(image, progress), true);
  assert.deepEqual(flash.slice(0, image.length), image);
  assert.ok(eeprom.every((byte) => byte === 0xcd));
  reset = false;
  await target.erase(progress);
  assert.ok(flash.every((byte) => byte === 255));
  assert.ok(eeprom.every((byte) => byte === 255));
  assert.equal(reset, false);
  await target.write(image, progress, true);
  assert.equal(eraseCount, 2);
  assert.deepEqual(flash.slice(0, image.length), image);
});

test('WB32 reads chip capacity and preserves bytes after the final partial page', async () => {
  const flash = new Uint8Array(4096).fill(0xcd);
  let pageErases = 0,
    chipErases = 0;
  let reply: Uint8Array,
    reset = false;
  const device = {
    async transferOut(endpoint: number, bytes: Uint8Array) {
      assert.equal(endpoint, 1);
      const addr =
        bytes.length >= 10 ? view(bytes).getUint32(4, true) - flashBase : 0;
      reply = Uint8Array.of(bytes[0], 0);
      switch (bytes[0]) {
        case 1:
          reply = new Uint8Array(16);
          reply[2] = 13;
          view(reply).setUint32(4, 0x2980, true);
          view(reply).setUint32(8, 4096, true);
          break;
        case 0x72:
          reply = Uint8Array.of(0x72, 0, ...flash.subarray(addr, addr + 256));
          break;
        case 0x5e:
          if (bytes[1] === 0xf0) {
            assert.ok(bytes.slice(2).every((byte) => byte === 0));
            chipErases++;
            flash.fill(255);
            break;
          }
          pageErases++;
          assert.equal(view(bytes).getUint32(8, true), 1);
          flash.fill(255, addr, addr + 256);
          break;
        case 0x6a:
          assert.equal(bytes.length, 268);
          flash.set(bytes.subarray(12), addr);
          break;
        case 0x83:
          reset = true;
          break;
        default:
          assert.fail('Unexpected WB32 command');
      }
      return {status: 'ok', bytesWritten: bytes.length};
    },
    async transferIn() {
      return {status: 'ok', data: view(reply)};
    },
  };
  const board = await openWb32(device as UsbDevice);
  await board.exit();
  assert.ok(reset);
  assert.equal(pageErases + chipErases, 0);
  reset = false;
  assert.equal(board.capacity, 4096);
  assert.equal(
    await board.write(new Uint8Array(260).fill(0xaa), progress),
    true,
  );
  assert.ok(reset);
  assert.equal(flash[259], 0xaa);
  assert.ok(flash.slice(260).every((b) => b === 0xcd));
  reset = false;
  const profile = profiles.find((p) => p.protocol === 'wb32')!;
  const config = {
    configurationValue: 1,
    interfaces: [
      {
        interfaceNumber: 0,
        alternates: [
          {
            alternateSetting: profile.alternate,
            endpoints: ['in', 'out'].map((direction) => ({
              direction,
              endpointNumber: 1,
              type: 'bulk',
            })),
          },
        ],
      },
    ],
  };
  const selected = {
    device: Object.assign(device, {
      configuration: config,
      configurations: [config],
      open: async () => {},
      claimInterface: async () => {},
    }) as unknown as UsbDevice,
    profile,
    capacity: board.capacity,
    destination: '0x08000000',
    supportsExit: true,
    canMassErase: true,
  };
  await runFirmwareOperation(selected, {kind: 'erase'}, progress);
  assert.ok(flash.every((byte) => byte === 255));
  assert.equal(chipErases, 1);
  assert.equal(getDfuDisconnectAction(selected), 'erased');
  assert.equal(await disconnectBootloader({...selected}), false);
  assert.equal(reset, false);
  await runFirmwareOperation(
    selected,
    {kind: 'flash', image: new Uint8Array(260).fill(0xaa), massErase: true},
    progress,
  );
  assert.equal(getDfuDisconnectAction(selected), 'exit');
  assert.equal(pageErases, 2);
  assert.ok(flash.slice(260).every((byte) => byte === 255));
});

test('fails before writing an incompatible image or claiming a runtime-only interface', async () => {
  let closed = false;
  const device = {
    opened: true,
    open: async () => {},
    close: async () => {
      closed = true;
    },
    configurations: [
      {
        interfaces: [
          {
            alternates: [
              {
                alternateSetting: 0,
                interfaceClass: 254,
                interfaceSubclass: 1,
                interfaceProtocol: 1,
              },
            ],
          },
        ],
      },
    ],
  } as unknown as UsbDevice;
  const board = {
    device,
    profile: stm32,
    canMassErase: false,
    supportsExit: true,
    capacity: 4096,
    destination: '0x08000000',
  };
  await assert.rejects(
    prepareImage(new File([new Uint8Array(20)], 'wrong.bin'), board),
    /Reset vector/,
  );
  await assert.rejects(
    runFirmwareOperation(
      board,
      {kind: 'flash', image: new Uint8Array(20)},
      progress,
    ),
    /expected bootloader/,
  );
  assert.ok(closed);
});
