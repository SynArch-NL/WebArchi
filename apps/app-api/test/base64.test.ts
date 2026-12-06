// The base64 text of the operations: image bytes and files, of any size that a route takes.

import { describe, expect, it } from 'vitest';

import { base64Bytes, base64Text } from '../src/models/base64.ts';

describe('base64Bytes', () => {
  it('reads base64 with and without padding', () => {
    expect(base64Bytes('')).toEqual(new Uint8Array());
    expect(base64Bytes('AAEC')).toEqual(Uint8Array.of(0, 1, 2));
    expect(base64Bytes('AAE=')).toEqual(Uint8Array.of(0, 1));
    expect(base64Bytes('AA==')).toEqual(Uint8Array.of(0));
    expect(base64Bytes('+/+/')).toEqual(Uint8Array.of(0xfb, 0xff, 0xbf));
  });

  it.each([
    ['a length that is no multiple of four', 'AAE'],
    ['padding in the middle', 'AA==AAAA'],
    ['three padding characters', 'A==='],
    ['only padding', '===='],
    ['a character outside the alphabet', 'AA-B'],
    ['URL-safe base64', 'AA_B'],
    ['white space', 'AAEC AAEC'],
    ['a line break', 'AAEC\nAAEC'],
  ])('refuses %s', (_, text) => {
    expect(base64Bytes(text)).toBeUndefined();
  });

  // A pattern with a group repeated per four characters overflowed its stack above about 3 MiB.
  it('reads the base64 of 24 MiB', () => {
    const bytes = new Uint8Array(24 * 1024 * 1024 + 1).fill(0xa5);
    const read = base64Bytes(base64Text(bytes));
    expect(read?.length).toBe(bytes.length);
    expect(Buffer.compare(Buffer.from(read ?? []), Buffer.from(bytes))).toBe(0);
  });
});
