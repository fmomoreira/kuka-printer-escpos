import { describe, expect, it } from 'vitest';
import {
  CODE_PAGE_CP1252,
  CODE_PAGE_CP850,
  CODE_PAGE_CP860,
  encodeLatin1,
  encodeText,
  encodeUtf8,
} from '../encoding';

describe('code pages', () => {
  it('maps Portuguese text for CP1252, CP850, CP860, and 7-bit ASCII', () => {
    expect(encodeText('Não', { codePage: CODE_PAGE_CP1252 })).toEqual([0x4e, 0xe3, 0x6f]);
    expect(encodeText('ção', { codePage: CODE_PAGE_CP1252 })).toEqual([0xe7, 0xe3, 0x6f]);
    expect(encodeText('ÁÉÍÓÚÇãõºª', { codePage: CODE_PAGE_CP1252 })).toEqual([
      0xc1, 0xc9, 0xcd, 0xd3, 0xda, 0xc7, 0xe3, 0xf5, 0xba, 0xaa,
    ]);
    expect(encodeText('€', { codePage: CODE_PAGE_CP1252 })).toEqual([0x80]);
    expect(encodeText('—', { codePage: CODE_PAGE_CP1252 })).toEqual([0x97]);
    expect(encodeText('A\tB😀', { codePage: CODE_PAGE_CP1252 })).toEqual([0x41, 0x20, 0x20, 0x42]);

    expect(encodeText('Não', { codePage: CODE_PAGE_CP850 })).toEqual([0x4e, 0xc6, 0x6f]);
    expect(encodeText('ção', { codePage: CODE_PAGE_CP850 })).toEqual([0x87, 0xc6, 0x6f]);
    expect(encodeText('áàâãéêíóôõúç', { codePage: CODE_PAGE_CP850 })).toEqual([
      0xa0, 0x85, 0x83, 0xc6, 0x82, 0x88, 0xa1, 0xa2, 0x93, 0xe4, 0xa3, 0x87,
    ]);
    expect(encodeText('ÁÀÂÃÉÊÍÓÔÕÚÇ', { codePage: CODE_PAGE_CP850 })).toEqual([
      0xb5, 0xb7, 0xb6, 0xc7, 0x90, 0xd2, 0xd6, 0xe0, 0xe2, 0xe5, 0xe9, 0x80,
    ]);
    expect(encodeText('€', { codePage: CODE_PAGE_CP850 })).toEqual([]);

    expect(encodeText('Não', { codePage: CODE_PAGE_CP860 })).toEqual([0x4e, 0x84, 0x6f]);
    expect(encodeText('ção', { codePage: CODE_PAGE_CP860 })).toEqual([0x87, 0x84, 0x6f]);
    expect(encodeText('áàâãéêíóôõúç', { codePage: CODE_PAGE_CP860 })).toEqual([
      0xa0, 0x85, 0x83, 0x84, 0x82, 0x88, 0xa1, 0xa2, 0x93, 0x94, 0xa3, 0x87,
    ]);
    expect(encodeText('ÁÀÂÃÉÊÍÓÔÕÚÇ', { codePage: CODE_PAGE_CP860 })).toEqual([
      0x86, 0x91, 0x8f, 0x8e, 0x90, 0x89, 0x8b, 0x9f, 0x8c, 0x99, 0x96, 0x80,
    ]);

    expect(encodeText('São Paulo, ação €', { removeAccents: true })).toEqual(
      [...'Sao Paulo, acao EUR'].map((ch) => ch.charCodeAt(0)),
    );
    expect(encodeLatin1('\u2014\u20ac', false)).toEqual(
      [...'-EUR'].map((ch) => ch.charCodeAt(0)),
    );
  });

  it('keeps each code page injective and inside the printable byte range', () => {
    expect(mappedBytes(CODE_PAGE_CP1252).size).toBe(218);
    expect(mappedBytes(CODE_PAGE_CP850).size).toBe(223);
    expect(mappedBytes(CODE_PAGE_CP860).size).toBe(223);
  });

  it('encodes UTF-8 without TextEncoder, preserving newlines and non-BMP characters', () => {
    const samples = ['', 'A', 'ç', 'não\n', '😀', 'Pix\nlinha'];
    for (const sample of samples) {
      expect(Array.from(encodeUtf8(sample))).toEqual(Array.from(new TextEncoder().encode(sample)));
    }
    expect(Array.from(encodeUtf8('a\nb'))).toEqual([0x61, 0x0a, 0x62]);
    expect(encodeText('a\nb', { codePage: CODE_PAGE_CP1252 })).toEqual([0x61, 0x62]);
  });
});

function mappedBytes(codePage: number): Map<number, number> {
  const seen = new Map<number, number>();
  for (let codePoint = 0x20; codePoint <= 0x2700; codePoint += 1) {
    const bytes = encodeText(String.fromCodePoint(codePoint), { codePage });
    if (bytes.length === 0) continue;
    if (bytes.length !== 1 || bytes[0] < 0x20 || bytes[0] === 0x7f || bytes[0] > 0xff) {
      throw new Error(
        `U+${codePoint.toString(16)} encoded to ${bytes.join(',')} on page ${codePage}`,
      );
    }
    const previous = seen.get(bytes[0]);
    if (previous !== undefined) {
      throw new Error(
        `U+${codePoint.toString(16)} and U+${previous.toString(16)} both encode to 0x${bytes[0].toString(16)}`,
      );
    }
    seen.set(bytes[0], codePoint);
  }
  return seen;
}
