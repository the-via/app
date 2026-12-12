import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import styled from 'styled-components';
import {MessageDialog} from './message-dialog';

const WarningText = styled.div`
  max-width: 62ch;
`;

type Props = {onConfirm: () => void; onCancel: () => void};

export function FirmwareWarningDialog({
  onConfirm,
  onCancel,
  flash = false,
}: Props & {flash?: boolean}) {
  const {t} = useTranslation();
  const title = t('Before you flash firmware');
  return (
    <MessageDialog
      isOpen
      label={title}
      confirmLabel={flash ? 'Confirm flash' : 'I understand the risks'}
      cancelLabel={flash ? 'Abort' : undefined}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <WarningText>
        {[
          title,
          t(
            'Only flash firmware intended for your exact keyboard PCB model and revision. Obtain firmware files only from trusted sources, such as the keyboard manufacturer or the firmware project’s official release page.',
          ),
          t(
            'Selecting the wrong file or interrupting a flash can corrupt the firmware on your keyboard. Keep the keyboard connected, stay on the Firmware Update tab, and keep the page and browser open until flashing is complete. Unplugging the keyboard, refreshing the page, or closing the browser during flashing can leave the keyboard unresponsive or even brick it. Recovery may require specialized tools or advanced procedures.',
          ),
          t(
            'You flash or update firmware entirely at your own risk. VIA’s authors, maintainers, contributors, and community helpers accept no responsibility for keyboard damage, bricked devices, data loss, or any other consequences of a firmware update.',
          ),
        ].join('\n\n')}
      </WarningText>
    </MessageDialog>
  );
}

export function FirmwareTabWarning({onCancel}: Pick<Props, 'onCancel'>) {
  const [open, setOpen] = useState(
    () =>
      !sessionStorage.getItem('hideFirmwareTabWarning') &&
      Number(localStorage.getItem('firmwareTabWarningSeen') || 0) < 5,
  );
  if (!open) return null;
  return (
    <FirmwareWarningDialog
      onCancel={onCancel}
      onConfirm={() => {
        sessionStorage.setItem('hideFirmwareTabWarning', '1');
        const count = Number(localStorage.getItem('firmwareTabWarningSeen') || 0);
        localStorage.setItem('firmwareTabWarningSeen', String(count + 1));
        setOpen(false);
      }}
    />
  );
}
