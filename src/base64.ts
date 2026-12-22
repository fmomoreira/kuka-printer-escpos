import { KukaPrinterError } from './errors';

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** O(1) alphabet lookup. -1 means the ASCII byte is not a Base64 digit. */
const B64_LOOKUP = new Int8Array(128);
B64_LOOKUP.fill(-1);
for (let i = 0; i < B64_ALPHABET.length; i += 1) {
  B64_LOOKUP[B64_ALPHABET.charCodeAt(i)] = i;
}

const B64_CODES = new Uint8Array(64);
for (let i = 0; i < 64; i += 1) {
  B64_CODES[i] = B64_ALPHABET.charCodeAt(i);
}

const EQUALS = 61;
/** Keep `String.fromCharCode` argument lists small enough for Hermes. */
const CHUNK_CHARS = 1024;

export interface Base64DecodeOptions {
  /**
   * Reject the payload when the decoded byte length would exceed this value.
   * Checked before the output buffer is allocated.
   */
  maxDecodedBytes?: number;
}

function isAsciiWhitespace(code: number): boolean {
  return code === 9 || code === 10 || code === 13 || code === 32 || code === 12;
}

function invalidBase64(message: string): KukaPrinterError {
  return new KukaPrinterError('INVALID_INPUT', message);
}

/**
 * Uint8Array -> Base64 without quadratic string concatenation.
 * Digits are buffered and flushed with chunked `String.fromCharCode` + `join`.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  const len = bytes.length;
  if (len === 0) return '';

  const parts: string[] = [];
  const codes: number[] = [];

  const flush = (): void => {
    if (codes.length === 0) return;
    parts.push(String.fromCharCode(...codes));
    codes.length = 0;
  };

  for (let i = 0; i < len; i += 3) {
    const a = bytes[i];
    const b = i + 1 < len ? bytes[i + 1] : 0;
    const c = i + 2 < len ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;

    codes.push(B64_CODES[(triple >> 18) & 0x3f]);
    codes.push(B64_CODES[(triple >> 12) & 0x3f]);
    codes.push(i + 1 < len ? B64_CODES[(triple >> 6) & 0x3f] : EQUALS);
    codes.push(i + 2 < len ? B64_CODES[triple & 0x3f] : EQUALS);

    if (codes.length >= CHUNK_CHARS) flush();
  }

  flush();
  return parts.join('');
}

/**
 * Strict Base64 -> Uint8Array. ASCII whitespace is ignored. Invalid characters,
 * non-canonical padding, and oversized payloads throw `KukaPrinterError`
 * instead of being stripped or decoded into corrupted bytes.
 */
export function base64ToBytes(base64: string, options?: Base64DecodeOptions): Uint8Array {
  const filtered: number[] = [];

  for (let i = 0; i < base64.length; i += 1) {
    const code = base64.charCodeAt(i);
    if (isAsciiWhitespace(code)) continue;
    if (code !== EQUALS && (code > 127 || B64_LOOKUP[code] < 0)) {
      throw invalidBase64(
        `Invalid Base64 character ${JSON.stringify(base64[i])} at index ${i}.`,
      );
    }
    filtered.push(code);
  }

  if (filtered.length === 0) return new Uint8Array(0);

  if (filtered.length % 4 !== 0) {
    throw invalidBase64(
      `Malformed Base64: length ${filtered.length} is not a multiple of 4.`,
    );
  }

  let padding = 0;
  for (let i = filtered.length - 1; i >= 0 && filtered[i] === EQUALS; i -= 1) {
    padding += 1;
  }
  if (padding > 2) {
    throw invalidBase64('Malformed Base64 padding.');
  }

  const dataLen = filtered.length - padding;
  const sextets = new Uint8Array(filtered.length);
  for (let i = 0; i < dataLen; i += 1) {
    const code = filtered[i];
    if (code === EQUALS || code > 127 || B64_LOOKUP[code] < 0) {
      throw invalidBase64('Malformed Base64 padding.');
    }
    sextets[i] = B64_LOOKUP[code];
  }

  if (padding === 2 && (sextets[dataLen - 1] & 0x0f) !== 0) {
    throw invalidBase64('Malformed Base64 padding.');
  }
  if (padding === 1 && (sextets[dataLen - 1] & 0x03) !== 0) {
    throw invalidBase64('Malformed Base64 padding.');
  }

  const outLen = (filtered.length / 4) * 3 - padding;
  const maxDecoded = options?.maxDecodedBytes;
  if (maxDecoded !== undefined) {
    if (!Number.isFinite(maxDecoded) || maxDecoded < 0) {
      throw invalidBase64('maxDecodedBytes must be a finite, non-negative number.');
    }
    if (outLen > maxDecoded) {
      throw invalidBase64(
        `Decoded Base64 length ${outLen} exceeds maxDecodedBytes ${maxDecoded}.`,
      );
    }
  }

  const out = new Uint8Array(outLen);
  let outIdx = 0;
  for (let i = 0; i < filtered.length; i += 4) {
    const c1 = sextets[i];
    const c2 = sextets[i + 1];
    const c3 = i + 2 < dataLen ? sextets[i + 2] : 0;
    const c4 = i + 3 < dataLen ? sextets[i + 3] : 0;
    const triple = (c1 << 18) | (c2 << 12) | (c3 << 6) | c4;
    if (outIdx < outLen) out[outIdx++] = (triple >> 16) & 0xff;
    if (outIdx < outLen) out[outIdx++] = (triple >> 8) & 0xff;
    if (outIdx < outLen) out[outIdx++] = triple & 0xff;
  }
  return out;
}
