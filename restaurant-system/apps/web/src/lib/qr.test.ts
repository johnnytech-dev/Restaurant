/** QR encoder checks against the published values in ISO/IEC 18004 and known tables. */
import { describe, expect, it } from 'vitest';
import { formatBits, qrMatrix, qrSvg, rsDivisor, rsRemainder, tableUrl, versionBits } from './qr';

describe('Reed-Solomon (ISO/IEC 18004 Annex I example, version 1-M)', () => {
  it('produces the standard error-correction codewords for "01234567"', () => {
    const data = [0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11];
    expect(rsRemainder(data, rsDivisor(10))).toEqual([0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55]);
  });
});

describe('format and version information', () => {
  it('matches the standard format strings for level M', () => {
    const table = ['101010000010010', '101000100100101', '101111001111100', '101101101001011', '100010111111001', '100000011001110', '100111110010111', '100101010100000'];
    table.forEach((expected, mask) => expect(formatBits(mask).toString(2).padStart(15, '0')).toBe(expected));
  });

  it('matches the standard version strings', () => {
    expect(versionBits(7).toString(2).padStart(18, '0')).toBe('000111110010010100');
    expect(versionBits(10).toString(2).padStart(18, '0')).toBe('001010010011010011');
  });
});

describe('qrMatrix / qrSvg', () => {
  it('picks the smallest version that fits and draws the finder patterns', () => {
    const short = qrMatrix('https://studiocafe.com/menu?table=04'); // 39 bytes -> version 3 (29x29)
    expect(short.length).toBe(29);
    const finder = ['1111111', '1000001', '1011101', '1011101', '1011101', '1000001', '1111111'];
    const read = (x0: number, y0: number) => finder.map((_, y) => short[y0 + y].slice(x0, x0 + 7).map((v) => (v ? '1' : '0')).join(''));
    expect(read(0, 0)).toEqual(finder);
    expect(read(29 - 7, 0)).toEqual(finder);
    expect(read(0, 29 - 7)).toEqual(finder);
    expect(short[4 * 3 + 9][8]).toBe(true); // dark module
  });

  it('grows to larger versions (with version info from 7) and refuses text that is too long', () => {
    expect(qrMatrix('x'.repeat(120)).length).toBe(45); // version 7
    expect(() => qrMatrix('x'.repeat(400))).toThrow(RangeError);
  });

  it('renders an SVG with a quiet zone and an accessible label', () => {
    const svg = qrSvg('https://example.com/menu?table=04', { title: 'Table 04' });
    expect(svg).toMatch(/^<svg [^>]*viewBox="0 0 37 37"/); // 29 modules + 2 x 4 quiet zone
    expect(svg).toContain('aria-label="Table 04"');
    expect(svg).toContain('<path d="M');
  });

  it('builds zero-padded table URLs', () => {
    expect(tableUrl('https://studiocafe.com/', 4)).toBe('https://studiocafe.com/menu?table=04');
    expect(tableUrl('https://studiocafe.com', 12)).toBe('https://studiocafe.com/menu?table=12');
  });
});
