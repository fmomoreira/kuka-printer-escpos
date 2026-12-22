import { describe, expect, it } from 'vitest';
import {
  CODE128_MAX_PAYLOAD_BYTES,
  EscPosBuilder,
  QR_MAX_STORE_BYTES,
} from '../builder';
import { encodeUtf8 } from '../codepages';
import {
  base64ToBytes,
  bytesToBase64,
  formatColumns,
  sanitizeEscPosText,
  wrapText,
} from '../encoding';
import { KukaPrinterError } from '../errors';

function decodeLatin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

describe('EscPosBuilder', () => {
  it('builds a 58mm receipt with init, raw logo, columns, QR code, and feed', () => {
    const fakeLogo = new Uint8Array([0x1d, 0x76, 0x30, 0x00, 1, 0, 1, 0, 0xaa]);

    const bytes = new EscPosBuilder({ paper: '58mm' })
      .init()
      .raw(fakeLogo)
      .align('center')
      .bold(true)
      .size(1, 2)
      .line('KUKA PRINTER')
      .resetStyle()
      .hr('=')
      .columns('2x Cafe Expresso', 'R$ 14,00')
      .columns('TOTAL', 'R$ 14,00', { bold: true, heightMult: 2 })
      .qrcode('https://npmjs.com/package/@kuka-printer/escpos', { size: 5 })
      .feed(3)
      .build();

    // ESC @ + FS . + ESC t 16
    expect(Array.from(bytes.slice(0, 7))).toEqual([0x1b, 0x40, 0x1c, 0x2e, 0x1b, 0x74, 16]);

    // Logo GS v 0 precedes title
    const logoIdx = bytes.findIndex(
      (_, i) => bytes[i] === 0x1d && bytes[i + 1] === 0x76 && bytes[i + 2] === 0x30,
    );
    const str = decodeLatin1(bytes);
    expect(logoIdx).toBeGreaterThan(0);
    expect(logoIdx).toBeLessThan(str.indexOf('KUKA PRINTER'));

    expect(str).toContain('================================');
    expect(str).toContain('2x Cafe Expresso');
    expect(str).toContain('R$ 14,00');

    // QR Code print command GS ( k 3 0 49 81 48
    const qrPrintIdx = bytes.findIndex(
      (_, i) =>
        bytes[i] === 0x1d &&
        bytes[i + 1] === 0x28 &&
        bytes[i + 2] === 0x6b &&
        bytes[i + 6] === 81,
    );
    expect(qrPrintIdx).toBeGreaterThan(0);
  });

  it('supports 80mm paper (48 columns) and ASCII accent stripping', () => {
    const bytes = new EscPosBuilder({ paper: '80mm', removeAccents: true })
      .init()
      .hr('-')
      .columns('Pão de Queijo & Café', 'R$ 12,50')
      .barcode('12345678')
      .cut(true)
      .build();

    const str = decodeLatin1(bytes);
    expect(str).toContain('-'.repeat(48));
    expect(str).toContain('Pao de Queijo & Cafe');
    // Partial cut GS V 1 at end
    expect(Array.from(bytes.slice(-3))).toEqual([0x1d, 0x56, 1]);
  });

  it('wraps long lines and formats two-column rows accurately', () => {
    expect(wrapText('Restaurante Nova Trilha Grill Self Service', 20)).toEqual([
      'Restaurante Nova',
      'Trilha Grill Self',
      'Service',
    ]);

    const row = formatColumns('Item A', 'R$ 10,00', 20);
    expect(row.length).toBe(20);
    expect(row).toBe('Item A      R$ 10,00');
  });

  it('sanitizes unsupported Unicode glyphs and round-trips Base64 bytes 0..255', () => {
    expect(sanitizeEscPosText('Atenção — Café ☕️', false)).toBe('Atenção - Café ');
    expect(sanitizeEscPosText('Atenção — Café ☕️', true)).toBe('Atencao - Cafe ');

    const allBytes = new Uint8Array(256);
    for (let i = 0; i < 256; i += 1) allBytes[i] = i;
    expect(Array.from(base64ToBytes(bytesToBase64(allBytes)))).toEqual(
      Array.from(allBytes),
    );
  });

  it('wraps and aligns using the effective width when characters are magnified', () => {
    const width = Math.max(1, Math.floor(32 / 2));
    expect(width).toBe(16);

    const wrapped = wrapText('ABCDEFGHIJKLMNOPQRSTUVWXYZ012345', width);
    expect(wrapped).toEqual(['ABCDEFGHIJKLMNOP', 'QRSTUVWXYZ012345']);
    expect(wrapped.every((line) => line.length <= width)).toBe(true);

    const row = formatColumns('Produto', 'R$ 9,90', width);
    expect(row.length).toBe(width);
    expect(row.startsWith('Produto')).toBe(true);
    expect(row.endsWith('R$ 9,90')).toBe(true);
    expect(row).not.toBe(formatColumns('Produto', 'R$ 9,90', 32));

    const magnified = new EscPosBuilder({ cols: 32 })
      .size(2, 2)
      .text('ABCDEFGHIJKLMNOPQRSTUVWXYZ012345')
      .columns('Produto', 'R$ 9,90')
      .build();
    const magnifiedText = decodeLatin1(magnified);
    expect(magnifiedText).toContain('ABCDEFGHIJKLMNOP\nQRSTUVWXYZ012345');
    expect(magnifiedText).toContain(row);
    expect(magnifiedText).not.toContain('ABCDEFGHIJKLMNOPQRSTUVWXYZ012345');

    const restored = new EscPosBuilder({ cols: 32 })
      .size(2, 1)
      .resetStyle()
      .text('ABCDEFGHIJKLMNOPQRSTUVWXYZ012345')
      .build();
    expect(decodeLatin1(restored)).toContain('ABCDEFGHIJKLMNOPQRSTUVWXYZ012345');

    const rule = new EscPosBuilder({ cols: 32 }).size(2, 1).hr('=').build();
    expect(decodeLatin1(rule)).toContain('='.repeat(32));
    const lastSize = findLast(rule, [0x1d, 0x21]);
    expect(lastSize).toBeGreaterThanOrEqual(0);
    expect(rule[lastSize + 2]).toBe(0);
    expect(lastSize).toBeLessThan(rule.indexOf(0x3d));
  });

  it('init restores full column wrapping after size(2, 2)', () => {
    const bytes = new EscPosBuilder({ cols: 32 })
      .size(2, 2)
      .init()
      .text('ABCDEFGHIJKLMNOPQRSTUVWXYZ012345')
      .build();

    expect(decodeLatin1(bytes)).toContain('ABCDEFGHIJKLMNOPQRSTUVWXYZ012345');
  });

  it('encodes text with the selected code page', () => {
    const cp1252 = new EscPosBuilder().init().line('Não €').build();
    expect(Array.from(cp1252.slice(0, 7))).toEqual([0x1b, 0x40, 0x1c, 0x2e, 0x1b, 0x74, 16]);
    expect(Array.from(cp1252.slice(7))).toEqual([0x4e, 0xe3, 0x6f, 0x20, 0x80, 0x0a]);

    const cp850 = new EscPosBuilder({ codePage: 2 }).init().line('Não').build();
    expect(Array.from(cp850.slice(0, 7))).toEqual([0x1b, 0x40, 0x1c, 0x2e, 0x1b, 0x74, 2]);
    expect(Array.from(cp850.slice(7))).toEqual([0x4e, 0xc6, 0x6f, 0x0a]);

    const cp860 = new EscPosBuilder({ codePage: 3 }).init().line('Não').build();
    expect(Array.from(cp860.slice(0, 7))).toEqual([0x1b, 0x40, 0x1c, 0x2e, 0x1b, 0x74, 3]);
    expect(Array.from(cp860.slice(7))).toEqual([0x4e, 0x84, 0x6f, 0x0a]);

    const ascii = new EscPosBuilder({ removeAccents: true }).line('Não').build();
    expect(Array.from(ascii)).toEqual([0x4e, 0x61, 0x6f, 0x0a]);
  });

  it('stores QR payloads as raw UTF-8 and rejects oversized data', () => {
    const payload = '000201\nBR.GOV.BCB.PIX\ncafé';
    const bytes = new EscPosBuilder().qrcode(payload).build();
    expect(extractQrPayload(bytes)).toEqual(Array.from(encodeUtf8(payload)));
    expect(extractQrPayload(bytes)).toContain(0x0a);
    expect(extractQrPayload(bytes)).toContain(0xc3);

    const limit = QR_MAX_STORE_BYTES - 3;
    expect(() => new EscPosBuilder().qrcode('A'.repeat(limit))).not.toThrow();

    const builder = new EscPosBuilder().init();
    const before = builder.build().length;
    expect(() => builder.qrcode('A'.repeat(limit + 1))).toThrow(KukaPrinterError);
    try {
      builder.qrcode('ç'.repeat(4000));
    } catch (error) {
      expect(error).toBeInstanceOf(KukaPrinterError);
      expect((error as KukaPrinterError).code).toBe('INVALID_INPUT');
    }
    expect(builder.build().length).toBe(before);
  });

  it('escapes CODE128 braces and rejects payloads that would wrap the length byte', () => {
    const bytes = new EscPosBuilder().barcode('A{B\nC\x1b').build();
    const payload = extractCode128(bytes);
    expect(payload).toEqual([0x7b, 0x42, 0x41, 0x7b, 0x7b, 0x42, 0x43]);
    expect(payload).not.toContain(0x1b);
    expect(payload).not.toContain(0x0a);

    expect(() => new EscPosBuilder().barcode('A'.repeat(CODE128_MAX_PAYLOAD_BYTES - 2))).not.toThrow();

    const builder = new EscPosBuilder().init();
    const before = builder.toBase64();
    expect(() => builder.barcode('A'.repeat(CODE128_MAX_PAYLOAD_BYTES - 1))).toThrow(KukaPrinterError);
    expect(() => builder.barcode('{'.repeat(127))).toThrow(KukaPrinterError);
    try {
      builder.barcode('{'.repeat(200));
    } catch (error) {
      expect(error).toBeInstanceOf(KukaPrinterError);
      expect((error as KukaPrinterError).code).toBe('INVALID_INPUT');
    }
    expect(builder.toBase64()).toBe(before);
    expect(new EscPosBuilder().barcode('\n\x1b').build().length).toBe(0);
  });
});

function findLast(bytes: Uint8Array, pattern: number[]): number {
  for (let i = bytes.length - pattern.length; i >= 0; i -= 1) {
    let match = true;
    for (let j = 0; j < pattern.length; j += 1) {
      if (bytes[i + j] !== pattern[j]) {
        match = false;
        break;
      }
    }
    if (match) return i;
  }
  return -1;
}

function extractQrPayload(bytes: Uint8Array): number[] {
  for (let i = 0; i < bytes.length - 8; i += 1) {
    if (
      bytes[i] === 0x1d &&
      bytes[i + 1] === 0x28 &&
      bytes[i + 2] === 0x6b &&
      bytes[i + 5] === 49 &&
      bytes[i + 6] === 80 &&
      bytes[i + 7] === 48
    ) {
      const storeLen = bytes[i + 3] + (bytes[i + 4] << 8);
      return Array.from(bytes.slice(i + 8, i + 8 + (storeLen - 3)));
    }
  }
  throw new Error('QR payload not found');
}

function extractCode128(bytes: Uint8Array): number[] {
  for (let i = 0; i < bytes.length - 4; i += 1) {
    if (bytes[i] === 0x1d && bytes[i + 1] === 0x6b && bytes[i + 2] === 73) {
      const len = bytes[i + 3];
      return Array.from(bytes.slice(i + 4, i + 4 + len));
    }
  }
  throw new Error('CODE128 payload not found');
}
