// A display name as it is stored (#168): one line with a visible character. The invisible
// characters are written as escapes, so that the source shows what each case holds.

import { describe, expect, it } from 'vitest';

import { oneLineName } from '../src/access/display-name.ts';

describe('a display name on one line', () => {
  it('keeps a plain name, trimmed', () => {
    expect(oneLineName('Mila Jansen')).toBe('Mila Jansen');
    expect(oneLineName('  Mila  ')).toBe('Mila');
    // A zero-width space at an end does not keep the space beside it.
    expect(oneLineName('\u200B  Mila \u2060')).toBe('Mila');
    expect(oneLineName('\uFEFFMila\u200B')).toBe('Mila');
    // Inside a name it stays: some scripts break their words with it.
    expect(oneLineName('Mi\u200Bla')).toBe('Mi\u200Bla');
    expect(oneLineName('Zo\u00EB van der Meer-O\u2019Brien')).toBe(
      'Zo\u00EB van der Meer-O\u2019Brien',
    );
    expect(oneLineName('7')).toBe('7');
  });

  it('makes every run of white space and control characters one space', () => {
    expect(oneLineName('Mila\r\n\r\nJansen')).toBe('Mila Jansen');
    expect(oneLineName('Mila\tJansen\u2028en\u2029meer')).toBe('Mila Jansen en meer');
    expect(oneLineName('Mila\u0000\u0007\u001B\u007F\u0085Jansen')).toBe('Mila Jansen');
    expect(oneLineName('Mila \u00A0 Jansen')).toBe('Mila Jansen');
  });

  it('answers nothing for a name without a visible character', () => {
    for (const empty of [
      '',
      ' ',
      '\n\t',
      // A zero-width space; a word joiner and a byte order mark; with an override and a soft hyphen.
      '\u200B',
      '\u2060\uFEFF',
      ' \u200B\u202E\u00AD ',
      // A Hangul filler, the blank braille pattern, a combining grapheme joiner, a variation
      // selector, and half of a surrogate pair: none of them shows.
      '\u3164',
      '\u2800',
      '\u034F',
      '\uFE0F',
      '\uD800',
    ]) {
      expect(oneLineName(empty), JSON.stringify(empty)).toBeUndefined();
    }
  });

  it('trims a long name in one pass', () => {
    // It takes some milliseconds. The limit is far above that, for a busy machine.
    const name = `a${'\u200B'.repeat(60_000)}b`;
    const started = performance.now();
    expect(oneLineName(name)).toBe(name);
    expect(performance.now() - started).toBeLessThan(2_500);
  });

  it('leaves the controls of the direction of text out', () => {
    // A right-to-left override would turn round what follows the name on its line.
    expect(oneLineName('Mila\u202Egnp.exe')).toBe('Milagnp.exe');
    expect(oneLineName('\u2066Mila\u2069 \u202AJansen\u202C')).toBe('Mila Jansen');
  });

  it('keeps any other format character, which may be part of what shows', () => {
    // A joiner inside a name, a non-joiner in Persian, and the tags that end a flag.
    expect(oneLineName('Mi\u200Dla')).toBe('Mi\u200Dla');
    expect(oneLineName('\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645')).toBe(
      '\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645',
    );
    const flag = '\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}';
    expect(oneLineName(`Mila ${flag}`)).toBe(`Mila ${flag}`);
    expect(oneLineName('\u2764\uFE0F')).toBe('\u2764\uFE0F');
  });
});
