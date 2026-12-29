// The fonts that the comparison with Archi's images draws text in, whatever the machine has: those
// that Archi's images were drawn in. fonts.conf gives the browser the fonts of
// tests/gui/fixtures/fonts/ and no other, and the browser says of every text which font it used
// (compare-views.ts). Fontconfig is how a browser finds its fonts on Linux, so the comparison runs
// there only.

import { fileURLToPath } from 'node:url';

/** The font that stands in for each font that the reference models name, as fonts.conf gives it. */
const STAND_INS: Readonly<Record<string, string>> = {
  'Segoe UI': 'Selawik',
  Arial: 'Liberation Sans',
  'Times New Roman': 'Liberation Serif',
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

/**
 * What is wrong with the fonts that a text was drawn in, or nothing: the browser names the one that
 * stands in for the font of the text, and no other. A text that it names no font for was not
 * checked, so that is wrong too, unless the text is empty.
 */
export function wrongFont(
  { text, font }: { readonly text: string; readonly font: string },
  drawnIn: readonly string[],
): string | undefined {
  const standIn = STAND_INS[font];
  if (text === '' || (drawnIn.length > 0 && drawnIn.every((name) => name === standIn))) {
    return undefined;
  }
  const used = drawnIn.length === 0 ? 'no font that the browser names' : drawnIn.join(' and ');
  return `"${text}" is in ${font}, for which ${standIn ?? 'no font'} stands in, and is drawn in ${used}`;
}
