// A display name as it is stored (#168): one line with a visible character.

import { describe, expect, it } from 'vitest';

import { oneLineName } from '../src/access/display-name.ts';

describe('a display name on one line', () => {
  it('keeps a plain name, trimmed', () => {
    expect(oneLineName('Jip Jansen')).toBe('Jip Jansen');
    expect(oneLineName('  Jip  ')).toBe('Jip');
    expect(oneLineName('Zoë van der Meer-O’Brien')).toBe('Zoë van der Meer-O’Brien');
  });

  it('makes every run of white space and control characters one space', () => {
    expect(oneLineName('Jip\r\n\r\nJansen')).toBe('Jip Jansen');
    expect(oneLineName('Jip\tJansen en meer')).toBe('Jip Jansen en meer');
    expect(oneLineName('Jip\u0000\u0007\u001B\u007F\u0085Jansen')).toBe('Jip Jansen');
    expect(oneLineName('Jip   Jansen')).toBe('Jip Jansen');
  });

  it('answers nothing for a name without a visible character', () => {
    for (const empty of ['', ' ', '\n\t', '​', '⁠﻿', ' ​‮­ ']) {
      expect(oneLineName(empty), JSON.stringify(empty)).toBeUndefined();
    }
  });

  it('keeps a format character inside a name', () => {
    expect(oneLineName('Ji‍p')).toBe('Ji‍p');
    expect(oneLineName('می‌خواهم')).toBe('می‌خواهم');
  });
});
