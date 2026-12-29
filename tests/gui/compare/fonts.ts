// The fonts that the comparison with Archi's images draws text in, whatever the machine has: those
// that Archi's images were drawn in. fonts.conf gives the browser the fonts of
// tests/gui/fixtures/fonts/ and no other, and the browser says of every text which face it used
// (compare-views.ts). A character that the face lacks is drawn as an empty box, or as nothing, and
// the browser does not say that, so the file of the face tells it. Fontconfig is how a browser finds
// its fonts on Linux, so the comparison runs there only.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { DrawnText } from './types.ts';

/** A face of a font: the name that the browser gives it, and its file in tests/gui/fixtures/fonts/. */
interface Face {
  readonly name: string;
  readonly file: string;
}

/**
 * What stands in for each font that the reference models name, as fonts.conf gives it, by its style. A
 * style that a model uses anew needs its line here, and its file when the repository lacks it
 * (docs/testing.md, "Pixel comparison with Archi").
 */
const STAND_INS: Readonly<Record<string, Readonly<Record<string, Face>>>> = {
  'Segoe UI': {
    regular: { name: 'Selawik-Regular', file: 'selawik/selawk.ttf' },
    bold: { name: 'Selawik-Bold', file: 'selawik/selawkb.ttf' },
    // Selawik has no italic face, so Archi's images have the regular one slanted, as the browser does.
    italic: { name: 'Selawik-Regular', file: 'selawik/selawk.ttf' },
  },
  Arial: {
    regular: { name: 'LiberationSans', file: 'liberation/LiberationSans-Regular.ttf' },
    bold: { name: 'LiberationSans-Bold', file: 'liberation/LiberationSans-Bold.ttf' },
    italic: { name: 'LiberationSans-Italic', file: 'liberation/LiberationSans-Italic.ttf' },
  },
  'Times New Roman': {
    'bold italic': {
      name: 'LiberationSerif-BoldItalic',
      file: 'liberation/LiberationSerif-BoldItalic.ttf',
    },
  },
};

/**
 * The characters of a reference view that its face lacks, by the key of the view: the check mark at the
 * end of a line in a note. The note beside it covers it in both images, but in Archi's the whole line
 * lies about 2 pixels lower, and the tolerance of the view has that difference.
 */
const KNOWN_TO_LACK: Readonly<Record<string, string>> = {
  'kitchen-sink/id-view-appearance': '✓',
};

/**
 * The environment of the browser: that of the machine, but for what changes how text is drawn, the
 * fonts and the language. In Turkish, 33 of the 38 views were drawn otherwise. These two variables go
 * before every other one that names a language.
 */
export const browserEnvironment = (
  machine: Readonly<Record<string, string | undefined>>,
): Record<string, string | undefined> => ({
  ...machine,
  FONTCONFIG_FILE: fileURLToPath(new URL('fonts.conf', import.meta.url)),
  LC_ALL: 'en_US.UTF-8',
  LANGUAGE: '',
});

/** Whether the file of a font has a glyph for each character, by the path of the file. */
const known = new Map<string, (character: string) => boolean>();

/**
 * Whether a font has a glyph for a character, from the table of its file that says so: 'cmap', in the
 * format 4 that each of these files has for Unicode's first 65,536 characters
 * (https://learn.microsoft.com/typography/opentype/spec/cmap).
 */
function glyphsOf(file: string): (character: string) => boolean {
  const font = readFileSync(new URL(`../fixtures/fonts/${file}`, import.meta.url));
  const tables = Array.from({ length: font.readUInt16BE(4) }, (_, i) => 12 + i * 16);
  const entry = tables.find((at) => font.toString('latin1', at, at + 4) === 'cmap') ?? 0;
  const cmap = font.readUInt32BE(entry + 8);
  const encodings = Array.from({ length: font.readUInt16BE(cmap + 2) }, (_, i) => cmap + 4 + i * 8);
  const windows = encodings.find((at) => font.readUInt32BE(at) === 0x00030001) ?? 0;
  const table = cmap + font.readUInt32BE(windows + 4);
  if (entry === 0 || windows === 0 || font.readUInt16BE(table) !== 4) {
    throw new Error(`The characters of ${file} are not in the format that is read here`);
  }
  // Four lists of a number per segment, with two bytes between the first and the second.
  const size = font.readUInt16BE(table + 6);
  const [ends, starts, deltas, offsets] = [14, 16 + size, 16 + size * 2, 16 + size * 3].map(
    (at) => table + at,
  ) as [number, number, number, number];
  return (character) => {
    const code = character.codePointAt(0) ?? 0;
    for (let i = 0; i < size; i += 2) {
      if (code <= font.readUInt16BE(ends + i)) {
        const start = font.readUInt16BE(starts + i);
        if (code < start) {
          return false;
        }
        const offset = font.readUInt16BE(offsets + i);
        const glyph =
          offset === 0 ? code : font.readUInt16BE(offsets + i + offset + (code - start) * 2);
        return glyph !== 0 && (glyph + font.readUInt16BE(deltas + i)) % 0x10000 !== 0;
      }
    }
    return false;
  };
}

/**
 * The characters of a text that a face lacks, each once. For a no-break space the browser takes the
 * space of a face that has none.
 */
function lacking(text: string, { file }: Face): string {
  const has = known.get(file) ?? glyphsOf(file);
  known.set(file, has);
  return [...new Set(text.replaceAll('\u00a0', ' '))]
    .filter((character) => !has(character))
    .join('');
}

/**
 * What is wrong with the faces that a text of a view was drawn in, or nothing: the browser names the
 * one that stands in for the font and the style of the text, and no other, and that has every
 * character of it. A text that it names no face for was not checked, so that is wrong too, unless the
 * text is empty.
 */
export function wrongFont(
  { text, font, style }: DrawnText,
  drawnIn: readonly string[],
  view?: string,
): string | undefined {
  if (text === '') {
    return undefined;
  }
  const face = STAND_INS[font]?.[style];
  if (face === undefined) {
    return `"${text}" is in ${font} ${style}, for which tests/gui/compare/fonts.ts names no face that stands in`;
  }
  if (drawnIn.length === 0 || drawnIn.some((name) => name !== face.name)) {
    const used = drawnIn.length === 0 ? 'no font that the browser names' : drawnIn.join(' and ');
    return `"${text}" is in ${font} ${style}, for which ${face.name} stands in, and is drawn in ${used}. The browser has to use the fonts of tests/gui/compare/fonts.conf, which it does on Linux only`;
  }
  const lacks = lacking(text, face);
  return lacks === '' || lacks === KNOWN_TO_LACK[view ?? '']
    ? undefined
    : `"${text}" has "${lacks}", which ${face.name} lacks, so it is not drawn`;
}
