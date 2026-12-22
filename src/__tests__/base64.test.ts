import { describe, expect, it } from 'vitest';
import { base64ToBytes, bytesToBase64 } from '../base64';
import { KukaPrinterError } from '../errors';

describe('base64', () => {
  it('round-trips every byte and chunk boundaries without quadratic concatenation', () => {
    expect(bytesToBase64(Uint8Array.of(0x4d, 0x61, 0x6e))).toBe('TWFu');
    expect(Array.from(base64ToBytes('TWFu'))).toEqual([0x4d, 0x61, 0x6e]);
    expect(bytesToBase64(Uint8Array.of(0xff))).toBe('/w==');
    expect(bytesToBase64(new Uint8Array(0))).toBe('');
    expect(Array.from(base64ToBytes(''))).toEqual([]);

    const allBytes = new Uint8Array(256);
    for (let i = 0; i < 256; i += 1) allBytes[i] = i;
    expect(Array.from(base64ToBytes(bytesToBase64(allBytes)))).toEqual(Array.from(allBytes));

    for (const size of [1, 2, 3, 4, 5, 6144, 8193, 10000]) {
      const bytes = new Uint8Array(size);
      for (let i = 0; i < size; i += 1) bytes[i] = i & 0xff;
      expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual(Array.from(bytes));
    }
  });

  it('accepts ASCII whitespace and rejects invalid characters, bad padding, and oversized output', () => {
    expect(Array.from(base64ToBytes(' TWF u\n'))).toEqual([0x4d, 0x61, 0x6e]);
    expect(Array.from(base64ToBytes('\t/w==\r\n'))).toEqual([0xff]);
    expect(Array.from(base64ToBytes('   \n\t'))).toEqual([]);

    expect(() => base64ToBytes('****')).toThrow(KukaPrinterError);
    expect(() => base64ToBytes('TWF-')).toThrow(KukaPrinterError);
    expect(() => base64ToBytes('TWFuQQ')).toThrow(KukaPrinterError);
    expect(() => base64ToBytes('TWF=u')).toThrow(KukaPrinterError);
    expect(() => base64ToBytes('====')).toThrow(KukaPrinterError);
    expect(() => base64ToBytes('Q===')).toThrow(KukaPrinterError);
    expect(() => base64ToBytes('QR==')).toThrow(KukaPrinterError);

    try {
      base64ToBytes('****');
    } catch (error) {
      expect(error).toBeInstanceOf(KukaPrinterError);
      expect((error as KukaPrinterError).code).toBe('INVALID_INPUT');
    }

    expect(Array.from(base64ToBytes('TWFu', { maxDecodedBytes: 3 }))).toEqual([
      0x4d, 0x61, 0x6e,
    ]);
    expect(() => base64ToBytes('TWFu', { maxDecodedBytes: 2 })).toThrow(KukaPrinterError);
    expect(() => base64ToBytes('TWFu', { maxDecodedBytes: Number.NaN })).toThrow(KukaPrinterError);
  });
});
