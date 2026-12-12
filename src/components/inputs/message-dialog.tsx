import {PropsWithChildren, useLayoutEffect, useRef} from 'react';
import styled from 'styled-components';
import {AccentButton} from './accent-button';
import {ModalContainer, PromptText} from './dialog-base';
import {useTranslation} from 'react-i18next';

const MessageDialogContainer = styled.dialog`
  padding: 0;
  border-width: 0;

  background: transparent;
  & > div {
    min-width: min(460px, calc(100vw - 40px));
  }
  &::backdrop {
    background: rgba(0, 0, 0, 0.75);
  }

  & > div {
    transition: transform 0.2s ease-out;
    transform: translateY(-20px);
  }

  &[open] > div {
    transform: translateY(0px);
  }
`;
const Controls = styled.div`
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 12px;
  & button:focus {
    outline: 2px solid var(--color_accent);
    outline-offset: 3px;
  }
`;
export const MessageDialog: React.FC<
  PropsWithChildren<{
    isOpen: boolean;
    onConfirm?(): void;
    onCancel?(): void;
    confirmLabel?: string;
    cancelLabel?: string;
    label?: string;
  }>
> = (props) => {
  const {t} = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog || !props.isOpen) return;
    dialog.showModal();
    cancelButton.current?.focus();
    return () => dialog.close();
  }, [props.isOpen]);
  return (
    <MessageDialogContainer
      ref={ref}
      aria-label={props.label}
      onCancel={(evt) => {
        evt.preventDefault();
        props.onCancel?.();
      }}
    >
      <ModalContainer>
        <PromptText>{props.children}</PromptText>
        <Controls>
          {props.cancelLabel && (
            <AccentButton ref={cancelButton} onClick={props.onCancel}>
              {t(props.cancelLabel)}
            </AccentButton>
          )}
          <AccentButton
            onClick={() => {
              ref.current?.close();
              props.onConfirm?.();
            }}
          >
            {t(props.confirmLabel || 'Confirm')}
          </AccentButton>
        </Controls>
      </ModalContainer>
    </MessageDialogContainer>
  );
};
