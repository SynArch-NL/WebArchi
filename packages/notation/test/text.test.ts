import { describe, expect, it } from 'vitest';

import {
  DEFAULT_FONT,
  ESTIMATED_MEASURE,
  KEPT_FONT_METRICS,
  KEPT_TEXT_LENGTH,
  KEPT_TEXT_WIDTHS,
  canvasMeasure,
  cssFont,
  drawLabel,
  fontPixels,
  layoutLabel,
  parseFont,
  svgMarkup,
  wrapText,
  type TextMeasure,
} from '../src/index.ts';

/** One pixel per character and lines of 10 pixels: easy to reason about. */
const MONO: TextMeasure = {
  width: (text) => text.length,
  lineHeight: () => 10,
  ascent: () => 8,
};

describe("Archi's fonts", () => {
  it('reads the SWT font data string', () => {
    expect(parseFont('1|Arial|8.0|0|WINDOWS|1|0|0|0|0|0|0|0|0|1|0|0|0|0|Arial')).toEqual({
      family: 'Arial',
      size: 8,
      bold: false,
      italic: false,
    });
    expect(parseFont('1|Arial|14.0|3|WINDOWS|1|0')).toMatchObject({
      size: 14,
      bold: true,
      italic: true,
    });
  });

  it('falls back to Segoe UI 9 for anything else', () => {
    expect(parseFont(undefined)).toBe(DEFAULT_FONT);
    expect(parseFont('')).toBe(DEFAULT_FONT);
    expect(parseFont('2|Arial|8.0|0')).toBe(DEFAULT_FONT);
    expect(parseFont('1|Arial|big|0')).toBe(DEFAULT_FONT);
    expect(fontPixels(DEFAULT_FONT)).toBe(12);
  });
});

describe('word wrapping', () => {
  it('keeps words whole where they fit', () => {
    expect(wrapText('Customer Data Access', 10, DEFAULT_FONT, MONO)).toEqual([
      'Customer',
      'Data',
      'Access',
    ]);
    expect(wrapText('Customer Data Access', 13, DEFAULT_FONT, MONO)).toEqual([
      'Customer Data',
      'Access',
    ]);
  });

  it('breaks a word wider than the line, and keeps line breaks', () => {
    expect(wrapText('Abcdefghijkl', 5, DEFAULT_FONT, MONO)).toEqual(['Abcde', 'fghij', 'kl']);
    expect(wrapText('One\nTwo', 50, DEFAULT_FONT, MONO)).toEqual(['One', 'Two']);
  });

  it('breaks a word wider than the line also where other words follow it', () => {
    // A regression: only the last word of a paragraph was broken.
    expect(wrapText('Abcdefghijkl xy', 5, DEFAULT_FONT, MONO)).toEqual(['Abcde', 'fghij', 'kl xy']);
    expect(wrapText('ab Cdefghijkl', 5, DEFAULT_FONT, MONO)).toEqual(['ab', 'Cdefg', 'hijkl']);
  });
});

describe('the place of a label', () => {
  const bounds = { x: 0, y: 0, width: 40, height: 60 };

  it('aligns lines in the box inside the margins', () => {
    const top = layoutLabel(
      'Ab Cd',
      { bounds, marginWidth: 4, marginHeight: 4, alignment: 2, position: 0 },
      DEFAULT_FONT,
      MONO,
    );
    expect(top).toEqual([{ text: 'Ab Cd', anchor: 'middle', at: { x: 20, y: 12 } }]);
    const left = layoutLabel(
      'Ab',
      { bounds, marginWidth: 4, marginHeight: 4, alignment: 1, position: 0 },
      DEFAULT_FONT,
      MONO,
    );
    expect(left[0]).toMatchObject({ anchor: 'start', at: { x: 4 } });
    const right = layoutLabel(
      'Ab',
      { bounds, marginWidth: 4, marginHeight: 4, alignment: 4, position: 0 },
      DEFAULT_FONT,
      MONO,
    );
    expect(right[0]).toMatchObject({ anchor: 'end', at: { x: 36 } });
  });

  it('places the lines at the top, the middle, or the bottom', () => {
    const box = { bounds, marginWidth: 4, marginHeight: 4, alignment: 2 };
    const text = ['a', 'b', 'c'].map((letter) => letter.repeat(20)).join(' '); // three lines
    expect(
      layoutLabel(text, { ...box, position: 0 }, DEFAULT_FONT, MONO).map((l) => l.at.y),
    ).toEqual([12, 22, 32]);
    expect(
      layoutLabel(text, { ...box, position: 1 }, DEFAULT_FONT, MONO).map((l) => l.at.y),
    ).toEqual([23, 33, 43]);
    expect(
      layoutLabel(text, { ...box, position: 2 }, DEFAULT_FONT, MONO).map((l) => l.at.y),
    ).toEqual([34, 44, 54]);
    expect(layoutLabel('', { ...box, position: 0 }, DEFAULT_FONT, MONO)).toEqual([]);
  });

  it('draws the lines as SVG text in the font of the figure', () => {
    const lines = layoutLabel(
      'A & B',
      { bounds, marginWidth: 4, marginHeight: 4, alignment: 2, position: 0 },
      DEFAULT_FONT,
      MONO,
    );
    expect(svgMarkup(drawLabel(lines, { ...DEFAULT_FONT, bold: true }, '#000000'))).toBe(
      '<g font-family="&quot;Segoe UI&quot;, sans-serif" font-size="12" font-weight="bold" fill="#000000">' +
        '<text x="20" y="12" text-anchor="middle">A &amp; B</text></g>',
    );
  });
});

describe('disabled text', () => {
  it('is engraved: a white copy a pixel down and right, under the text', () => {
    const lines = [{ text: 'Customer', anchor: 'middle' as const, at: { x: 60, y: 16 } }];
    const label = drawLabel(lines, DEFAULT_FONT, '#a0a0a0', true);
    expect(
      label.children?.map((text) => [text.attributes.x, text.attributes.y, text.attributes.fill]),
    ).toEqual([
      [61, 17, '#ffffff'],
      [60, 16, undefined],
    ]);
    expect(drawLabel(lines, DEFAULT_FONT, '#000000').children).toHaveLength(1);
  });
});

describe('estimating without a canvas (ESTIMATED_MEASURE)', () => {
  it("estimates each character's width from a sans-serif font's metrics", () => {
    const width = (text: string, font = DEFAULT_FONT) => ESTIMATED_MEASURE.width(text, font);
    // Segoe UI at 9 points is 12 pixels: Helvetica's widths in thousandths of that.
    expect(width('iii')).toBeLessThan(width('mmm'));
    expect(width('Insurance')).toBeCloseTo(
      ((278 + 556 + 500 + 556 + 333 + 556 + 556 + 500 + 556) / 1000) * 12,
      5,
    );
    expect(width('Insurance')).toBeLessThan(60);
    expect(width('Insurance', { ...DEFAULT_FONT, bold: true })).toBeCloseTo(
      width('Insurance') * 1.1,
      5,
    );
    expect(width('Insurance', { ...DEFAULT_FONT, size: 18 })).toBeCloseTo(
      width('Insurance') * 2,
      5,
    );
    // A character outside printable ASCII counts as an average lowercase letter.
    expect(width('é')).toBeCloseTo(0.556 * 12, 5);
    expect(width('')).toBe(0);
  });

  it("gives Archi's line metrics for its default font, and about 1.2 of the size otherwise", () => {
    expect(ESTIMATED_MEASURE.lineHeight(DEFAULT_FONT)).toBe(15);
    expect(ESTIMATED_MEASURE.ascent?.(DEFAULT_FONT)).toBe(12);
    const arial = { family: 'Arial', size: 12, bold: false, italic: false };
    expect(ESTIMATED_MEASURE.lineHeight(arial)).toBe(20);
    expect(ESTIMATED_MEASURE.ascent?.(arial)).toBe(15);
  });
});

describe('measuring with a canvas', () => {
  it('sets the CSS font of the Archi font before each measurement', () => {
    const fonts: string[] = [];
    const context = {
      font: '',
      measureText(text: string) {
        fonts.push(this.font);
        return { width: text.length * 7, fontBoundingBoxAscent: 11.6, fontBoundingBoxDescent: 3.2 };
      },
    };
    const measure = canvasMeasure(context);
    const arial = { family: 'Arial', size: 9, bold: false, italic: false };
    expect(measure.width('abc', DEFAULT_FONT)).toBe(21);
    expect(measure.lineHeight(arial)).toBe(15);
    expect(measure.ascent?.(arial)).toBe(12);
    expect(fonts[0]).toBe('12px "Segoe UI", sans-serif');
    expect(cssFont({ family: 'Arial', size: 9, bold: true, italic: true })).toBe(
      'italic bold 12px Arial, sans-serif',
    );
  });

  it("uses Archi's line metrics for its default font, Segoe UI at 9 points", () => {
    // The browser gives Segoe UI an ascent of 13 and a descent of 3; Windows gives Archi 12 and 3.
    const measure = canvasMeasure({
      font: '',
      measureText: (text: string) => ({
        width: text.length * 7,
        fontBoundingBoxAscent: 13,
        fontBoundingBoxDescent: 3,
      }),
    });
    expect(measure.lineHeight(DEFAULT_FONT)).toBe(15);
    expect(measure.ascent?.(DEFAULT_FONT)).toBe(12);
    expect(measure.lineHeight({ ...DEFAULT_FONT, bold: true })).toBe(15);
    expect(measure.lineHeight({ ...DEFAULT_FONT, size: 10 })).toBe(16);
  });

  describe('keeps what it measured (performance plan D5)', () => {
    /** A context that counts its measurements, by font and text. */
    function countingContext() {
      const measured: string[] = [];
      const context = {
        font: '',
        measureText(text: string) {
          measured.push(`${this.font}|${text}`);
          return {
            width: text.length * (this.font.includes('bold') ? 8 : 7),
            fontBoundingBoxAscent: 11.6,
            fontBoundingBoxDescent: 3.2,
          };
        },
      };
      return { context, measured };
    }
    const arial = { family: 'Arial', size: 9, bold: false, italic: false };

    it('measures a text once with a font, and again with another font', () => {
      const { context, measured } = countingContext();
      const measure = canvasMeasure(context);
      expect(measure.width('Customer', arial)).toBe(56);
      expect(measure.width('Customer', arial)).toBe(56);
      expect(measure.width('Customer', { ...arial, bold: true })).toBe(64);
      expect(measure.width('Client', arial)).toBe(42);
      expect(measured).toEqual([
        '12px Arial, sans-serif|Customer',
        'bold 12px Arial, sans-serif|Customer',
        '12px Arial, sans-serif|Client',
      ]);
    });

    it("measures a font's line once", () => {
      const { context, measured } = countingContext();
      const measure = canvasMeasure(context);
      expect(measure.lineHeight(arial)).toBe(15);
      expect(measure.ascent?.(arial)).toBe(12);
      expect(measure.lineHeight(arial)).toBe(15);
      expect(measured).toEqual(['12px Arial, sans-serif|Mg']);
    });

    it('gives the same lines when it wraps a text again, without measuring it again', () => {
      const { context, measured } = countingContext();
      const measure = canvasMeasure(context);
      const first = wrapText('Customer Information Service', 80, arial, measure);
      const count = measured.length;
      expect(wrapText('Customer Information Service', 80, arial, measure)).toEqual(first);
      expect(measured).toHaveLength(count);
    });

    it(`keeps the last ${String(KEPT_TEXT_WIDTHS)} texts, and measures older ones again`, () => {
      const { context, measured } = countingContext();
      const measure = canvasMeasure(context);
      for (let index = 0; index < KEPT_TEXT_WIDTHS; index += 1) {
        measure.width(`text ${String(index)}`, arial);
      }
      measure.width(`text ${String(KEPT_TEXT_WIDTHS - 1)}`, arial);
      measure.width('text 0', arial);
      expect(measured).toHaveLength(KEPT_TEXT_WIDTHS);
      for (let index = 0; index < KEPT_TEXT_WIDTHS; index += 1) {
        measure.width(`other ${String(index)}`, arial);
      }
      measure.width('text 5', arial);
      expect(measured).toHaveLength(2 * KEPT_TEXT_WIDTHS + 1);
    });

    it(`keeps the line metrics of at most ${String(KEPT_FONT_METRICS)} fonts`, () => {
      const { context, measured } = countingContext();
      const measure = canvasMeasure(context);
      const sized = (size: number) => ({ ...arial, size });
      for (let size = 1; size <= KEPT_FONT_METRICS; size += 1) {
        measure.lineHeight(sized(size));
      }
      measure.lineHeight(sized(1));
      expect(measured).toHaveLength(KEPT_FONT_METRICS);
      measure.lineHeight(sized(KEPT_FONT_METRICS + 1));
      measure.lineHeight(sized(1));
      expect(measured).toHaveLength(KEPT_FONT_METRICS + 2);
    });

    it(`does not keep a text longer than ${String(KEPT_TEXT_LENGTH)} characters`, () => {
      const { context, measured } = countingContext();
      const measure = canvasMeasure(context);
      const long = 'x'.repeat(KEPT_TEXT_LENGTH + 1);
      const longest = 'y'.repeat(KEPT_TEXT_LENGTH);
      expect(measure.width(long, arial)).toBe(measure.width(long, arial));
      measure.width(longest, arial);
      measure.width(longest, arial);
      expect(measured).toHaveLength(3);
    });
  });
});
