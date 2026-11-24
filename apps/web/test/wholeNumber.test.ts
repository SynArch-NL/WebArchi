// The whole number of a number field in the touch shell (#174): a legend's rows per column and
// width offset take whole numbers only.

import { describe, expect, it } from 'vitest';

import { wholeNumberOf } from '../src/touch/ObjectFields.tsx';

describe('the whole number of a text', () => {
  it('takes whole numbers, with a sign and spaces around them', () => {
    expect(wholeNumberOf('12')).toBe(12);
    expect(wholeNumberOf(' -50 ')).toBe(-50);
    expect(wholeNumberOf('+7')).toBe(7);
  });

  it('refuses a fraction, an exponent, an empty text, and words', () => {
    for (const text of ['1.9', '1e2', '', '  ', 'twelve', '12px', '0x1A']) {
      expect(wholeNumberOf(text)).toBeUndefined();
    }
  });
});
