// The whole number of a number field, one rule for both shells (#174, #305): an opacity, and a
// legend's rows per column and width offset, take whole numbers only, kept within their bounds.

import { describe, expect, it } from 'vitest';

import { wholeNumberOf, wholeNumberWithin } from '../src/model/wholeNumber.ts';

const NO_WHOLE_NUMBERS = ['1.9', '1e2', '', '  ', 'twelve', '12px', '0x1A'];

describe('the whole number of a text', () => {
  it('takes whole numbers, with a sign and spaces around them', () => {
    expect(wholeNumberOf('12')).toBe(12);
    expect(wholeNumberOf(' -50 ')).toBe(-50);
    expect(wholeNumberOf('+7')).toBe(7);
  });

  it('refuses a fraction, an exponent, an empty text, and words', () => {
    for (const text of NO_WHOLE_NUMBERS) {
      expect(wholeNumberOf(text)).toBeUndefined();
    }
  });

  it('takes the nearest bound for a number out of range, and nothing for another text', () => {
    expect(wholeNumberWithin('120', 0, 255)).toBe(120);
    expect(wholeNumberWithin('-20', 0, 255)).toBe(0);
    expect(wholeNumberWithin('300', 0, 255)).toBe(255);
    for (const text of NO_WHOLE_NUMBERS) {
      expect(wholeNumberWithin(text, 0, 255)).toBeUndefined();
    }
  });
});
