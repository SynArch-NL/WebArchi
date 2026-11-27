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
 * wrap); its last piece starts the next line.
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
 * How many widths a canvas measure keeps before it forgets them all and starts again: the texts of
 * many large views, and the pieces that wrapping tries, without growing for as long as a tab is open.
 */
export const KEPT_TEXT_WIDTHS = 20_000;

/**
 * A measure with a canvas: the browser's own font metrics, or Archi's where they are known. A text
 * measured once with a font is not measured again (performance plan D5, #213): the scene of a view
 * is built again after every read, and wrapping measures the same labels and their pieces each time.
 * The fonts are the system's, which do not change while the page is open.
 */
export function canvasMeasure(context: TextContext): TextMeasure {
  const widths = new Map<string, number>();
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
    lineMetrics.set(css, measured);
    return measured;
  };
  return {
    width(text, font) {
      const css = cssFont(font);
      // A character that no font and no text holds separates the two.
      const key = `${css}\u0000${text}`;
      const kept = widths.get(key);
      if (kept !== undefined) {
        return kept;
      }
      context.font = css;
      const width = context.measureText(text).width;
      if (widths.size >= KEPT_TEXT_WIDTHS) {
        widths.clear();
      }
      widths.set(key, width);
      return width;
    },
    lineHeight: (font) => metrics(font).height,
    ascent: (font) => metrics(font).ascent,
  };
}
