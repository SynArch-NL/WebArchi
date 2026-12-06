import { describe, expect, it } from 'vitest';

import { compareVersionNumbers, versionNumberAsInt } from '../src/version.ts';
import { parseEmfBoolean, parseJavaInt } from '../src/java-values.ts';

describe('compareVersionNumbers (Archi StringUtilsTests)', () => {
  it.each([
    ['1', '2', -1],
    ['1', '1', 0],
    ['2', '1', 1],
    ['1.1', '1.2', -1],
    ['1.1', '1.1', 0],
    ['1.2', '1.1', 1],
    ['1.1.1', '1.1.2', -1],
    ['1.1.1', '1.1.1', 0],
    ['1.1.2', '1.1.1', 1],
    ['2.6.1', '10.0.0', -1],
    ['10.0.0', '10.0.0', 0],
    ['10.0.0', '2.6.1', 1],
    ['1.1.1', '10.10.10', -1],
    ['10.10.10', '10.10.10', 0],
    ['10.10.10', '1.1.1', 1],
    ['10', '10.1', -1],
    ['10', '10.0.0', 0],
    ['10', '10.0', 0],
    ['11', '10.15.7', 1],
    ['11.0', '10.15.7', 1],
    ['11.0.0', '10.15.7', 1],
  ])('compares %s with %s as %i', (newer, older, expected) => {
    expect(compareVersionNumbers(newer, older)).toBe(expected);
  });
});

describe('versionNumberAsInt (Archi StringUtilsTests)', () => {
  it('converts the cases of Archi', () => {
    expect(versionNumberAsInt(undefined)).toBe(0);
    expect(versionNumberAsInt('')).toBe(0);
    expect(versionNumberAsInt('1')).toBe(1 << 16);
    expect(versionNumberAsInt('1.0')).toBe(1 << 16);
    expect(versionNumberAsInt('1.1')).toBe((1 << 16) + (1 << 8));
    expect(versionNumberAsInt('8.2.16')).toBe((8 << 16) + (2 << 8) + 16);
  });

  it('follows Java for other input', () => {
    // String.split drops trailing empty parts.
    expect(versionNumberAsInt('5.0.')).toBe(5 << 16);
    expect(versionNumberAsInt('.')).toBe(0);
    expect(versionNumberAsInt('.5')).toBe(0);
    expect(versionNumberAsInt('5..0')).toBe(0);
    expect(versionNumberAsInt('1.2.3.4')).toBe(0);
    expect(versionNumberAsInt('5.0.0-beta')).toBe(0);
    expect(versionNumberAsInt(' 5')).toBe(0);
    expect(versionNumberAsInt('+5')).toBe(5 << 16);
    // Integer.parseInt rejects values outside the int range; shifts and sums wrap as Java ints.
    expect(versionNumberAsInt('2147483648')).toBe(0);
    expect(versionNumberAsInt('32768')).toBe(-2147483648);
  });
});

describe('Java and EMF values', () => {
  it('reads integers as Integer.parseInt', () => {
    expect(parseJavaInt('42')).toBe(42);
    expect(parseJavaInt('-7')).toBe(-7);
    expect(parseJavaInt('+7')).toBe(7);
    expect(parseJavaInt('007')).toBe(7);
    // Java has no negative zero.
    expect(Object.is(parseJavaInt('-0'), 0)).toBe(true);
    expect(parseJavaInt('2147483647')).toBe(2147483647);
    expect(parseJavaInt('-2147483648')).toBe(-2147483648);
    for (const text of ['', ' 1', '1 ', '1.0', '1e3', '0x10', '2147483648', '-', '٣']) {
      expect(parseJavaInt(text), text).toBeUndefined();
    }
  });

  it('reads booleans as EMF', () => {
    expect(parseEmfBoolean('true')).toBe(true);
    expect(parseEmfBoolean('False')).toBe(false);
    expect(parseEmfBoolean('TRUE')).toBe(true);
    for (const text of ['', 'yes', '1', ' true']) {
      expect(parseEmfBoolean(text), text).toBeUndefined();
    }
  });
});
