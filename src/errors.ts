/** Stable error codes for Bluetooth, protocol, and input failures. */
export type KukaPrinterErrorCode =
  | 'BLUETOOTH_OFF'
  | 'PERMISSION_DENIED'
  | 'INVALID_MAC'
  | 'CONNECT_FAILED'
  | 'WRITE_FAILED'
  | 'PLATFORM_UNSUPPORTED'
  | 'INVALID_INPUT'
  | 'IMAGE_ENCODE_ERROR';

export interface KukaPrinterErrorOptions {
  /** Underlying error or value that caused this failure. */
  cause?: unknown;
}

/**
 * Typed error for printer, permission, and ESC/POS input failures.
 * `cause` is stored explicitly so the field exists on Hermes (no ES2022 Error options).
 */
export class KukaPrinterError extends Error {
  readonly code: KukaPrinterErrorCode;
  readonly cause?: unknown;

  constructor(code: KukaPrinterErrorCode, message: string, options?: KukaPrinterErrorOptions) {
    super(message);
    this.name = 'KukaPrinterError';
    this.code = code;
    if (options && 'cause' in options) {
      this.cause = options.cause;
    }
    Object.setPrototypeOf(this, new.target.prototype);
    if (typeof Error.captureStackTrace === 'function') {
      Error.captureStackTrace(this, KukaPrinterError);
    }
  }
}
