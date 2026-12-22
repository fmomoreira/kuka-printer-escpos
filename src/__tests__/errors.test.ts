import { describe, expect, it } from 'vitest';
import { KukaPrinterError, type KukaPrinterErrorCode } from '../errors';

const CODES: KukaPrinterErrorCode[] = [
  'BLUETOOTH_OFF',
  'PERMISSION_DENIED',
  'INVALID_MAC',
  'CONNECT_FAILED',
  'WRITE_FAILED',
  'PLATFORM_UNSUPPORTED',
  'INVALID_INPUT',
  'IMAGE_ENCODE_ERROR',
];

describe('KukaPrinterError', () => {
  it('exposes a stable code, name, and optional cause', () => {
    const root = new Error('socket reset');
    const error = new KukaPrinterError('WRITE_FAILED', 'printer write failed', { cause: root });

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(KukaPrinterError);
    expect(Object.getPrototypeOf(error)).toBe(KukaPrinterError.prototype);
    expect(error.name).toBe('KukaPrinterError');
    expect(error.code).toBe('WRITE_FAILED');
    expect(error.message).toBe('printer write failed');
    expect(error.cause).toBe(root);

    for (const code of CODES) {
      expect(new KukaPrinterError(code, code).code).toBe(code);
    }
  });
});
