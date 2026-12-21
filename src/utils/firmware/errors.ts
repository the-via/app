// Keep the translation key separate from protocol-specific diagnostic values.
export class FirmwareError extends Error {
  constructor(
    message: string,
    readonly values: Record<string, string | number>,
  ) {
    super(message);
  }
}
