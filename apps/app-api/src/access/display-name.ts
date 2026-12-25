// A user's display name as the app-api stores it (#168): one line of text with at least one visible
// character. The name is written outside the web too, as in the salutation of the mail with a
// one-time code (codes.ts), where a line break would add lines of the name's own and a name of
// invisible characters would address nobody. The rule therefore holds where a name is stored (the
// access store, for every writer), and whatever writes a name stored before the rule reads it
// through the same function.

/** What a refusal of a display name says. */
export const DISPLAY_NAME_PROBLEM = 'The display name needs a visible character';

/**
 * The controls that embed, override, or isolate the direction of text. They have no place in a
 * name, and one left open reorders whatever follows the name on its line.
 */
const DIRECTION_CONTROLS = /[\u202A-\u202E\u2066-\u2069]/gu;

/**
 * A character that shows: a letter, a digit, a punctuation mark, or a symbol, but none that
 * Unicode has ignored by default (a zero-width space, a Hangul filler, a variation selector), and
 * not the blank braille pattern. Marks and format characters alone show nothing.
 */
const VISIBLE = /(?![\p{Default_Ignorable_Code_Point}\u2800])[\p{L}\p{N}\p{P}\p{S}]/u;

/**
 * White space at an end of a name, with the zero-width spaces (a zero-width space, a word joiner,
 * a byte order mark) that would otherwise shield a space beside them from the trim.
 */
const AT_AN_END = /[\s\u200B\u2060\uFEFF]/u;

function withoutEnds(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && AT_AN_END.test(text.charAt(start))) {
    start += 1;
  }
  while (end > start && AT_AN_END.test(text.charAt(end - 1))) {
    end -= 1;
  }
  return text.slice(start, end);
}

/**
 * The name on one line: the direction controls are left out, every run of white space and control
 * characters is one space, and the white space at the ends is trimmed, zero-width spaces included.
 * `undefined` when no visible character is left, as of an empty name or one of zero-width
 * characters alone. Any other format character stays where it is, as a joiner inside a name or the
 * tags that end a flag: it may be part of what shows.
 */
export function oneLineName(raw: string): string | undefined {
  const name = withoutEnds(raw.replace(DIRECTION_CONTROLS, '').replace(/[\s\p{Cc}]+/gu, ' '));
  return VISIBLE.test(name) ? name : undefined;
}
