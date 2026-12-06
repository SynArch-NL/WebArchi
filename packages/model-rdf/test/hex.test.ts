// xsd:hexBinary for images (decision K): the canonical form and its reading, up to the largest
// image.

import { MAX_IMAGE_BYTES } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import { fromHex, toHex } from '../src/hex.ts';

const EVERY_BYTE = Uint8Array.from({ length: 256 }, (_, index) => index);

describe('toHex', () => {
  it('writes every byte as two upper case digits', () => {
    const hex = toHex(EVERY_BYTE);
    expect(hex).toBe(Buffer.from(EVERY_BYTE).toString('hex').toUpperCase());
    expect(hex.slice(0, 6)).toBe('000102');
    expect(hex.slice(-4)).toBe('FEFF');
    expect(toHex(new Uint8Array())).toBe('');
  });
});

describe('fromHex', () => {
  it('reads either case', () => {
    expect(fromHex(toHex(EVERY_BYTE))).toEqual(EVERY_BYTE);
    expect(fromHex(toHex(EVERY_BYTE).toLowerCase())).toEqual(EVERY_BYTE);
    expect(fromHex('aB0f')).toEqual(Uint8Array.of(0xab, 0x0f));
    expect(fromHex('')).toEqual(new Uint8Array());
  });

  it.each([
    ['an odd length', 'ABC'],
    ['a letter after F', '0G'],
    ['a prefix', '0x00'],
    ['white space', '00 11'],
    ['a sign', '-1'],
    ['a character outside ASCII', '0ÿ'],
    ['a full-width digit', '０１'],
  ])('refuses %s', (_, text) => {
    expect(fromHex(text)).toBeUndefined();
  });

  it('gives back the bytes of the largest image', () => {
    const bytes = Uint8Array.from({ length: MAX_IMAGE_BYTES }, (_, index) => (index * 131) & 0xff);
    const hex = toHex(bytes);
    expect(hex).toHaveLength(MAX_IMAGE_BYTES * 2);
    expect(Buffer.compare(Buffer.from(fromHex(hex) ?? []), Buffer.from(bytes))).toBe(0);
  });
});
