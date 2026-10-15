// Fonts as SWT's FontData strings, which Archi stores (FontFactoryTests covers SWT's fonts of the
// operating system, which a browser does not have; the default view font on Windows is from
// FontFactory.getDefaultViewOSFontData).

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_VIEW_FONT,
  fontDataString,
  isDefaultViewFont,
  parseFontData,
} from '../src/index.ts';

describe('parseFontData', () => {
  it('reads the short form and the long form of Windows', () => {
    expect(parseFontData('1|Arial|11.0|1|')).toEqual({
      name: 'Arial',
      height: 11,
      bold: true,
      italic: false,
    });
    expect(parseFontData('1|Arial|8.0|0|WINDOWS|1|0|0|0|0|0|0|0|0|1|0|0|0|0|Arial')).toEqual({
      name: 'Arial',
      height: 8,
      bold: false,
      italic: false,
    });
    expect(parseFontData('1|Segoe UI|9.5|3|')).toEqual({
      name: 'Segoe UI',
      height: 9.5,
      bold: true,
      italic: true,
    });
  });

  it('refuses what is not a font', () => {
    for (const value of [
      undefined,
      '',
      'Arial',
      '2|Arial|9.0|0|',
      '1||9.0|0|',
      '1|Arial|0|0|',
      '1|Arial|x|0|',
      '1|Arial|9.0|4|',
      '1|Arial|9.0|b|',
      '1|Arial|9.0',
    ]) {
      expect(parseFontData(value)).toBeUndefined();
    }
  });
});

describe('fontDataString', () => {
  it('writes the short form, with the height as Java writes a float', () => {
    expect(fontDataString({ name: 'Arial', height: 11, bold: true, italic: false })).toBe(
      '1|Arial|11.0|1|',
    );
    expect(fontDataString({ name: 'Arial', height: 9.5, bold: false, italic: true })).toBe(
      '1|Arial|9.5|2|',
    );
    const font = { name: 'Courier New', height: 12, bold: true, italic: true };
    expect(parseFontData(fontDataString(font))).toEqual(font);
  });

  it('refuses a name that cannot be stored', () => {
    expect(() => fontDataString({ ...DEFAULT_VIEW_FONT, name: 'A|B' })).toThrow(RangeError);
    expect(() => fontDataString({ ...DEFAULT_VIEW_FONT, name: ' ' })).toThrow(RangeError);
    expect(() => fontDataString({ ...DEFAULT_VIEW_FONT, height: 0 })).toThrow(RangeError);
  });
});

describe('isDefaultViewFont (FontCompoundCommand stores it as no font)', () => {
  it('is Segoe UI 9, plain', () => {
    expect(isDefaultViewFont(DEFAULT_VIEW_FONT)).toBe(true);
    expect(isDefaultViewFont({ ...DEFAULT_VIEW_FONT, bold: true })).toBe(false);
    expect(isDefaultViewFont({ ...DEFAULT_VIEW_FONT, height: 10 })).toBe(false);
    expect(isDefaultViewFont({ ...DEFAULT_VIEW_FONT, name: 'Arial' })).toBe(false);
  });
});
