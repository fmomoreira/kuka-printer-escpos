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

const B64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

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

export function encodeLatin1(text: string, removeAccents = false): number[] {
  const safe = sanitizeEscPosText(text, removeAccents);
  const out: number[] = [];
  for (let i = 0; i < safe.length; i += 1) {
    out.push(safe.charCodeAt(i) & 0xff);
  }
  return out;
}

export function formatColumns(left: string, right: string, cols: number): string {
  const cleanLeft = left.trim();
  const cleanRight = right.trim();
  if (cleanLeft.length + 1 + cleanRight.length <= cols) {
    const spaces = cols - cleanLeft.length - cleanRight.length;
    return `${cleanLeft}${' '.repeat(spaces)}${cleanRight}`;
  }
  const maxLeft = Math.max(1, cols - cleanRight.length - 1);
  const truncated = cleanLeft.slice(0, maxLeft);
  const spaces = Math.max(1, cols - truncated.length - cleanRight.length);
  return `${truncated}${' '.repeat(spaces)}${cleanRight}`;
}

export function wrapText(text: string, cols: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      if (word.length <= cols) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += cols) {
          lines.push(word.slice(i, i + cols));
        }
      }
      continue;
    }

    if (current.length + 1 + word.length <= cols) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      if (word.length <= cols) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += cols) {
          const part = word.slice(i, i + cols);
          if (i + cols < word.length) lines.push(part);
          else current = part;
        }
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

/** Pure JS Uint8Array -> Base64 (no Node Buffer required, Hermes-safe). */
export function bytesToBase64(bytes: Uint8Array): string {
  let result = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const a = bytes[i];
    const b = i + 1 < len ? bytes[i + 1] : 0;
    const c = i + 2 < len ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;

    result += B64_CHARS[(triple >> 18) & 0x3f];
    result += B64_CHARS[(triple >> 12) & 0x3f];
    result += i + 1 < len ? B64_CHARS[(triple >> 6) & 0x3f] : '=';
    result += i + 2 < len ? B64_CHARS[triple & 0x3f] : '=';
  }
  return result;
}

/** Pure JS Base64 -> Uint8Array (no Node Buffer required, Hermes-safe). */
export function base64ToBytes(base64: string): Uint8Array {
  const cleaned = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  if (!cleaned) return new Uint8Array(0);
  const padding = cleaned.endsWith('==') ? 2 : cleaned.endsWith('=') ? 1 : 0;
  const outLen = Math.floor((cleaned.length * 3) / 4) - padding;
  const out = new Uint8Array(outLen);

  let outIdx = 0;
  for (let i = 0; i < cleaned.length; i += 4) {
    const c1 = B64_CHARS.indexOf(cleaned[i]);
    const c2 = B64_CHARS.indexOf(cleaned[i + 1]);
    const c3 = cleaned[i + 2] === '=' ? 0 : B64_CHARS.indexOf(cleaned[i + 2]);
    const c4 = cleaned[i + 3] === '=' ? 0 : B64_CHARS.indexOf(cleaned[i + 3]);

    const triple = (c1 << 18) | (c2 << 12) | (c3 << 6) | c4;
    if (outIdx < outLen) out[outIdx++] = (triple >> 16) & 0xff;
    if (outIdx < outLen) out[outIdx++] = (triple >> 8) & 0xff;
    if (outIdx < outLen) out[outIdx++] = triple & 0xff;
  }
  return out;
}
