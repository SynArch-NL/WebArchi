// The list of one-line changes that the tests must notice (issue #325) is held to the code here,
// in `pnpm check`: the text of every mutant is in its file as often as the mutant says, and its
// tests exist. The run that makes the changes (`pnpm mutants`) is slow and no part of the check,
// so without this a list that no longer fits the code would only be noticed at its next run.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { MUTANTS, listProblems, mutated, occurrences, report, selected } from './mutants.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

describe('the list of mutants', () => {
  it('has every field, and no ID twice', () => {
    expect(listProblems(MUTANTS)).toEqual([]);
  });

  it.each(MUTANTS.map((mutant) => [mutant.id, mutant]))(
    '%s fits its file, and its tests exist',
    (_id, mutant) => {
      const text = readFileSync(join(ROOT, mutant.file), 'utf8');
      const changed = mutated(text, mutant);
      expect(changed).not.toBe(text);
      // One place changed: the rest of the file is as it was.
      expect(changed.length - text.length).toBe(mutant.replace.length - mutant.find.length);
      for (const path of [...mutant.tests, ...mutant.packages]) {
        expect(existsSync(join(ROOT, path)), path).toBe(true);
      }
      // A mutant of a source file, never of a test.
      expect(mutant.file).toMatch(/^(apps|packages)\/[^/]+\/src\//);
    },
  );
});

describe('making the change of a mutant', () => {
  const mutant = { id: 'm', file: 'f.ts', find: 'a && b', replace: 'a || b' };

  it('replaces the one place that holds the text', () => {
    expect(mutated('if (a && b) {}', mutant)).toBe('if (a || b) {}');
  });

  it('replaces the occurrence that the mutant names, of as many as it says', () => {
    const twice = { ...mutant, find: 'x + 1', replace: 'x', of: 3 };
    const text = 'x + 1; x + 1; x + 1;';
    expect(mutated(text, { ...twice, occurrence: 1 })).toBe('x; x + 1; x + 1;');
    expect(mutated(text, { ...twice, occurrence: 2 })).toBe('x + 1; x; x + 1;');
    expect(mutated(text, { ...twice, occurrence: 3 })).toBe('x + 1; x + 1; x;');
    expect(() => mutated(text, { ...twice, occurrence: 4 })).toThrow('occurrence 4 of 3');
  });

  it('refuses a text that the file no longer holds, or holds more often than the mutant says', () => {
    expect(() => mutated('if (a || b) {}', mutant)).toThrow(
      'Mutant m: f.ts holds its text 0 times, not 1',
    );
    expect(() => mutated('a && b; a && b;', mutant)).toThrow(
      'Mutant m: f.ts holds its text 2 times, not 1',
    );
    expect(() => mutated('a && b;', { ...mutant, of: 2, occurrence: 1 })).toThrow(
      'holds its text 1 times, not 2',
    );
  });

  it('refuses a change that changes nothing', () => {
    expect(() => mutated('a && b', { ...mutant, replace: 'a && b' })).toThrow('changes nothing');
  });

  it('counts occurrences without overlap', () => {
    expect(occurrences('aaaa', 'aa')).toBe(2);
    expect(occurrences('abc', 'd')).toBe(0);
    expect(occurrences('abc', '')).toBe(0);
  });
});

describe('the form of a list', () => {
  const good = {
    id: 'm',
    rule: 'A rule',
    file: 'f.ts',
    find: 'a',
    replace: '',
    tests: ['t.test.ts'],
    packages: ['test'],
  };

  it('accepts a mutant with every field, also one that replaces its text with nothing', () => {
    expect(listProblems([good])).toEqual([]);
  });

  it('names a missing field, a missing test, and an ID used twice', () => {
    expect(listProblems([good, { ...good, rule: '', tests: [] }])).toEqual([
      'The id m is used twice',
      'Mutant m has no rule',
      'Mutant m names no tests',
    ]);
    expect(listProblems([{ ...good, id: undefined, packages: undefined }])).toEqual([
      'A mutant has no id',
      'Mutant (no id) names no packages',
    ]);
  });
});

describe('choosing mutants and reporting', () => {
  const list = [
    { id: 'a', file: 'a.ts', rule: 'Rule a' },
    { id: 'b', file: 'b.ts', rule: 'Rule b' },
  ];

  it('takes all without a name, the named ones in the order of the list, and refuses an unknown name', () => {
    expect(selected(list, [])).toEqual(list);
    expect(selected(list, ['b', 'a']).map(({ id }) => id)).toEqual(['a', 'b']);
    expect(() => selected(list, ['c', 'a'])).toThrow('No mutant c in scripts/lib/mutants.mjs');
  });

  it('reports the verdict of each mutant and counts them', () => {
    expect(
      report([
        { mutant: list[0], verdict: 'killed', seconds: 2 },
        { mutant: list[1], verdict: 'survived', seconds: 3 },
        { mutant: list[1], verdict: 'error', seconds: 0 },
      ]),
    ).toEqual([
      'killed   a (a.ts, 2 s): Rule a',
      'survived b (b.ts, 3 s): Rule b',
      'error    b (b.ts, 0 s): Rule b',
      '3 mutants: 1 killed, 1 survived, 1 not run',
    ]);
  });
});
