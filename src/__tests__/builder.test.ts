import { describe, expect, it } from 'vitest';
import { EscPosBuilder } from '../builder';
import {
  base64ToBytes,
  bytesToBase64,
  formatColumns,
  sanitizeEscPosText,
  wrapText,
} from '../encoding';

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
});
