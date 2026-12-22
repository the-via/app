import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {Trans, useTranslation} from 'react-i18next';
import styled from 'styled-components';
import {useAppDispatch, useAppSelector} from 'src/store/hooks';
import {getSelectedFlashModeSupport} from 'src/store/menusSlice';
import {getSelectedFirmwareVersion} from 'src/store/firmwareSlice';
import {selectConnectedDeviceByPath} from 'src/store/devicesThunks';
import {
  getConnectedDevices,
  getSelectedConnectedDevice,
  getSelectedKeyboardAPI,
} from 'src/store/devicesSlice';
import {
  extension,
  connectBootloader,
  disconnectBootloader,
  getDfuDisconnectAction,
  getWebUsb,
  prepareImage,
  runFirmwareOperation,
  watchDfuDevices,
  type FirmwareOperation,
  type Bootloader,
} from 'src/utils/firmware/updater';
import {getSerial, flashCaterina} from 'src/utils/firmware/caterina';
import {getDirectoryPicker, copyUf2} from 'src/utils/firmware/uf2';
import {FirmwareError} from 'src/utils/firmware/errors';
import type {Phase, Progress} from 'src/utils/firmware/dfu';
import {hex} from 'src/utils/firmware/images';
import type {UsbDevice} from 'src/utils/firmware/usb';
import {AccentButton, PrimaryAccentButton} from '../inputs/accent-button';
import {FirmwareWarningDialog} from '../inputs/firmware-warning-dialog';
import {AccentSelect} from '../inputs/accent-select';
import {AccentSlider} from '../inputs/accent-slider';
import {AccentUploadButton} from '../inputs/accent-upload-button';
import {ControlRow, Detail, IndentedControlRow, Label, SubLabel} from './grid';
import {CenterPane} from './pane';

const phaseLabels: Record<Phase, string> = {
  Erasing: 'Erasing',
  Copying: 'Copying firmware…',
  Finalizing: 'Finalizing firmware transfer…',
  Writing: 'Writing firmware…',
  Verifying: 'Verifying firmware…',
  Restarting: 'Restarting keyboard…',
};

const Content = styled.section`
  box-sizing: border-box;
  max-width: 700px;
  margin: 0 auto;
  padding: 32px 20px;
  color: var(--color_label-highlighted);
  h1 {
    font-size: 24px;
    margin: 0 0 20px;
  }
  p {
    font-size: 16px;
    line-height: 1.5;
  }
  article {
    padding: 16px 0;
    border-top: 1px solid var(--border_color_cell);
  }
  article.firmware-controls {
    padding-top: 0;
  }
  .erase-details {
    padding: 8px 5px;
    border-bottom: 1px solid var(--border_color_cell);
  }
  .erase-details p {
    margin: 0 0 8px;
  }
  .bootloader-jump {
    padding-bottom: 16px;
  }
  ${ControlRow} + div[aria-live]:empty + button {
    margin-top: 20px;
  }
  .keyboard-selector + article,
  button.flash-action,
  output:not(:empty) {
    margin-top: 16px;
  }
  .flash-warning {
    margin: 12px 0 0;
  }
  small,
  output {
    display: block;
    margin-top: 8px;
    overflow-wrap: anywhere;
  }
  input,
  progress {
    accent-color: var(--color_accent);
  }
  progress {
    width: 100%;
  }
  button {
    margin: 4px 8px 4px 0;
  }
  ${Detail} > button {
    margin: 0;
  }
  ${SubLabel} {
    overflow-wrap: anywhere;
  }
  :focus-visible {
    outline: 2px solid var(--color_accent);
    outline-offset: 3px;
  }
`;

type Props = {
  onNavigationLockChange?: (locked: boolean) => void;
  params?: unknown;
};

export function FirmwareUpdate({onNavigationLockChange}: Props) {
  const {t} = useTranslation();
  const dispatch = useAppDispatch();
  const devices = useAppSelector(getConnectedDevices);
  const api = useAppSelector(getSelectedKeyboardAPI);
  const support = useAppSelector(getSelectedFlashModeSupport);
  const version = useAppSelector(getSelectedFirmwareVersion);
  const selected = useAppSelector(getSelectedConnectedDevice);
  const [switchingTo, setSwitchingTo] = useState<string>();
  const keyboard = selected?.productName || t('this keyboard');
  const options = Object.values(devices).map((device) => ({
    value: device.path,
    label: `${device.productName || t('Unnamed device')} (${hex(
      device.vendorId,
      4,
    )}:${hex(device.productId, 4)})`,
  }));
  const flashModeCommand =
    !switchingTo && support.kind === 'available' ? support.command : undefined;
  const [board, setBoard] = useState<Bootloader>();
  const methods = [
    {value: 'usb', label: t('DFU / Pi BOOTSEL')},
    {value: 'caterina', label: t('Caterina (ATmega32U4)')},
    {value: 'uf2', label: t('UF2 drive')},
  ] as const;
  const [method, setMethod] =
    useState<(typeof methods)[number]['value']>('usb');
  const target = method === 'usb' ? board : method;
  const available =
    method === 'usb'
      ? !!getWebUsb()
      : method === 'caterina'
      ? !!getSerial()
      : !!getDirectoryPicker();
  const pi = board?.profile.protocol === 'picoboot';
  const disconnectAction = board && getDfuDisconnectAction(board);
  const connectionLabel = !board
    ? 'Connect USB bootloader'
    : disconnectAction === 'exit'
    ? pi
      ? 'Exit BOOTSEL'
      : 'Exit DFU mode'
    : 'Disconnect DFU device';
  const [detectedDevices, setDetectedDevices] = useState(
    new Map<UsbDevice, string>(),
  );
  const [jumpAttempt, setJumpAttempt] = useState<{
    keyboard: string;
    before: Map<UsbDevice, string>;
    timedOut: boolean;
  }>();
  const newDfuDetected =
    !!jumpAttempt &&
    [...detectedDevices.keys()].some(
      (device) => !jumpAttempt.before.has(device),
    );
  useEffect(() => {
    if (newDfuDetected) setJumpAttempt(undefined);
  }, [newDfuDetected]);
  const [image, setImage] = useState<{name: string; bytes: Uint8Array}>();
  const [confirmingFlash, setConfirmingFlash] = useState(false);
  const [massErase, setMassErase] = useState(false);
  const [busy, setBusy] = useState(false);
  const [operationKind, setOperationKind] =
    useState<FirmwareOperation['kind']>();
  const navigationLocked = !!board || !!operationKind;
  useLayoutEffect(() => {
    onNavigationLockChange?.(navigationLocked);
  }, [navigationLocked, onNavigationLockChange]);
  const [jumpingFrom, setJumpingFrom] = useState<string>();
  useEffect(() => setJumpingFrom(undefined), [selected?.path]);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<Error>();
  const [percent, setPercent] = useState<number>();
  const working = useRef(false);
  const leavingDfu = useRef(false);
  const mounted = useRef(true);
  const revision = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      revision.current++;
    };
  }, []);

  const clearImage = () => {
    revision.current++;
    setConfirmingFlash(false);
    setMassErase(false);
    setImage(undefined);
  };
  useEffect(() => {
    const usb = getWebUsb();
    if (!usb || !window.isSecureContext) return;
    const onTimeout = () => {
      setJumpAttempt((current) =>
        current && current === jumpAttempt
          ? {...current, timedOut: true}
          : current,
      );
    };
    return watchDfuDevices(
      usb,
      setDetectedDevices,
      jumpAttempt && !jumpAttempt.timedOut ? onTimeout : undefined,
    );
  }, [jumpAttempt]);
  useEffect(() => {
    const usb = getWebUsb();
    const disconnect = (event: Event) => {
      if (
        !board ||
        (event as Event & {device: unknown}).device !== board.device
      )
        return;
      setBoard(undefined);
      if (working.current && !leavingDfu.current) return;
      clearImage();
      setStatus('Bootloader disconnected.');
    };
    usb?.addEventListener('disconnect', disconnect);
    return () => usb?.removeEventListener('disconnect', disconnect);
  }, [board]);

  const resetStatus = () => {
    setError(undefined);
    setStatus('');
    setPercent(undefined);
  };
  const report = (error: unknown) =>
    setError(error instanceof Error ? error : new Error(String(error)));
  async function switchKeyboard(path: string) {
    if (
      board ||
      busy ||
      switchingTo ||
      path === selected?.path ||
      !devices[path]
    )
      return;
    setSwitchingTo(path);
    setJumpAttempt(undefined);
    clearImage();
    setBoard(undefined);
    resetStatus();
    try {
      await dispatch(selectConnectedDeviceByPath(path));
    } catch (e) {
      if (mounted.current) report(e);
    } finally {
      if (mounted.current) setSwitchingTo(undefined);
    }
  }
  async function connect() {
    if (working.current) return;
    setMassErase(false);
    working.current = true;
    setBusy(true);
    resetStatus();
    try {
      const next = await connectBootloader();
      if (mounted.current) {
        clearImage();
        setJumpAttempt(undefined);
        setBoard(next);
      }
    } catch (e) {
      if (!mounted.current) return;
      if (e instanceof DOMException && e.name === 'NotFoundError') {
        setJumpAttempt(undefined);
        setStatus(
          'Device selection canceled. If your keyboard is missing from the device list, make sure it is in bootloader mode and that the required USB drivers and permissions are configured.',
        );
      } else {
        report(e);
        if (
          e instanceof DOMException &&
          ['SecurityError', 'NetworkError', 'InvalidStateError'].includes(
            e.name,
          )
        ) {
          setStatus(
            'Close other flashers and reconnect. On Windows, check that the bootloader uses WinUSB.',
          );
        }
      }
    } finally {
      working.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function disconnect() {
    if (!board || working.current) return;
    working.current = true;
    leavingDfu.current = true;
    setBusy(true);
    clearImage();
    const current = revision.current;
    resetStatus();
    try {
      const requested = await disconnectBootloader(board);
      if (mounted.current && current === revision.current) {
        setBoard(undefined);
        setStatus(
          requested
            ? pi
              ? 'BOOTSEL exit requested.'
              : 'DFU exit requested.'
            : disconnectAction === 'erased'
            ? 'Disconnected. The bootloader is ready for firmware.'
            : 'Disconnected. Reset the keyboard manually to leave DFU mode.',
        );
      }
    } catch (e) {
      if (mounted.current && current === revision.current) {
        setBoard(undefined);
        report(e);
      }
    } finally {
      leavingDfu.current = false;
      working.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function choose(file?: File) {
    const current = ++revision.current;
    setConfirmingFlash(false);
    setImage(undefined);
    resetStatus();
    if (!target || !file) return;
    try {
      const bytes = await prepareImage(file, target);
      if (current === revision.current) setImage({name: file.name, bytes});
    } catch (e) {
      if (current === revision.current) report(e);
    }
  }
  async function run(operation: FirmwareOperation) {
    if (!target || working.current) return;
    if (operation.kind === 'flash' && operation.image !== image?.bytes) return;
    const fullErase = operation.kind === 'erase' || operation.massErase;
    if (fullErase && (!massErase || !board?.canMassErase)) return;
    working.current = true;
    setBusy(true);
    setOperationKind(operation.kind);
    resetStatus();
    setStatus(
      method === 'caterina'
        ? 'Waiting for bootloader serial port selection…'
        : method === 'uf2'
        ? 'Waiting for bootloader drive selection…'
        : 'Connecting to the bootloader…',
    );
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    let restarting = false;
    let completed = false;
    try {
      const progress: Progress = (phase, done, total) => {
        restarting = phase === 'Restarting';
        setStatus(phaseLabels[phase]);
        setPercent(restarting ? 100 : Math.round((100 * done) / total));
      };
      let verified = false;
      if (board)
        verified = await runFirmwareOperation(board, operation, progress);
      else if (operation.kind === 'flash' && method === 'caterina') {
        if (!(await flashCaterina(operation.image, progress)))
          return setStatus(
            'Serial port selection canceled. Caterina remains active for only a few seconds. Reset your keyboard and select its bootloader port promptly after confirming the firmware update.',
          );
        verified = true;
      } else if (operation.kind === 'flash' && method === 'uf2') {
        const result = await copyUf2(operation.image, progress);
        if (result === 'canceled')
          return setStatus(
            'Drive selection canceled. No firmware was written. If your keyboard’s drive is missing, make sure it is in bootloader mode and appears as a removable drive on your computer.',
          );
        completed = result === 'copied';
        setStatus(
          completed
            ? 'UF2 copied. Check that the keyboard restarts. Firmware was not verified.'
            : 'The UF2 drive became unavailable. The keyboard may have restarted before VIA could confirm the copy. Check whether it’s running the new firmware before retrying.',
        );
        return;
      } else throw new Error('Unsupported firmware operation.');
      completed = true;
      if (operation.kind === 'erase') {
        setStatus(
          'Full chip erase verified. The bootloader is ready for firmware.',
        );
      } else {
        setStatus(
          verified
            ? 'Firmware written and verified.'
            : 'Firmware written. Readback was not verified.',
        );
      }
    } catch (e) {
      setStatus(
        method === 'uf2'
          ? 'VIA could not copy the UF2 file.'
          : restarting
          ? 'Firmware written. Reset the keyboard manually.'
          : 'Update stopped. Re-enter bootloader mode to retry.',
      );
      report(e);
    } finally {
      window.removeEventListener('beforeunload', guard);
      working.current = false;
      setBusy(false);
      setOperationKind(undefined);
      setPercent(undefined);
      if (board || completed) clearImage();
      if (!completed || operation.kind === 'flash') setBoard(undefined);
    }
  }
  const jump = async () => {
    if (
      !api ||
      !flashModeCommand ||
      !selected ||
      busy ||
      jumpingFrom === selected.path
    )
      return;
    const current = revision.current;
    resetStatus();
    setJumpingFrom(selected.path);
    setJumpAttempt(undefined);
    // Some firmware disconnects before replying to the VIA command. The
    // independent WebUSB chooser must stay available throughout that transition.
    try {
      await api.sendCustomMenuValue(flashModeCommand, () => {
        if (mounted.current && current === revision.current)
          setJumpAttempt({keyboard, before: detectedDevices, timedOut: false});
      });
    } catch (e) {
      if (mounted.current && current === revision.current && !working.current) {
        setStatus('');
        report(e);
      }
    } finally {
      if (mounted.current) setJumpingFrom(undefined);
    }
  };
  const supported =
    window.isSecureContext &&
    !!(getWebUsb() || getSerial() || getDirectoryPicker());
  const showJump = !!(api && selected && flashModeCommand && !board);
  function jumpAvailability() {
    if (switchingTo || support.kind === 'loading') return t('Loading...');
    if (support.kind === 'version') {
      const minimum = /^\s*\{id_firmware_version\}\s*>=\s*(\d+)\s*$/.exec(
        support.condition,
      );
      const requirement = minimum
        ? t(
            '{{keyboard}} supports a direct bootloader jump with VIA firmware version {{minimum}} or later.',
            {keyboard, minimum: minimum[1]},
          )
        : t(
            '{{keyboard}} supports a direct bootloader jump when {{condition}}.',
            {
              keyboard,
              condition: support.condition.replaceAll(
                '{id_firmware_version}',
                t('VIA firmware version'),
              ),
            },
          );
      return version === undefined
        ? requirement
        : requirement +
            ' ' +
            t('This keyboard reports version {{version}}.', {version});
    }
    if (support.kind === 'unread')
      return t(
        'Could not read the bootloader jump settings for {{keyboard}}.',
        {
          keyboard,
        },
      );
    if (support.kind === 'hidden')
      return t(
        'A direct bootloader jump is unavailable with the current settings on {{keyboard}}.',
        {keyboard},
      );
    return t('{{keyboard}} does not support a direct bootloader jump.', {
      keyboard,
    });
  }
  return (
    <CenterPane>
      <Content>
        <h1>{t('Firmware Update')}</h1>
        {!supported ? (
          <p>
            {t(
              'Open this app in Chrome or Edge over HTTPS or localhost to use WebUSB.',
            )}
          </p>
        ) : (
          <>
            <AccentSelect
              className="keyboard-selector"
              aria-label={t('Select keyboard')}
              options={options}
              value={
                options.find(
                  (option) => option.value === (switchingTo ?? selected?.path),
                ) ?? null
              }
              placeholder={
                options.length
                  ? t('Select keyboard')
                  : t('No VIA keyboard connected')
              }
              isDisabled={
                !!board ||
                busy ||
                !!switchingTo ||
                !!jumpingFrom ||
                !options.length
              }
              onChange={(option) => {
                if (
                  option &&
                  typeof option === 'object' &&
                  'value' in option &&
                  typeof option.value === 'string'
                )
                  void switchKeyboard(option.value);
              }}
            />
            {!board && !showJump && (selected || switchingTo) && (
              <p role="status">{jumpAvailability()}</p>
            )}
            {showJump && (
              <div className="bootloader-jump">
                <p>
                  <Trans
                    i18nKey="Click <strong>{{jump}}</strong> to restart {{keyboard}} in bootloader mode."
                    values={{
                      keyboard,
                      jump: t('Bootloader Jump'),
                    }}
                    components={{strong: <strong />}}
                  />
                </p>
                <AccentButton
                  disabled={busy || jumpingFrom === selected?.path}
                  onClick={jump}
                >
                  {t('Bootloader Jump')}
                </AccentButton>
              </div>
            )}
            <article>
              {!board && (
                <ControlRow>
                  <Label>{t('Update method')}</Label>
                  <Detail>
                    <AccentSelect
                      aria-label={t('Update method')}
                      options={methods}
                      value={methods.find((m) => m.value === method)}
                      isDisabled={busy}
                      onChange={(option) => {
                        const next = methods.find((m) => m === option);
                        if (!next || next.value === method) return;
                        clearImage();
                        resetStatus();
                        setJumpAttempt(undefined);
                        setMethod(next.value);
                      }}
                    />
                  </Detail>
                </ControlRow>
              )}
              {!available ? (
                <p>
                  {t(
                    method === 'caterina'
                      ? 'Web Serial is unavailable. Use Chrome or Edge on desktop.'
                      : method === 'uf2'
                      ? 'Drive selection is unavailable. Copy the UF2 file to the bootloader drive manually.'
                      : 'WebUSB is unavailable.',
                  )}
                </p>
              ) : method === 'caterina' ? (
                <p>
                  {t(
                    'Load your ATmega32U4 HEX file first. After confirming the flash, reset the keyboard and select its bootloader port promptly. Caterina only stays active for a few seconds.',
                  )}
                </p>
              ) : method === 'uf2' ? (
                <p>
                  {t(
                    'Load a UF2 file for your exact board. After confirming, select the bootloader drive containing INFO_UF2.TXT. VIA cannot verify the board model or read back the firmware.',
                  )}
                </p>
              ) : (
                <>
                  {!board &&
                    !showJump &&
                    !jumpAttempt &&
                    !detectedDevices.size && (
                      <p>
                        {t(
                          'Put the keyboard in DFU or BOOTSEL mode, then connect its bootloader.',
                        )}
                      </p>
                    )}
                  <div aria-live="polite">
                    {!board &&
                      jumpAttempt &&
                      !newDfuDetected &&
                      (jumpAttempt.timedOut ? (
                        <>
                          <p>
                            {t(
                              'Your browser can only automatically detect previously paired USB bootloaders. Click {{button}} to view and pair available devices.',
                              {button: t(connectionLabel)},
                            )}
                          </p>
                          <p>
                            {t(
                              'If the keyboard is missing, check that it entered bootloader mode. For a serial port or a mounted UF2 drive, select Caterina or UF2 drive under Update method.',
                            )}
                          </p>
                        </>
                      ) : (
                        <p>
                          {t(
                            'Waiting for {{keyboard}} to enter bootloader mode…',
                            {
                              keyboard: jumpAttempt.keyboard,
                            },
                          )}
                        </p>
                      ))}
                    {!board && detectedDevices.size > 0 && (
                      <p>
                        {t('Bootloader detected · {{devices}}', {
                          devices: [...detectedDevices.values()].join(', '),
                        })}
                      </p>
                    )}
                  </div>
                  <AccentButton
                    disabled={busy}
                    onClick={board ? disconnect : connect}
                  >
                    {t(connectionLabel)}
                  </AccentButton>
                  <small>
                    {board
                      ? [
                          board.profile.name,
                          board.device.productName,
                          hex(board.device.vendorId, 4) +
                            ':' +
                            hex(board.device.productId, 4),
                          board.destination,
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : 'STM32 / APM32 / AT32 / GD32V · STM32duino · Kiibohd · WB32 · Atmel / LUFA / QMK DFU · RP2040 / RP2350 BOOTSEL'}
                  </small>
                  {board && !busy && (
                    <small>
                      {disconnectAction === 'exit'
                        ? t(
                            pi
                              ? 'Exit BOOTSEL to switch VIA tabs.'
                              : 'Exit DFU mode to switch VIA tabs.',
                          )
                        : t('Disconnect the DFU device to switch VIA tabs.')}
                    </small>
                  )}
                </>
              )}
            </article>
            {target && available && (
              <article className="firmware-controls">
                <ControlRow>
                  <Label htmlFor="firmware-load">{t('Firmware file')}</Label>
                  <Detail>
                    <AccentUploadButton
                      id="firmware-load"
                      disabled={busy}
                      accept={extension(target)}
                      onLoad={([file]) => choose(file)}
                    >
                      {t('Load')}
                    </AccentUploadButton>
                  </Detail>
                </ControlRow>
                {image && (
                  <IndentedControlRow>
                    <SubLabel as="span">
                      {image.name} · {image.bytes.length.toLocaleString()} B
                    </SubLabel>
                  </IndentedControlRow>
                )}
                {board?.canMassErase && (
                  <ControlRow>
                    <Label htmlFor="firmware-mass-erase">
                      {t('Full Chip Erase')}
                    </Label>
                    <Detail>
                      <AccentSlider
                        id="firmware-mass-erase"
                        isChecked={massErase}
                        disabled={busy}
                        onChange={setMassErase}
                      />
                    </Detail>
                  </ControlRow>
                )}
                {board?.canMassErase && massErase && (
                  <div className="erase-details">
                    <p>
                      {t(
                        board.profile.protocol === 'avr'
                          ? 'This erases the application and on-chip EEPROM, including saved settings.'
                          : "When enabled, the firmware update process will perform a full chip erase of the keyboard's internal flash memory, including EEPROM.",
                      )}
                      <br />
                      {t(
                        'To erase the chip without flashing firmware, click {{button}}.',
                        {button: t('Full Chip Erase Only')},
                      )}
                    </p>
                    <AccentButton
                      disabled={busy}
                      onClick={() => run({kind: 'erase'})}
                    >
                      {t('Full Chip Erase Only')}
                    </AccentButton>
                  </div>
                )}
                {image && (
                  <>
                    <PrimaryAccentButton
                      className="flash-action"
                      aria-describedby={
                        !busy ? 'before-flash-warning' : undefined
                      }
                      disabled={busy}
                      onClick={() => setConfirmingFlash(true)}
                    >
                      {t(
                        massErase
                          ? 'Full Chip Erase and Flash'
                          : 'Flash firmware',
                      )}
                    </PrimaryAccentButton>
                    {!busy && (
                      <p className="flash-warning" id="before-flash-warning">
                        {t(
                          'During the firmware flashing process, do not disconnect the device from the computer and do not change VIA tab, close the website or browser.',
                        )}
                      </p>
                    )}
                  </>
                )}
              </article>
            )}
            {percent !== undefined && (
              <progress aria-label={t(status)} value={percent} max={100} />
            )}
            {operationKind === 'flash' && percent !== undefined && (
              <p className="flash-warning" role="alert">
                <strong>
                  {t(
                    'DO NOT DISCONNECT THE KEYBOARD FROM THE COMPUTER WHILE FLASHING FIRMWARE!!!',
                  )}
                </strong>
              </p>
            )}
            <output role="status">
              {t(status)}
              {percent !== undefined && ' · ' + percent + '%'}
            </output>
            {error && (
              <output role="alert">
                {t(
                  error.message,
                  error instanceof FirmwareError ? error.values : {},
                )}
              </output>
            )}
          </>
        )}
      </Content>
      {confirmingFlash && target && image && !busy && (
        <FirmwareWarningDialog
          flash
          onCancel={() => setConfirmingFlash(false)}
          onConfirm={() => {
            setConfirmingFlash(false);
            void run({kind: 'flash', image: image.bytes, massErase});
          }}
        />
      )}
    </CenterPane>
  );
}
