/** Epson ESC t n id for CP850 (Multilingual Latin 1). */
export const CODE_PAGE_CP850 = 2;
/** Epson ESC t n id for CP860 (Portuguese). */
export const CODE_PAGE_CP860 = 3;
/** Epson ESC t n id for Windows-1252. */
export const CODE_PAGE_CP1252 = 16;

export interface EncodeTextOptions {
  /**
   * ESC/POS code page id. 16 = CP1252, 2 = CP850, 3 = CP860.
   * Unknown ids fall back to CP1252. Ignored when `removeAccents` is set.
   */
  codePage?: number;
  /** Fold accents and punctuation to 7-bit ASCII. Default: false. */
  removeAccents?: boolean;
}

const ACCENT_MAP: Record<string, string> = {
  á: 'a', à: 'a', â: 'a', ã: 'a', ä: 'a', å: 'a',
  Á: 'A', À: 'A', Â: 'A', Ã: 'A', Ä: 'A', Å: 'A',
  é: 'e', è: 'e', ê: 'e', ë: 'e',
  É: 'E', È: 'E', Ê: 'E', Ë: 'E',
  í: 'i', ì: 'i', î: 'i', ï: 'i',
  Í: 'I', Ì: 'I', Î: 'I', Ï: 'I',
  ó: 'o', ò: 'o', ô: 'o', õ: 'o', ö: 'o',
  Ó: 'O', Ò: 'O', Ô: 'O', Õ: 'O', Ö: 'O',
  ú: 'u', ù: 'u', û: 'u', ü: 'u',
  Ú: 'U', Ù: 'U', Û: 'U', Ü: 'U',
  ç: 'c', Ç: 'C', ñ: 'n', Ñ: 'N',
  º: 'o', ª: 'a', '°': 'o',
};

/**
 * Sanitizes text for ESC/POS single-byte codecs (CP1252 / ASCII), stripping unsupported
 * Unicode glyphs (like emojis) so the stream never throws or prints broken Kanji bytes.
 */
export function sanitizeEscPosText(input: string, removeAccents = false): string {
  let text = input
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[—–]/g, '-')
    .replace(/…/g, '...')
    .replace(/[•·]/g, '-')
    .replace(/€/g, 'EUR')
    .replace(/\u00a0/g, ' ');

  if (removeAccents) {
    let stripped = '';
    for (const ch of text) {
      stripped += ACCENT_MAP[ch] ?? ch;
    }
    text = stripped;
  }

  const maxCode = removeAccents ? 126 : 255;
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 32 && code <= maxCode) {
      out += text[i];
    } else if (code === 9) {
      out += '  ';
    }
  }
  return out;
}

/** Legacy Latin-1 encoder: sanitize, then emit the low byte of each UTF-16 unit. */
export function encodeLatin1(text: string, removeAccents = false): number[] {
  const safe = sanitizeEscPosText(text, removeAccents);
  const out: number[] = [];
  for (let i = 0; i < safe.length; i += 1) {
    out.push(safe.charCodeAt(i) & 0xff);
  }
  return out;
}

/**
 * Bytes 0x80..0xFF of CP850. Source: Unicode.org CP850.TXT (Microsoft).
 * 16 rows of 8 code points.
 */
const CP850_HIGH = parseCodePoints(`
  00C7 00FC 00E9 00E2 00E4 00E0 00E5 00E7
  00EA 00EB 00E8 00EF 00EE 00EC 00C4 00C5
  00C9 00E6 00C6 00F4 00F6 00F2 00FB 00F9
  00FF 00D6 00DC 00F8 00A3 00D8 00D7 0192
  00E1 00ED 00F3 00FA 00F1 00D1 00AA 00BA
  00BF 00AE 00AC 00BD 00BC 00A1 00AB 00BB
  2591 2592 2593 2502 2524 00C1 00C2 00C0
  00A9 2563 2551 2557 255D 00A2 00A5 2510
  2514 2534 252C 251C 2500 253C 00E3 00C3
  255A 2554 2569 2566 2560 2550 256C 00A4
  00F0 00D0 00CA 00CB 00C8 0131 00CD 00CE
  00CF 2518 250C 2588 2584 00A6 00CC 2580
  00D3 00DF 00D4 00D2 00F5 00D5 00B5 00FE
  00DE 00DA 00DB 00D9 00FD 00DD 00AF 00B4
  00AD 00B1 2017 00BE 00B6 00A7 00F7 00B8
  00B0 00A8 00B7 00B9 00B3 00B2 25A0 00A0
`);

/** Bytes 0x80..0xFF of CP860 (DOS Portuguese). Source: Unicode.org CP860.TXT. */
const CP860_HIGH = parseCodePoints(`
  00C7 00FC 00E9 00E2 00E3 00E0 00C1 00E7
  00EA 00CA 00E8 00CD 00D4 00EC 00C3 00C2
  00C9 00C0 00C8 00F4 00F5 00F2 00DA 00F9
  00CC 00D5 00DC 00A2 00A3 00D9 20A7 00D3
  00E1 00ED 00F3 00FA 00F1 00D1 00AA 00BA
  00BF 00D2 00AC 00BD 00BC 00A1 00AB 00BB
  2591 2592 2593 2502 2524 2561 2562 2556
  2555 2563 2551 2557 255D 255C 255B 2510
  2514 2534 252C 251C 2500 253C 255E 255F
  255A 2554 2569 2566 2560 2550 256C 2567
  2568 2564 2565 2559 2558 2552 2553 256B
  256A 2518 250C 2588 2584 258C 2590 2580
  03B1 00DF 0393 03C0 03A3 03C3 00B5 03C4
  03A6 0398 03A9 03B4 221E 03C6 03B5 2229
  2261 00B1 2265 2264 2320 2321 00F7 2248
  00B0 2219 00B7 221A 207F 00B2 25A0 00A0
`);

/**
 * Windows-1252 bytes 0x80..0x9F. 0x0000 marks an undefined slot.
 * 0xA0..0xFF match Unicode code points and are handled as identity.
 */
const CP1252_C1 = parseCodePoints(`
  20AC 0000 201A 0192 201E 2026 2020 2021
  02C6 2030 0160 2039 0152 0000 017D 0000
  0000 2018 2019 201C 201D 2022 2013 2014
  02DC 2122 0161 203A 0153 0000 017E 0178
`);

const CP850_MAP = highByteMap(CP850_HIGH, 'CP850');
const CP860_MAP = highByteMap(CP860_HIGH, 'CP860');
const CP1252_C1_MAP = c1Map(CP1252_C1);

function parseCodePoints(hex: string): number[] {
  return hex
    .trim()
    .split(/\s+/)
    .map((token) => Number.parseInt(token, 16));
}

function highByteMap(table: readonly number[], name: string): Map<number, number> {
  if (table.length !== 128) {
    throw new Error(`${name} table must contain 128 entries, received ${table.length}.`);
  }
  const map = new Map<number, number>();
  for (let i = 0; i < table.length; i += 1) {
    const codePoint = table[i];
    if (codePoint >= 0x20 && codePoint <= 0x7e) {
      throw new Error(`${name} high byte 0x${(0x80 + i).toString(16)} maps to ASCII.`);
    }
    if (map.has(codePoint)) {
      throw new Error(`${name} duplicate code point U+${codePoint.toString(16)}.`);
    }
    map.set(codePoint, 0x80 + i);
  }
  return map;
}

function c1Map(table: readonly number[]): Map<number, number> {
  if (table.length !== 32) {
    throw new Error(`CP1252 C1 table must contain 32 entries, received ${table.length}.`);
  }
  const map = new Map<number, number>();
  for (let i = 0; i < table.length; i += 1) {
    const codePoint = table[i];
    if (codePoint === 0) continue;
    map.set(codePoint, 0x80 + i);
  }
  return map;
}

function encodeMapped(codePoint: number, high: Map<number, number>): number | undefined {
  if (codePoint >= 0x20 && codePoint <= 0x7e) return codePoint;
  return high.get(codePoint);
}

function encodeCp1252(codePoint: number): number | undefined {
  if (codePoint >= 0x20 && codePoint <= 0x7e) return codePoint;
  if (codePoint >= 0xa0 && codePoint <= 0xff) return codePoint;
  return CP1252_C1_MAP.get(codePoint);
}

function encodeCodePoint(codePoint: number, codePage: number): number | undefined {
  if (codePage === CODE_PAGE_CP850) return encodeMapped(codePoint, CP850_MAP);
  if (codePage === CODE_PAGE_CP860) return encodeMapped(codePoint, CP860_MAP);
  return encodeCp1252(codePoint);
}

/**
 * Encodes text for an ESC/POS single-byte code page.
 * Unmapped characters are dropped. Tab becomes two spaces.
 * Bytes below 0x20 are never emitted, so text cannot inject ESC/POS commands.
 * `removeAccents` forces 7-bit ASCII via {@link sanitizeEscPosText}.
 */
export function encodeText(text: string, options: EncodeTextOptions = {}): number[] {
  if (options.removeAccents) {
    return encodeLatin1(text, true);
  }

  const codePage = options.codePage ?? CODE_PAGE_CP1252;
  const out: number[] = [];
  for (let i = 0; i < text.length; ) {
    const codePoint = text.codePointAt(i) ?? 0;
    i += codePoint > 0xffff ? 2 : 1;
    if (codePoint === 0x09) {
      out.push(0x20, 0x20);
      continue;
    }
    const byte = encodeCodePoint(codePoint, codePage);
    if (byte !== undefined) out.push(byte);
  }
  return out;
}

/**
 * UTF-8 encoder with no `TextEncoder` dependency (Hermes-safe).
 * Preserves every code point, including newlines and non-Latin text.
 */
export function encodeUtf8(text: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < text.length; ) {
    const codePoint = text.codePointAt(i) ?? 0;
    i += codePoint > 0xffff ? 2 : 1;
    if (codePoint < 0x80) {
      out.push(codePoint);
    } else if (codePoint < 0x800) {
      out.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f));
    } else if (codePoint < 0x10000) {
      out.push(
        0xe0 | (codePoint >> 12),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    } else {
      out.push(
        0xf0 | (codePoint >> 18),
        0x80 | ((codePoint >> 12) & 0x3f),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f),
      );
    }
  }
  return new Uint8Array(out);
}
