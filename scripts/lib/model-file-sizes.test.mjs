// The size of the files in which the app-api reads and edits stored models (#315): the editor grew
// to 6,685 lines in one module, where every helper was in reach of every builder. It is split a part
// at a time, and its recorded size goes down with each part. No other file becomes such a module
// unseen: one that passes the limit is split, or is listed here with why it is that large.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './healthydata.mjs';

const MODELS = 'apps/app-api/src/models';

/** The most lines of a file, comments and blank lines included. */
const MAX_LINES = 1000;

/**
 * The files that the open steps of an issue make smaller, each with the most lines that it may have:
 * its size, rounded up to the next hundred, so that a small fix does not have to change the number.
 * A part that moves out lowers the number in the same change, and nothing is added.
 * @type {Readonly<Record<string, number>>}
 */
const RECORDED = {
  // #315: its builders move to editor/parts/, one part per pull request.
  'operations.ts': 5100,
};

/**
 * The files over the limit without a recorded size, each with the reason: they grow with the product,
 * and no issue makes them smaller, so a number would only refuse a change that is meant.
 * @type {Readonly<Record<string, string>>}
 */
const GROWING = {
  'operations-contract.ts': 'a schema per operation, with its description',
  'reader.ts': 'the read models of a stored model; #315 splits the editor alone',
};

/** The files under the folder with their numbers of lines. */
const SIZES = new Map(
  readdirSync(join(REPO_ROOT, MODELS), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .map((file) => {
      const text = readFileSync(join(REPO_ROOT, MODELS, file), 'utf8');
      return [file.replaceAll('\\', '/'), text.split('\n').length - 1];
    }),
);

describe(`the files of ${MODELS}`, () => {
  it(`have at most ${MAX_LINES} lines, or the size that is recorded for them, but the listed ones`, () => {
    expect(SIZES.size).toBeGreaterThan(40);
    expect(
      [...SIZES]
        .filter(([file, lines]) => !(file in GROWING) && lines > (RECORDED[file] ?? MAX_LINES))
        .map(([file, lines]) => `${file}: ${String(lines)} lines`),
    ).toEqual([]);
  });

  it('have no more recorded than the next hundred, and no entry when they fit the limit', () => {
    expect(
      Object.fromEntries(
        Object.keys(RECORDED).map((file) => {
          const lines = SIZES.get(file) ?? 0;
          return [file, lines > MAX_LINES ? Math.ceil(lines / 100) * 100 : undefined];
        }),
      ),
    ).toEqual(RECORDED);
    expect(Object.keys(GROWING).filter((file) => (SIZES.get(file) ?? 0) <= MAX_LINES)).toEqual([]);
  });
});
