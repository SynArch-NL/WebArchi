// The runner of the smoke suite (scripts/lib/smoke-runner.mjs, #320).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './healthydata.mjs';
import { assert, createRunner, skip, verdict } from './smoke-runner.mjs';

function quietRunner() {
  /** @type {string[]} */
  const lines = [];
  const runner = createRunner({
    log: (line) => lines.push(line),
    logError: (line) => lines.push(line),
  });
  return { ...runner, lines };
}

describe('assert', () => {
  it('passes for true and fails with its message for false', () => {
    expect(() => assert(true, 'never')).not.toThrow();
    expect(() => assert(false, 'the answer was wrong')).toThrow(new Error('the answer was wrong'));
  });

  it.each([
    ['a promise that was not awaited', Promise.resolve(false), /a promise that was not awaited/],
    ['an object', { ok: false }, /a value of the type object/],
    ['a text', 'yes', /a value of the type string/],
    ['a number', 1, /a value of the type number/],
    ['undefined, as an optional chain gives', undefined, /a value of the type undefined/],
    ['null', null, /was given null/],
  ])('refuses %s, which is truthy or falsy but no answer', (_what, value, expected) => {
    // @ts-expect-error The type checker refuses it too, where the caller is checked.
    const call = () => assert(value, 'the model is there');
    expect(call).toThrow(TypeError);
    expect(call).toThrow(expected);
    expect(call).toThrow(/for: the model is there/);
  });
});

describe('a step', () => {
  it('fails with the text of what was thrown when that is no Error, and the runner goes on', async () => {
    const { step, results, lines } = quietRunner();
    await step('a text', () => {
      throw 'HTTP 502';
    });
    // A rejection without a reason.
    await step('nothing', () => Promise.reject());
    await step('null', () => {
      throw null;
    });
    await step('after them', () => 'still running');
    expect(results.map(({ name, status, error }) => [name, status, error])).toEqual([
      ['a text', 'failed', 'HTTP 502'],
      ['nothing', 'failed', 'undefined'],
      ['null', 'failed', 'null'],
      ['after them', 'passed', undefined],
    ]);
    expect(lines).toEqual([
      'FAIL a text - HTTP 502',
      'FAIL nothing - undefined',
      'FAIL null - null',
      'PASS after them - still running',
    ]);
    expect(verdict(results, 1)).toMatchObject({ ok: false, passed: 1, failed: 3 });
  });

  it('passes with what it returns, is skipped with its reason, or fails with its error', async () => {
    const { step, results, lines } = quietRunner();
    await step('first', () => 'three models');
    await step('second', async () => {
      await Promise.resolve();
    });
    await step('third', () => skip('no reader'));
    await step('fourth', () => {
      throw new Error('HTTP 500');
    });
    await step('fifth', () => Promise.reject(new Error('later')));
    expect(results.map(({ name, status }) => [name, status])).toEqual([
      ['first', 'passed'],
      ['second', 'passed'],
      ['third', 'skipped'],
      ['fourth', 'failed'],
      ['fifth', 'failed'],
    ]);
    expect(results[2]?.detail).toBe('no reader');
    expect(results[3]?.error).toBe('HTTP 500');
    expect(lines).toEqual([
      'PASS first - three models',
      'PASS second',
      'SKIP third - no reader',
      'FAIL fourth - HTTP 500',
      'FAIL fifth - later',
    ]);
  });

  it('fails when its assert is given a promise instead of an answer', async () => {
    const { step, results } = quietRunner();
    const check = () => Promise.resolve(false);
    await step('unawaited', () => {
      // @ts-expect-error The mistake that the runner refuses.
      assert(check(), 'the check holds');
    });
    expect(results[0]?.status).toBe('failed');
    expect(results[0]?.error).toMatch(/a promise that was not awaited/);
  });
});

describe('the verdict', () => {
  /**
   * @param {number} passed
   * @param {number} skipped
   * @param {number} failed
   */
  const results = (passed, skipped, failed) =>
    /** @type {import('./smoke-runner.mjs').StepResult[]} */ ([
      ...Array.from({ length: passed }, () => ({ name: 'p', status: 'passed', durationMs: 1 })),
      ...Array.from({ length: skipped }, () => ({ name: 's', status: 'skipped', durationMs: 1 })),
      ...Array.from({ length: failed }, () => ({ name: 'f', status: 'failed', durationMs: 1 })),
    ]);

  it('is green when no step failed and the floor is reached', () => {
    expect(verdict(results(10, 0, 0), 10)).toEqual({
      ok: true,
      passed: 10,
      skipped: 0,
      failed: 0,
      line: '10/10 smoke steps passed',
      problems: [],
    });
  });

  it('does not count a skipped step as passed', () => {
    const judged = verdict(results(9, 1, 0), 10);
    expect(judged.ok).toBe(false);
    expect(judged.line).toBe('9/10 smoke steps passed, 1 skipped');
    expect(judged.problems).toEqual([
      '9 steps passed, and the suite needs at least 10: steps were skipped, not reached, or removed',
    ]);
    expect(verdict(results(10, 3, 0), 10).ok).toBe(true);
  });

  it('is red below the floor, also without any failure, and for a run without steps', () => {
    expect(verdict(results(4, 0, 0), 5).ok).toBe(false);
    expect(verdict([], 1).ok).toBe(false);
  });

  it('is red for a failed step, whatever passed', () => {
    const judged = verdict(results(20, 0, 1), 10);
    expect(judged.ok).toBe(false);
    expect(judged.line).toBe('20/21 smoke steps passed, 1 failed');
    expect(judged.problems).toEqual(['1 step failed']);
    expect(verdict(results(2, 1, 2), 10).problems).toHaveLength(2);
  });

  it('refuses a floor that is none', () => {
    for (const minimum of [0, -1, 1.5, Number.NaN]) {
      expect(() => verdict(results(1, 0, 0), minimum)).toThrow(/floor/);
    }
  });
});

describe('the smoke suite', () => {
  const suite = readFileSync(join(REPO_ROOT, 'tests/integration/smoke-suite.mjs'), 'utf8');

  it('runs with this runner, and has no assert or step of its own', () => {
    expect(suite).toContain("from '../../scripts/lib/smoke-runner.mjs'");
    expect(suite).not.toMatch(/function (assert|step|skip)\(/);
  });

  it('ends by the verdict, with a floor near the number of its steps', () => {
    const floor = Number(/^const MINIMUM_PASSED_STEPS = (\d+);$/m.exec(suite)?.[1]);
    expect(floor).toBeGreaterThanOrEqual(150);
    expect(suite).toContain('verdict(results, MINIMUM_PASSED_STEPS)');
    expect(suite).toMatch(/process\.exitCode = judged\.ok \? 0 : 1;\n$/);
  });
});
