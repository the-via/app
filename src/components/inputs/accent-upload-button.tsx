import React from 'react';
import {AccentButton} from './accent-button';
type Props = {
  id?: string;
  accept?: string;
  disabled?: boolean;
  onLoad: (files: File[]) => void;
  multiple?: boolean;
  inputRef?: React.MutableRefObject<HTMLInputElement | undefined>;
  children: string;
};

export function AccentUploadButton(props: Props) {
  const localInput = React.useRef<HTMLInputElement>();
  const input = props.inputRef ?? localInput;
  function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.currentTarget.files ?? []);
    e.currentTarget.value = '';
    if (files.length) props.onLoad(files);
  }
  return (
    <>
      <AccentButton
        id={props.id}
        type="button"
        disabled={props.disabled}
        onClick={() => input.current?.click()}
      >
        {props.children}
      </AccentButton>
      <input
        ref={(node) => {
          input.current = node ?? undefined;
        }}
        type="file"
        multiple={props.multiple}
        disabled={props.disabled}
        accept={props.accept ?? 'application/json'}
        hidden
        onChange={onChange}
      />
    </>
  );
}
