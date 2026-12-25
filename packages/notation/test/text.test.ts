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

describe('wrapping a long word (#474)', () => {
  /**
   * A measure that counts its calls and the characters it measured, and fails at a budget, so that
   * a wrapping that costs more stops at once instead of running for minutes (#460: work, not time).
   */
  function countingMeasure(inner: TextMeasure, budget: { calls: number; characters: number }) {
    const counted = { calls: 0, characters: 0 };
    const measure: TextMeasure = {
      width(text, font) {
        counted.calls += 1;
        counted.characters += text.length;
        if (counted.calls > budget.calls || counted.characters > budget.characters) {
          throw new Error(`over budget: ${JSON.stringify(counted)}`);
        }
        return inner.width(text, font);
      },
      lineHeight: (font) => inner.lineHeight(font),
    };
    return { measure, counted };
  }

  /** Whole numbers below a limit, the same on every run, from the high bits of a 32-bit generator. */
  function pseudoRandom(start: number): (limit: number) => number {
    let seed = start;
    return (limit) => {
      seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
      return (seed >>> 16) % limit;
    };
  }

  /** The wrapping before #474: the longest piece found by trying ever shorter ones. */
  function wrapByShorterPieces(text: string, maxWidth: number, measure: TextMeasure): string[] {
    const lines: string[] = [];
    const fits = (value: string) => measure.width(value, DEFAULT_FONT) <= maxWidth;
    const breakWord = (word: string): string => {
      let rest = word;
      while (rest.length > 1 && !fits(rest)) {
        let end = rest.length - 1;
        while (end > 1 && !fits(rest.slice(0, end))) {
          end -= 1;
        }
        lines.push(rest.slice(0, end));
        rest = rest.slice(end);
      }
      return rest;
    };
    for (const paragraph of text.split(/\r\n|\r|\n/)) {
      let line = '';
      for (const word of paragraph.split(' ')) {
        const candidate = line === '' ? word : `${line} ${word}`;
        if (fits(candidate)) {
          line = candidate;
          continue;
        }
        if (line !== '') {
          lines.push(line);
        }
        line = breakWord(word);
      }
      lines.push(line);
    }
    return lines;
  }

  for (const length of [10_000, 100_000]) {
    it(`wraps a word of ${String(length)} characters with work linear in its length`, () => {
      const word = 'Wil'.repeat(Math.ceil(length / 3)).slice(0, length);
      // A line of some 15 characters: the word breaks into thousands of pieces.
      const { measure, counted } = countingMeasure(ESTIMATED_MEASURE, {
        calls: length,
        characters: 20 * length,
      });
      const lines = wrapText(word, 100, DEFAULT_FONT, measure);
      expect(lines.join('')).toBe(word);
      expect(lines.length).toBeGreaterThan(length / 30);
      for (const [index, line] of lines.entries()) {
        expect(ESTIMATED_MEASURE.width(line, DEFAULT_FONT)).toBeLessThanOrEqual(100);
        const next = lines[index + 1];
        if (next !== undefined) {
          // Each piece is the longest that fits.
          expect(ESTIMATED_MEASURE.width(`${line}${next.charAt(0)}`, DEFAULT_FONT)).toBeGreaterThan(
            100,
          );
        }
      }
      expect(counted.calls).toBeLessThan(length);
    });
  }

  it('breaks a long word after other words, and in a box too narrow for a character', () => {
    const word = 'x'.repeat(10_000);
    const { measure } = countingMeasure(MONO, { calls: 20_000, characters: 200_000 });
    expect(wrapText(`ab ${word} cd`, 7, DEFAULT_FONT, measure)).toEqual([
      'ab',
      ...Array.from({ length: 1428 }, () => 'xxxxxxx'),
      'xxxx cd',
    ]);
    // Each character costs three measurements here: itself, and the two longer pieces that a
    // joining script could still fit (#474's review).
    const narrow = countingMeasure(MONO, { calls: 40_000, characters: 200_000 });
    expect(wrapText(word, 0, DEFAULT_FONT, narrow.measure)).toEqual(
      Array.from({ length: 10_000 }, () => 'x'),
    );
  });

  it('puts many words on a line, or on many lines, with work that grows with the text', () => {
    const words = 'ab '.repeat(20_000);
    for (const [width, lines] of [
      [1_000_000, 1],
      [300, 200],
      [3, 20_000],
    ] as const) {
      const { measure } = countingMeasure(MONO, { calls: 200_000, characters: 2_000_000 });
      expect(wrapText(words, width, DEFAULT_FONT, measure), String(width)).toHaveLength(lines);
    }
  });

  it('puts the words on the lines that adding them one after the other gave, spaces included', () => {
    const next = pseudoRandom(569);
    const seen = new Set<string>();
    const parts = ['a', 'bc', 'defgh', 'ijklmnopqrstu', ' ', ' ', ' ', '  ', '\n'];
    for (let sample = 0; sample < 3_000; sample += 1) {
      const text = Array.from({ length: next(16) }, () => parts[next(parts.length)]).join('');
      const width = next(14);
      seen.add(text);
      expect(wrapText(text, width, DEFAULT_FONT, MONO), JSON.stringify([text, width])).toEqual(
        wrapByShorterPieces(text, width, MONO),
      );
    }
    expect(seen.size).toBeGreaterThan(2_000);
  });

  it('gives the lines that trying ever shorter pieces gave', () => {
    // A pseudo-random sample of texts and widths, the same on every run.
    const next = pseudoRandom(474);
    const characters = 'iIlWMm w.-\n';
    for (let sample = 0; sample < 500; sample += 1) {
      const text = Array.from(
        { length: 1 + next(60) },
        () => characters[next(characters.length)],
      ).join('');
      const width = next(80);
      for (const measure of [MONO, ESTIMATED_MEASURE]) {
        expect(wrapText(text, width, DEFAULT_FONT, measure)).toEqual(
          wrapByShorterPieces(text, width, measure),
        );
      }
      // The same texts in the letters of a joining script, whose widths can shrink.
      const joined = text.replace(
        /[iIlWM]/g,
        (character) => JOINING_LETTERS[character] ?? character,
      );
      expect(wrapText(joined, width / 3, DEFAULT_FONT, JOINING)).toEqual(
        wrapByShorterPieces(joined, width / 3, JOINING),
      );
    }
  });

  /**
   * A measure like a canvas's for a script whose letters join, where adding a letter can make a
   * text narrower: `L` alone is 9 wide but `LA`, a ligature like Arabic lam-alef, 7; `T` alone 11
   * but `TE` 9, as Arabic `ث` and `ثع` measure at 12 pixels; and `Y` alone 12 but `YE` 7 and `YEE`
   * 11, narrower over two letters. A letter not last takes its narrower joining form.
   */
  const FINAL_WIDTHS: Record<string, number> = { L: 9, A: 5, T: 11, E: 4, Y: 12 };
  const JOINING_WIDTHS: Record<string, number> = { L: 4, A: 5, T: 5, E: 4, Y: 3 };
  const JOINING: TextMeasure = {
    width(text) {
      let width = 0;
      for (let index = 0; index < text.length; index += 1) {
        const character = text.charAt(index);
        if (character === 'L' && text.charAt(index + 1) === 'A') {
          width += 7;
          index += 1;
          continue;
        }
        const widths = index === text.length - 1 ? FINAL_WIDTHS : JOINING_WIDTHS;
        width += widths[character] ?? 3;
      }
      return width;
    },
    lineHeight: () => 10,
  };
  /** The letters of the reference comparison mapped onto the joining ones. */
  const JOINING_LETTERS: Record<string, string> = { i: 'L', I: 'A', l: 'T', W: 'E', M: 'Y' };

  it('keeps the longest piece that fits where adding a letter narrows the text', () => {
    // `L` does not fit in 8, but `LA` does, as trying ever shorter pieces found.
    expect(wrapText('LALALA', 8, DEFAULT_FONT, JOINING)).toEqual(['LA', 'LA', 'LA']);
    // `T` does not fit in 10, but `TE` does.
    expect(wrapText('TETETE', 10, DEFAULT_FONT, JOINING)).toEqual(['TE', 'TE', 'TE']);
    // `Y` does not fit in 11, but `YEE`, two letters longer, does.
    expect(wrapText('YEEYEEYEE', 11, DEFAULT_FONT, JOINING)).toEqual(['YEE', 'YEE', 'YEE']);
    for (const [text, width] of [
      ['LALALA', 8],
      ['TETETE', 10],
      ['YEEYEEYEE', 11],
    ] as const) {
      expect(wrapText(text, width, DEFAULT_FONT, JOINING)).toEqual(
        wrapByShorterPieces(text, width, JOINING),
      );
    }
  });

  it('wraps a long word of a joining script with work linear in its length', () => {
    const word = 'LATEYEE'.repeat(1_500);
    // Pieces of some five letters: about eight measurements each, two of them past the search.
    const { measure } = countingMeasure(JOINING, {
      calls: 2 * word.length,
      characters: 20 * word.length,
    });
    const lines = wrapText(word, 30, DEFAULT_FONT, measure);
    expect(lines.join('')).toBe(word);
    expect(lines.slice(0, 50)).toEqual(
      wrapByShorterPieces(word.slice(0, 700), 30, JOINING).slice(0, 50),
    );
  });

  for (const [name, word, characters] of [
    // A word of marks alone, or of zero-width non-joiners, is one character as a reader sees it,
    // a grapheme cluster (#481): it takes a line of its own, measured once.
    ['combining marks', '\u0301'.repeat(10_000), 1],
    ['zero-width non-joiners', '\u200c'.repeat(10_000), 1],
    // Word joiners are format characters that are each a character of their own.
    ['word joiners', '\u2060'.repeat(10_000), 10_000],
    ['letters with 50 combining marks each', `a${'\u0301'.repeat(50)}`.repeat(200), 200],
  ] as const) {
    it(`wraps a word of 10,000 ${name} with work linear in its length`, () => {
      // Marks and format characters count no letters, so only the bound in code units ends the
      // pieces tried past the search (#474's second review): with the estimate, pieces of some 14
      // word joiners cost about 24 measurements each. Without that bound, a piece tries every
      // longer one up to the word's end, and the work is cubic.
      for (const inner of [MONO, ESTIMATED_MEASURE]) {
        const { measure } = countingMeasure(inner, {
          calls: 2 * word.length,
          characters: 40 * word.length,
        });
        const lines = wrapText(word, 100, DEFAULT_FONT, measure);
        expect(lines.join('')).toBe(word);
        expect(lines.length).toBeGreaterThan(Math.min(characters, word.length / 150) - 1);
      }
    });
  }

  it('does not count a format character as a letter of the pieces tried past the search', () => {
    // A zero-width non-joiner that measures nothing: `Y` does not fit in 11, but `Y`, the
    // non-joiner, and `EE`, two letters longer, does.
    const nonJoiner = '\u200c';
    const withNonJoiner: TextMeasure = {
      width: (text, font) => JOINING.width(text.replaceAll(nonJoiner, ''), font),
      lineHeight: () => 10,
    };
    const piece = `Y${nonJoiner}EE`;
    expect(wrapText(piece.repeat(3), 11, DEFAULT_FONT, withNonJoiner)).toEqual([
      piece,
      piece,
      piece,
    ]);
    expect(wrapText(piece.repeat(3), 11, DEFAULT_FONT, withNonJoiner)).toEqual(
      wrapByShorterPieces(piece.repeat(3), 11, withNonJoiner),
    );
  });

  it('counts the letters of a joining script outside the Basic Multilingual Plane by character', () => {
    // `Y` and `E` of the joining measure as two letters of Adlam, each two code units long.
    const adlamY = '\u{1E900}';
    const adlamE = '\u{1E901}';
    const adlam: TextMeasure = {
      width: (text, font) =>
        JOINING.width(text.replaceAll(adlamY, 'Y').replaceAll(adlamE, 'E'), font),
      lineHeight: () => 10,
    };
    const piece = `${adlamY}${adlamE}${adlamE}`;
    // `Y` does not fit in 11, but `YEE`, two letters and four code units longer, does.
    expect(wrapText(piece.repeat(3), 11, DEFAULT_FONT, adlam)).toEqual([piece, piece, piece]);
    expect(wrapText(piece.repeat(3), 11, DEFAULT_FONT, adlam)).toEqual(
      wrapByShorterPieces(piece.repeat(3), 11, adlam),
    );
  });
});

describe('breaking a word between whole characters (#481)', () => {
  const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  const characters = (text: string) =>
    Array.from(graphemes.segment(text), ({ segment }) => segment);

  /** The lines hold whole characters: no half of a surrogate pair, no mark without its base. */
  function expectWholeCharacters(text: string, lines: readonly string[]) {
    expect(lines.join('')).toBe(text);
    expect(lines.flatMap(characters)).toEqual(characters(text));
    for (const line of lines) {
      expect(line).not.toMatch(/^[\p{M}\udc00-\udfff]|[\ud800-\udbff]$/u);
    }
  }

  const emoji = '\u{1F600}';
  const family = '\u{1F469}\u200d\u{1F469}\u200d\u{1F467}';
  const flag = '\u{1F1F3}\u{1F1F1}';
  const accented = 'e\u0301';

  it('keeps an emoji whole where the line ends inside it', () => {
    // The line of three code units ends in the middle of the emoji.
    const lines = wrapText(`ab${emoji}cd`, 3, DEFAULT_FONT, MONO);
    expect(lines).toEqual(['ab', `${emoji}c`, 'd']);
    expectWholeCharacters(`ab${emoji}cd`, lines);
  });

  it('keeps a letter with its combining mark', () => {
    const lines = wrapText(`ab${accented}cd`, 3, DEFAULT_FONT, MONO);
    expect(lines).toEqual(['ab', `${accented}c`, 'd']);
    expectWholeCharacters(`ab${accented}cd`, lines);
  });

  it('keeps a sequence of emoji joined into one, and a flag, whole', () => {
    // Code points would split the family between its people and the flag between its letters.
    const text = `a${family}b${flag}c`;
    for (const width of [1, 2, 3, 4, 6, 9]) {
      expectWholeCharacters(text, wrapText(text, width, DEFAULT_FONT, MONO));
    }
    expect(wrapText(text, 6, DEFAULT_FONT, MONO)).toEqual(['a', family, `b${flag}c`]);
  });

  it('breaks between whole characters at every width, with either measure', () => {
    const text = `Wil${emoji}${accented}x${family}${'\u0301'.repeat(3)}${flag}a\u0308\u0301Wil`;
    for (const measure of [MONO, ESTIMATED_MEASURE]) {
      for (let width = 0; width < 60; width += 1) {
        expectWholeCharacters(text, wrapText(text, width, DEFAULT_FONT, measure));
      }
    }
  });

  it('gives a character wider than the line a line of its own, measured a few times', () => {
    const wide = `x${'\u0301'.repeat(10_000)}`;
    let measured = 0;
    const counting: TextMeasure = {
      width: (text, font) => {
        measured += text.length;
        return MONO.width(text, font);
      },
      lineHeight: () => 10,
    };
    expect(wrapText(`${wide}yz`, 100, DEFAULT_FONT, counting)).toEqual([wide, 'yz']);
    expect(measured).toBeLessThan(5 * wide.length);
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
