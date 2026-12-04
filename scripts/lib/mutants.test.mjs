// The list of one-line changes that the tests must notice (issue #325) is held to the code here,
// in `pnpm check`: the text of every mutant is in its file as often as the mutant says, and its
// tests exist. The run that makes the changes (`pnpm mutants`) is slow and no part of the check,
// so without this a list that no longer fits the code would only be noticed at its next run.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  MUTANTS,
  judged,
  listProblems,
  mutated,
  occurrences,
  report,
  selected,
} from './mutants.mjs';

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

describe('the verdict of a run of the tests under a mutant', () => {
  /** A run that ended by itself with tests run: the stand-in that each case changes. */
  const ended = { interrupted: false, timedOut: false, signal: null, status: 1, tests: 12 };

  it('is killed when tests ran and at least one failed', () => {
    expect(judged({ ...ended, failed: ['a rule holds'] })).toEqual({
      verdict: 'killed',
      detail: '',
    });
  });

  it('is survived when tests ran and all passed', () => {
    expect(judged({ ...ended, status: 0, failed: [] })).toEqual({
      verdict: 'survived',
      detail: '',
    });
  });

  it('is interrupted, never killed, when the run was interrupted while the tests ran', () => {
    // As an interrupt from the terminal leaves it: the tests ended by the signal, without a report.
    expect(
      judged({ ...ended, interrupted: true, signal: 'SIGINT', status: null, tests: undefined }),
    ).toEqual({ verdict: 'interrupted', detail: 'the run was interrupted' });
    // Also when the tests that had run by then include a failed one.
    expect(judged({ ...ended, interrupted: true, failed: ['a rule holds'] }).verdict).toBe(
      'interrupted',
    );
  });

  it('is an error when no test ran', () => {
    expect(judged({ ...ended, tests: 0, failed: [] })).toEqual({
      verdict: 'error',
      detail: 'no test ran',
    });
    expect(judged({ ...ended, status: 0, tests: 0, failed: [] }).verdict).toBe('error');
    // No report at all: the command ended before it wrote one.
    expect(judged({ ...ended, tests: undefined })).toEqual({
      verdict: 'error',
      detail: 'the tests left no report (exit code 1)',
    });
  });

  it('is an error when the test command could not start', () => {
    expect(judged({ startError: 'spawn node ENOENT' })).toEqual({
      verdict: 'error',
      detail: 'the tests did not start: spawn node ENOENT',
    });
    expect(judged({ startError: 'no test at missing.test.ts' }).verdict).toBe('error');
  });

  it('is an error when the tests were ended from outside or took too long', () => {
    expect(judged({ ...ended, signal: 'SIGKILL', status: null, tests: undefined })).toEqual({
      verdict: 'error',
      detail: 'the tests were ended by SIGKILL',
    });
    expect(
      judged({ ...ended, timedOut: true, signal: 'SIGKILL', status: null, failed: ['slow'] }),
    ).toEqual({ verdict: 'error', detail: 'the tests took too long and were ended' });
  });

  it('is an error when the tests ended badly though none failed', () => {
    // A test file that no longer loads beside files whose tests pass, or an error outside a test.
    expect(judged({ ...ended, failed: [] })).toEqual({
      verdict: 'error',
      detail: 'the tests ended with exit code 1 though no test failed',
    });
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

  it('names an interrupted mutant apart, and counts it as neither killed nor survived', () => {
    expect(
      report([
        { mutant: list[0], verdict: 'killed', seconds: 2 },
        { mutant: list[1], verdict: 'interrupted', seconds: 1 },
      ]),
    ).toEqual([
      'killed   a (a.ts, 2 s): Rule a',
      'interrupted b (b.ts, 1 s): Rule b',
      '2 mutants: 1 killed, 0 survived, 0 not run, 1 interrupted',
    ]);
  });
});
