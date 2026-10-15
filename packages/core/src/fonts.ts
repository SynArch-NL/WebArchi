// Fonts as Archi stores them: the string of SWT's `FontData`, `1|Arial|11.0|1|` or Windows' long
// form `1|Segoe UI|9.0|0|WINDOWS|1|-12|0|…`, of which the first four fields are the version, the
// name, the height in points, and the style (1 bold, 2 italic). Based on Archi (MIT,
// THIRD_PARTY_NOTICES.md):
//   com.archimatetool.editor/…/ui/FontFactory.java               getDefaultViewOSFontData
//   com.archimatetool.editor/…/diagram/commands/FontCompoundCommand.java   the default font as nothing
//
// SWT's own `FontData(String)` and `toString` are platform code (EPL); only the fields that every
// platform reads are written here. Archi reads the short form on every platform: the kitchen sink
// model holds `1|Arial|11.0|1|`, which Archi 5.5 opened, drew, and saved unchanged.

export interface FontData {
  /** The font's name, such as `Segoe UI`. */
  readonly name: string;
  /** The height in points, which may have a fraction. */
  readonly height: number;
  readonly bold: boolean;
  readonly italic: boolean;
}

/** Archi's default view font on Windows, which a figure without a font of its own shows. */
export const DEFAULT_VIEW_FONT: FontData = {
  name: 'Segoe UI',
  height: 9,
  bold: false,
  italic: false,
};

/**
 * The font that SWT's string holds, or `undefined` for a string that is not one: a version other
 * than 1, no name, a height that is not a positive number, or a style that is not 0 to 3.
 */
export function parseFontData(value: string | undefined): FontData | undefined {
  const [version, name, height, style] = (value ?? '').split('|');
  if (version !== '1' || name === undefined || name.trim() === '') {
    return undefined;
  }
  const points = Number(height);
  const bits = Number(style);
  if (
    height === undefined ||
    height.trim() === '' ||
    !Number.isFinite(points) ||
    points <= 0 ||
    style === undefined ||
    !/^\d+$/.test(style) ||
    bits > 3
  ) {
    return undefined;
  }
  return { name, height: points, bold: (bits & 1) !== 0, italic: (bits & 2) !== 0 };
}

/** A height as Java writes a float: `11.0`, `9.5`. */
function javaFloat(value: number): string {
  return Number.isInteger(value) ? `${String(value)}.0` : String(value);
}

/** The short SWT string of a font, which Archi reads on every platform: `1|Arial|11.0|1|`. */
export function fontDataString(font: FontData): string {
  if (font.name.includes('|') || font.name.trim() === '') {
    throw new RangeError(`A font name cannot be empty or hold "|": ${font.name}`);
  }
  if (!Number.isFinite(font.height) || font.height <= 0) {
    throw new RangeError(`A font height must be a positive number: ${String(font.height)}`);
  }
  const style = (font.bold ? 1 : 0) | (font.italic ? 2 : 0);
  return `1|${font.name}|${javaFloat(font.height)}|${String(style)}|`;
}

/**
 * Whether a font is the default view font, which Archi's font dialog stores as no font at all
 * (`FontCompoundCommand`).
 */
export function isDefaultViewFont(font: FontData): boolean {
  return (
    font.name === DEFAULT_VIEW_FONT.name &&
    font.height === DEFAULT_VIEW_FONT.height &&
    font.bold === DEFAULT_VIEW_FONT.bold &&
    font.italic === DEFAULT_VIEW_FONT.italic
  );
}
