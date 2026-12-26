// The size of the files in which the app-api reads and edits stored models (#315): the editor grew
// to 6,685 lines in one module, where every helper was in reach of every builder. Three files are
// still larger than a file may be, and each has a recorded size, which only goes down.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './healthydata.mjs';

const MODELS = 'apps/app-api/src/models';

/** The most lines of a file, comments and blank lines included. */
const MAX_LINES = 1000;

/**
 * The files that have more, each with the most lines that it may have: its size, rounded up to the
 * next hundred, so that a small fix does not have to change the number. A part that moves out
 * lowers the number in the same change, and nothing is added.
 * @type {Readonly<Record<string, number>>}
 */
const RECORDED = {
  // #315: its builders move to editor/parts/, one part per pull request.
  'operations.ts': 5100,
  // #315: the reader has the shape that the editor had.
  'reader.ts': 2700,
  // The contract of the operations: one schema per operation, with its description.
  'operations-contract.ts': 2200,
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
  it(`have at most ${MAX_LINES} lines, or the size that is recorded for them`, () => {
    expect(SIZES.size).toBeGreaterThan(40);
    expect(
      [...SIZES]
        .filter(([file, lines]) => lines > (RECORDED[file] ?? MAX_LINES))
        .map(([file, lines]) => `${file}: ${String(lines)} lines`),
    ).toEqual([]);
  });

  it('have no more recorded than the next hundred, and nothing when they fit the limit', () => {
    expect(
      Object.fromEntries(
        Object.keys(RECORDED).map((file) => {
          const lines = SIZES.get(file) ?? 0;
          return [file, lines > MAX_LINES ? Math.ceil(lines / 100) * 100 : undefined];
        }),
      ),
    ).toEqual(RECORDED);
  });
});
