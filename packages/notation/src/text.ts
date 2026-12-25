// The labels of figures: Archi's fonts, and the place of the text in a figure.
//
// Based on Archi (MIT, THIRD_PARTY_NOTICES.md):
//   com.archimatetool.editor/…/ui/FontFactory.java              getDefaultViewOSFontData (Windows)
//   com.archimatetool.editor/…/diagram/figures/TextPositionDelegate.java   position and alignment
//
// The word wrapping of draw2d's TextFlow (EPL-2.0) is rebuilt from its behaviour: words are kept
// whole where they fit, and a word wider than the line is broken. The engine measures the text,
// so the same layout serves every engine; the measurements differ per browser and font, so a
// label may break differently from Archi.

import type { Bounds, Point } from './geometry.ts';
import { svgElement, type SvgElement } from './svg.ts';

export interface Font {
  readonly family: string;
  /** The size in points, as Archi stores it. */
  readonly size: number;
  readonly bold: boolean;
  readonly italic: boolean;
}

/** Archi's default view font on Windows: Segoe UI, 9 points. */
export const DEFAULT_FONT: Font = { family: 'Segoe UI', size: 9, bold: false, italic: false };

/**
 * A font from Archi's SWT font data string, `1|Arial|8.0|0|WINDOWS|…`: version, name, height in
 * points, and style (1 bold, 2 italic). Anything else gives the default font.
 */
export function parseFont(value: string | undefined): Font {
  const [version, family, height, style] = (value ?? '').split('|');
  const size = Number(height);
  const styleBits = Number(style);
  if (
    version !== '1' ||
    !family ||
    !Number.isFinite(size) ||
    size <= 0 ||
    !Number.isInteger(styleBits)
  ) {
    return DEFAULT_FONT;
  }
  return { family, size, bold: (styleBits & 1) !== 0, italic: (styleBits & 2) !== 0 };
}

/** Points to CSS pixels at 96 dots per inch, the scale of Archi's views at 100%. */
export function fontPixels(font: Font): number {
  return (font.size * 96) / 72;
}

/** The ascent and the height of a line of a font, in pixels. */
export interface LineMetrics {
  readonly ascent: number;
  readonly height: number;
}

/** Measures text; the engine provides it, a browser with a canvas for example. */
export interface TextMeasure {
  width(text: string, font: Font): number;
  /** The height of a line of text, from the font's ascent, descent, and leading. */
  lineHeight(font: Font): number;
  /** The distance from the top of a line to its baseline; about 0.8 of the line if not given. */
  ascent?(font: Font): number;
}

/** A rough measure without a browser: an average character width, for tests and servers. */
export const APPROXIMATE_MEASURE: TextMeasure = {
  width: (text, font) => text.length * fontPixels(font) * 0.55,
  lineHeight: (font) => Math.ceil(fontPixels(font) * 1.33),
};

/**
 * The advance widths of the printable ASCII characters of Helvetica, in thousandths of the font
 * size (Adobe's Helvetica metrics), from the space to the tilde: a sans-serif font close to
 * Segoe UI, Archi's default font of views.
 */
const SANS_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556,
  556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667,
  611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667,
  667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500,
  222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
/** The width of a character outside that range: the average of a lowercase letter. */
const SANS_OTHER_WIDTH = 556;

/**
 * A measure without a browser that estimates each character's width from the metrics of a
 * sans-serif font, bold a tenth wider, and lines of about 1.2 of the font size, with Archi's line
 * metrics for its default font: for a server that draws a view, so that words break about where
 * a browser breaks them. The browser's own measure stays the reference.
 */
export const ESTIMATED_MEASURE: TextMeasure = {
  width(text, font) {
    let units = 0;
    for (const character of text) {
      const code = character.codePointAt(0) ?? 0;
      units += (code >= 32 && code <= 126 ? SANS_WIDTHS[code - 32] : undefined) ?? SANS_OTHER_WIDTH;
    }
    return (units / 1000) * fontPixels(font) * (font.bold ? 1.1 : 1);
  },
  lineHeight: (font) => estimatedMetrics(font).height,
  ascent: (font) => estimatedMetrics(font).ascent,
};

function estimatedMetrics(font: Font): LineMetrics {
  const archi = archiLineMetrics(font);
  if (archi !== undefined) {
    return archi;
  }
  const pixels = fontPixels(font);
  return { ascent: Math.round(pixels * 0.95), height: Math.ceil(pixels * 1.22) };
}

/**
 * Breaks text into lines of at most `maxWidth`, at spaces where possible and at line breaks. A
 * word wider than the line is broken by characters wherever it stands (Archi's default soft word
 * wrap); its last piece starts the next line. A character here is what a reader sees as one, a
 * grapheme cluster (#481): a break never splits a surrogate pair, such as an emoji, nor a letter
 * from its combining marks. A character wider than the line takes a line of its own, however many
 * marks it holds, and is clipped there as a wider letter is.
 *
 * Each piece of a broken word is the longest one that fits, at least a character, as trying ever
 * shorter pieces of the whole rest found it, which cost work cubic in the word's length. It is now
 * found by doubling and halving its length in characters (#474), then checked a little further
 * (`longestFittingPiece`) by at most a fixed number of measurements, so a word costs measurements
 * in proportion to its length and the logarithm of a line's length, also when it holds no letters
 * but marks or format characters. The words that a line takes are found by doubling and halving
 * their number in the same way (#569): a line takes words that fit together, and the next word does
 * not fit behind them. A line costs measurements in proportion to the logarithm of its words.
 */
export function wrapText(
  text: string,
  maxWidth: number,
  font: Font,
  measure: TextMeasure,
): string[] {
  const lines: string[] = [];
  const fits = (value: string) => measure.width(value, font) <= maxWidth;
  const breakWord = (word: string): string => {
    const ends = characterEnds(word);
    // The rest of the word starts at its character `first`, at code unit `start`.
    let first = 0;
    let start = 0;
    while (ends.length - first > 1) {
      const rest = ends.length - first;
      const from = start;
      const count = longestFittingPiece(word, ends, first, (characters) =>
        fits(word.slice(from, ends[first + characters - 1])),
      );
      if (count === rest) {
        break;
      }
      first += Math.max(1, count);
      const end = ends[first - 1] ?? word.length;
      lines.push(word.slice(start, end));
      start = end;
    }
    return word.slice(start);
  };
  for (const paragraph of text.split(/\r\n|\r|\n/)) {
    const words = paragraph.split(' ');
    // Where each word ends in the paragraph. A line is a part of the paragraph, as the words of a
    // line stand behind each other with their spaces.
    let end = -1;
    const ends = words.map((word) => (end += 1 + word.length));
    let line = '';
    let next = 0;
    while (next < words.length) {
      const word = words[next] ?? '';
      const wordEnd = ends[next] ?? paragraph.length;
      if (line === '' && word === '') {
        // A space at the start of a line leaves nothing on it.
        next += 1;
        continue;
      }
      // The line, or the word that begins one, with as many of the words behind it as fit.
      const start = wordEnd - word.length - (line === '' ? 0 : line.length + 1);
      const first = next;
      const count = longestFitting(words.length - first, (taken) =>
        fits(paragraph.slice(start, ends[first + taken - 1])),
      );
      if (count > 0) {
        next += count;
        line = paragraph.slice(start, ends[next - 1]);
        continue;
      }
      if (line !== '') {
        lines.push(line);
      }
      line = breakWord(word);
      next += 1;
    }
    lines.push(line);
  }
  return lines;
}

/** Splits text into the characters that a reader sees, its extended grapheme clusters. */
const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/**
 * Where each character of `word` ends, in code units: the end of its first grapheme cluster, of
 * its second, and so on to the word's length.
 */
function characterEnds(word: string): number[] {
  const ends: number[] = [];
  for (const { index, segment } of GRAPHEMES.segment(word)) {
    ends.push(index + segment.length);
  }
  return ends;
}

/**
 * How many letters added to a text always make it wider: a text measures wider than each of its
 * beginnings that is this many letters shorter, not counting marks and format characters, which
 * may add nothing. Adding one letter may make a text narrower in a script whose letters join: in a
 * canvas, Arabic `ل` measures wider than `لا`, a ligature, and `ث` wider than `ثع`, whose `ث` takes
 * its narrower joining form; a Persian word with a zero-width non-joiner narrowed over two letters
 * in bold.
 */
const WIDENING_LETTERS = 3;

/** A combining mark or a format character, such as a zero-width joiner: no letter of its own. */
const NOT_A_LETTER = /[\p{M}\p{Cf}]/u;

/**
 * The most code units by which a piece is tried longer than the first count that does not fit,
 * however few letters they hold. It bounds the work for a run of marks or format characters that
 * are characters of their own, such as a word of word joiners (#474's second review). Two letters
 * with a few marks each, where a text of a joining script was seen to narrow, take less than half
 * of it.
 */
const WIDENING_UNITS = 16;

/**
 * The number of characters (`ends`, from `characterEnds`) of the longest beginning of `word` from
 * its character `first` that fits, from 2 to the whole rest, or 1 or 0 when only one character or
 * none fits: the answer of trying ever shorter beginnings, from the whole rest down. The doubling
 * and halving of `longestFitting` finds a beginning that fits whose next one does not. Where
 * widths only grow as characters are added, that is the answer; where they can shrink
 * (`WIDENING_LETTERS`), a longer beginning may still fit, but only one with fewer than that many
 * letters beyond the one that did not fit, so those are tried too, longest first. Letters are
 * counted by code point. The window also ends after `WIDENING_UNITS` code units, so a run of marks
 * or format characters, which counts no letters, costs at most that many more measurements a
 * piece, and a word's work stays linear in its length; a Latin word costs two more.
 */
function longestFittingPiece(
  word: string,
  ends: readonly number[],
  first: number,
  fitsCount: (count: number) => boolean,
): number {
  const limit = ends.length - first;
  const found = longestFitting(limit, fitsCount);
  if (found === limit) {
    return found;
  }
  // `found + 1` characters were measured and do not fit; the window ends this far past them.
  const windowEnd = (ends[first + found] ?? word.length) + WIDENING_UNITS;
  let reach = found + 1;
  let letters = 0;
  while (reach < limit) {
    const from = ends[first + reach - 1] ?? word.length;
    const to = ends[first + reach] ?? word.length;
    if (to > windowEnd) {
      break;
    }
    for (const character of word.slice(from, to)) {
      if (!NOT_A_LETTER.test(character)) {
        letters += 1;
      }
    }
    if (letters >= WIDENING_LETTERS) {
      break;
    }
    reach += 1;
  }
  for (let count = reach; count > found + 1; count -= 1) {
    if (fitsCount(count)) {
      return count;
    }
  }
  return found;
}

/**
 * The largest count from 1 to `limit` for which `fitsCount` holds, or 0 when it holds for none,
 * for a test that holds up to some count and not beyond: the count doubles until the test fails,
 * then the gap is halved. It asks the test about twice the logarithm of the answer times. For any
 * other test it gives a count for which the test holds and not for the next one, or 0 when it
 * does not hold for 1.
 */
function longestFitting(limit: number, fitsCount: (count: number) => boolean): number {
  let low = 0;
  let high = limit + 1;
  let probe = 1;
  while (probe <= limit) {
    if (!fitsCount(probe)) {
      high = probe;
      break;
    }
    low = probe;
    if (probe === limit) {
      break;
    }
    probe = Math.min(probe * 2, limit);
  }
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (fitsCount(middle)) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return low;
}

export const TEXT_ALIGNMENT_LEFT = 1;
export const TEXT_ALIGNMENT_CENTER = 2;
export const TEXT_ALIGNMENT_RIGHT = 4;
export const TEXT_POSITION_TOP = 0;
export const TEXT_POSITION_CENTRE = 1;
export const TEXT_POSITION_BOTTOM = 2;

/** Where the label of a figure goes: the box of its text and the margins inside that box. */
export interface LabelBox {
  /**
   * The box of the text. It also clips the text, as draw2d clips a figure to its bounds: a word
   * that does not fit is broken (Archi's default soft word wrap), and lines below the box are cut.
   */
  readonly bounds: Bounds;
  readonly marginWidth: number;
  readonly marginHeight: number;
  readonly alignment: number;
  readonly position: number;
}

/** A line of a label: its text and the point of its baseline, by its alignment. */
export interface LabelLine {
  readonly text: string;
  readonly anchor: 'start' | 'middle' | 'end';
  readonly at: Point;
}

/**
 * The lines of a label in its box: wrapped to the width inside the margins, aligned left, centred,
 * or right, and placed at the top, the middle, or the bottom (`TextPositionDelegate`).
 */
export function layoutLabel(
  text: string,
  box: LabelBox,
  font: Font,
  measure: TextMeasure,
): LabelLine[] {
  if (text === '') {
    return [];
  }
  const inner = {
    x: box.bounds.x + box.marginWidth,
    y: box.bounds.y + box.marginHeight,
    width: Math.max(0, box.bounds.width - 2 * box.marginWidth),
    height: Math.max(0, box.bounds.height - 2 * box.marginHeight),
  };
  const lines = wrapText(text, inner.width, font, measure);
  const lineHeight = measure.lineHeight(font);
  const height = lines.length * lineHeight;
  const top =
    box.position === TEXT_POSITION_BOTTOM
      ? inner.y + inner.height - height
      : box.position === TEXT_POSITION_CENTRE
        ? inner.y + (inner.height - height) / 2
        : inner.y;
  const [anchor, x] =
    box.alignment === TEXT_ALIGNMENT_LEFT
      ? (['start', inner.x] as const)
      : box.alignment === TEXT_ALIGNMENT_RIGHT
        ? (['end', inner.x + inner.width] as const)
        : (['middle', inner.x + inner.width / 2] as const);
  const ascent = measure.ascent?.(font) ?? Math.round(lineHeight * 0.8);
  return lines.map((line, index) => ({
    text: line,
    anchor,
    at: { x, y: top + index * lineHeight + ascent },
  }));
}

/** The drawing of the lines of a label, in the font and colour of the figure. */
export function drawLabel(
  lines: readonly LabelLine[],
  font: Font,
  colour: string,
  ghosted = false,
): SvgElement {
  const text = (dx: number, dy: number, fill?: string): SvgElement[] =>
    lines.map((line) => ({
      tag: 'text',
      attributes: {
        x: line.at.x + dx,
        y: line.at.y + dy,
        'text-anchor': line.anchor,
        ...(fill === undefined ? {} : { fill }),
      },
      text: line.text,
    }));
  return svgElement(
    'g',
    {
      'font-family': cssFontFamily(font),
      'font-size': fontPixels(font),
      'font-weight': font.bold ? 'bold' : undefined,
      'font-style': font.italic ? 'italic' : undefined,
      fill: colour,
    },
    // Disabled text is engraved: a white copy a pixel down and right, under the grey text.
    ghosted ? [...text(1, 1, '#ffffff'), ...text(0, 0)] : text(0, 0),
  );
}

/** The part of a canvas 2D context that measures text; no DOM types needed. */
export interface TextContext {
  font: string;
  measureText(text: string): {
    readonly width: number;
    readonly fontBoundingBoxAscent?: number;
    readonly fontBoundingBoxDescent?: number;
  };
}

/** The CSS font of an Archi font, at 96 dots per inch. */
export function cssFont(font: Font): string {
  return `${font.italic ? 'italic ' : ''}${font.bold ? 'bold ' : ''}${fontPixels(font)}px ${cssFontFamily(font)}`;
}

/**
 * The CSS font family of an Archi font, with a fallback: the same list for measuring and for
 * drawing, so that text is drawn in the font it was wrapped for.
 */
export function cssFontFamily(font: Font): string {
  const family = /^[\w-]+$/.test(font.family) ? font.family : `"${font.family.replace(/"/g, '')}"`;
  return `${family}, sans-serif`;
}

/**
 * The line metrics that Archi gets from Windows where they differ from the browser's: Windows
 * gives Segoe UI at 9 points, Archi's default font of views, an ascent of 12 and a line of 15
 * pixels (measured in Archi's images), where the browser rounds its ascent of 12.95 to 13.
 */
const ARCHI_LINE_METRICS: ReadonlyMap<string, LineMetrics> = new Map([
  ['Segoe UI|9', { ascent: 12, height: 15 }],
]);

/** The line metrics that Archi gets for a font, where they are known, by family and size. */
function archiLineMetrics(font: Font): LineMetrics | undefined {
  return ARCHI_LINE_METRICS.get(`${font.family}|${String(font.size)}`);
}

/**
 * How many widths a canvas measure keeps at most: the texts of many large views, without growing for
 * as long as a tab is open. It keeps them in two halves: when the newer half is full, the older is
 * forgotten and the newer becomes the older, and a width found in the older moves to the newer.
 */
export const KEPT_TEXT_WIDTHS = 20_000;

/**
 * The longest text whose width a canvas measure keeps. A label's lines and the candidates of its
 * wrapping are shorter; a word wider than its line is broken by trying pieces of it, and a long
 * one, such as a pasted address, would fill the cache with long keys.
 */
export const KEPT_TEXT_LENGTH = 200;

/**
 * How many fonts' line metrics a canvas measure keeps before it forgets them and starts again. The
 * fonts come from the models, and a model may give every object a font of its own.
 */
export const KEPT_FONT_METRICS = 1_000;

/**
 * A measure with a canvas: the browser's own font metrics, or Archi's where they are known. A text
 * measured once with a font is not measured again (performance plan D5, #213): the scene of a view
 * is built again after every read, and wrapping measures the same labels and their pieces each time.
 * A font that changes while the page is open changes the widths: make a new measure then.
 */
export function canvasMeasure(context: TextContext): TextMeasure {
  let newer = new Map<string, number>();
  let older = new Map<string, number>();
  const keep = (key: string, width: number) => {
    if (newer.size >= KEPT_TEXT_WIDTHS / 2) {
      older = newer;
      newer = new Map();
    }
    newer.set(key, width);
  };
  const lineMetrics = new Map<string, LineMetrics>();
  const metrics = (font: Font): LineMetrics => {
    const archi = archiLineMetrics(font);
    if (archi !== undefined) {
      return archi;
    }
    const css = cssFont(font);
    const kept = lineMetrics.get(css);
    if (kept !== undefined) {
      return kept;
    }
    context.font = css;
    const sample = context.measureText('Mg');
    const ascent = sample.fontBoundingBoxAscent ?? fontPixels(font) * 0.9;
    const descent = sample.fontBoundingBoxDescent ?? fontPixels(font) * 0.25;
    const measured = { ascent: Math.round(ascent), height: Math.ceil(ascent + descent) };
    if (lineMetrics.size >= KEPT_FONT_METRICS) {
      lineMetrics.clear();
    }
    lineMetrics.set(css, measured);
    return measured;
  };
  return {
    width(text, font) {
      const css = cssFont(font);
      if (text.length > KEPT_TEXT_LENGTH) {
        context.font = css;
        return context.measureText(text).width;
      }
      // A character that no font holds, and that XML allows in no text, separates the two.
      const key = `${css}\u0000${text}`;
      const recent = newer.get(key);
      if (recent !== undefined) {
        return recent;
      }
      const earlier = older.get(key);
      if (earlier !== undefined) {
        keep(key, earlier);
        return earlier;
      }
      context.font = css;
      const width = context.measureText(text).width;
      keep(key, width);
      return width;
    },
    lineHeight: (font) => metrics(font).height,
    ascent: (font) => metrics(font).ascent,
  };
}
