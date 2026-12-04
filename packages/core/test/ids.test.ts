// Archi has no tests for UUIDFactory; these cover the format of UUIDFactory.createID.

import { describe, expect, it } from 'vitest';

import {
  ARCHI_ID_PREFIX,
  MAX_ARCHI_ID_LENGTH,
  archiIdProblem,
  createArchiId,
  shownArchiId,
  uuidFromRandomBytes,
} from '../src/index.ts';

describe('createArchiId', () => {
  it('creates "id-" followed by a UUID without dashes', () => {
    expect(ARCHI_ID_PREFIX).toBe('id-');
    expect(createArchiId()).toMatch(/^id-[0-9a-f]{32}$/);
  });

  it('creates a new ID on every call', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => createArchiId()));
    expect(ids.size).toBe(1000);
  });

  it('uses the given UUID source', () => {
    expect(createArchiId(() => '0f8fad5b-d9cb-469f-a165-70867728950e')).toBe(
      'id-0f8fad5bd9cb469fa16570867728950e',
    );
  });
});

describe('uuidFromRandomBytes', () => {
  it('builds a version 4 UUID, as browsers without randomUUID need', () => {
    const uuid = uuidFromRandomBytes(new Uint8Array(16).fill(0xff));
    expect(uuid).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff');
    expect(uuidFromRandomBytes(new Uint8Array(16))).toBe('00000000-0000-4000-8000-000000000000');
  });

  it('gives Archi-style IDs of the same form as randomUUID', () => {
    const bytes = Uint8Array.from({ length: 16 }, (_, index) => index * 17);
    expect(createArchiId(() => uuidFromRandomBytes(bytes))).toMatch(/^id-[0-9a-f]{32}$/);
  });

  it('rejects a wrong number of bytes', () => {
    expect(() => uuidFromRandomBytes(new Uint8Array(8))).toThrow('16 random bytes');
  });
});

describe('archiIdProblem (issue #326)', () => {
  it('finds none in the IDs that Archi makes, nor in an ID that only needs escaping', () => {
    for (const id of [
      createArchiId(),
      '1234abcd',
      'a/b',
      '%2E',
      '...',
      '.a',
      'é😀',
      '<&">',
      '#?=+',
      'a'.repeat(MAX_ARCHI_ID_LENGTH),
      // Characters, not code units, are counted, as the contracts of the app-api count them.
      '😀'.repeat(MAX_ARCHI_ID_LENGTH),
    ]) {
      expect(archiIdProblem(id), id).toBeUndefined();
    }
  });

  it.each([
    ['a b', 'WhiteSpace'],
    ['a\tb', 'WhiteSpace'],
    ['a\u00a0b', 'WhiteSpace'],
    ['.', 'DotSegment'],
    ['..', 'DotSegment'],
    ['a'.repeat(MAX_ARCHI_ID_LENGTH + 1), 'TooLong'],
    ['😀'.repeat(MAX_ARCHI_ID_LENGTH + 1), 'TooLong'],
    ['a'.repeat(100_000), 'TooLong'],
    ['a\ud800', 'UnpairedSurrogate'],
    ['\udc00a', 'UnpairedSurrogate'],
    ['\ud83d\ud83d\ude00', 'UnpairedSurrogate'],
  ])('refuses %j as %s', (id, problem) => {
    expect(archiIdProblem(id)).toBe(problem);
  });

  it('shows a long ID cut off, and never half a character', () => {
    expect(shownArchiId('abc')).toBe('abc');
    expect(shownArchiId('a'.repeat(60))).toBe('a'.repeat(60));
    expect(shownArchiId('a'.repeat(61))).toBe(`${'a'.repeat(60)}…`);
    expect(shownArchiId('😀'.repeat(300))).toBe(`${'😀'.repeat(60)}…`);
    expect(shownArchiId('😀'.repeat(60))).toBe('😀'.repeat(60));
  });
});
