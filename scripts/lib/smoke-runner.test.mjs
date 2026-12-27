// The runner of the smoke suite (scripts/lib/smoke-runner.mjs, #320).

import { readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './healthydata.mjs';
import {
  NotGiven,
  assert,
  createRunner,
  createShared,
  skip,
  verdict,
  withCleanUp,
  withinBudget,
} from './smoke-runner.mjs';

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

describe('what a step gives to a later one', () => {
  const described = { model: 'the model of the first step', count: 'the number of models' };
  /** @returns {import('./smoke-runner.mjs').Shared<{ model: { id: string }, count: number }>} */
  const newShared = () => createShared(described);

  it('is there by its name until it is withdrawn, also when it is 0', () => {
    const shared = newShared();
    shared.give('model', { id: 'a' });
    shared.give('count', 0);
    expect(shared.need('model').id).toBe('a');
    expect(shared.need('count')).toBe(0);
    expect(shared.withdraw('model')).toEqual({ id: 'a' });
    expect(() => shared.need('model')).toThrow(NotGiven);
    expect(shared.withdraw('model')).toBeUndefined();
    expect(shared.need('count')).toBe(0);
  });

  it('skips the step that needs it after a failed step, with what is missing as the reason', async () => {
    const { step, results, lines } = quietRunner();
    const shared = newShared();
    await step('first', () => {
      throw new Error('HTTP 500');
    });
    await step('second', () =>
      withCleanUp(
        async () => shared.need('model').id,
        async () => {},
      ),
    );
    await step('third', () => 'needs nothing');
    expect(results.map(({ status }) => status)).toEqual(['failed', 'skipped', 'passed']);
    expect(lines[1]).toBe(
      'SKIP second - the model of the first step is not there: no step before this one gave it',
    );
    expect(verdict(results, 1).ok).toBe(false);
  });

  it('fails the step that needs it when no step failed, so that no run is green without it', async () => {
    const { step, results } = quietRunner();
    const shared = newShared();
    await step('first', () => skip('not here'));
    await step('second', () => shared.need('model').id);
    expect(results.map(({ status }) => status)).toEqual(['skipped', 'failed']);
    expect(results[1]?.error).toMatch(/^the model of the first step is not there/);
  });
});

describe('the clean-up of a step', () => {
  /**
   * The result of a step whose work and clean-up do as given.
   * @param {() => Promise<unknown>} work
   * @param {() => Promise<unknown>} cleanUp
   */
  async function resultOf(work, cleanUp) {
    const { step, results } = quietRunner();
    await step('a step', () => withCleanUp(work, cleanUp));
    return results[0];
  }
  const fails = (/** @type {string} */ message) => async () => {
    assert(false, message);
  };

  it("runs after the work, whose answer is the step's", async () => {
    /** @type {string[]} */
    const order = [];
    const result = await resultOf(
      async () => {
        order.push('work');
        return 'three models';
      },
      async () => {
        order.push('clean-up');
        return 'not this';
      },
    );
    expect(result).toMatchObject({ status: 'passed', detail: 'three models' });
    expect(order).toEqual(['work', 'clean-up']);
  });

  it('leaves the error of the work in its place, and names its own after it', async () => {
    let cleaned = false;
    const cleansUp = async () => {
      cleaned = true;
    };
    expect(await resultOf(fails('the rename answered HTTP 500'), cleansUp)).toMatchObject({
      status: 'failed',
      error: 'the rename answered HTTP 500',
    });
    expect(cleaned).toBe(true);
    expect(
      await resultOf(fails('the rename answered HTTP 500'), fails('the delete answered HTTP 409')),
    ).toMatchObject({
      status: 'failed',
      error:
        'the rename answered HTTP 500; and the clean-up after it failed: the delete answered HTTP 409',
    });
  });

  it('fails the step by itself when the work passed', async () => {
    expect(
      await resultOf(async () => 'renamed', fails('the delete answered HTTP 409')),
    ).toMatchObject({ status: 'failed', error: 'the delete answered HTTP 409' });
  });
});

describe('the budget of a call', () => {
  /**
   * What `run` answers or throws against a server that sends the headers and never the rest.
   * @param {(url: string) => Promise<unknown>} run
   */
  async function withSlowServer(run) {
    const server = createServer((request, response) => {
      if (request.url === '/slow-body') {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.write('{');
      }
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
    const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
    try {
      return await run(`http://127.0.0.1:${port}`);
    } finally {
      server.closeAllConnections();
      server.close();
    }
  }

  it.each(['/no-answer', '/slow-body'])(
    'ends the call to %s, and says which one took too long',
    async (path) => {
      await withSlowServer(async (url) => {
        await expect(
          withinBudget(`GET ${path}`, 100, async (signal) =>
            (await fetch(`${url}${path}`, { signal })).text(),
          ),
        ).rejects.toThrow(new Error(`GET ${path} took more than its budget of 100 ms`));
      });
    },
  );

  it('answers what the call answers, and keeps its other errors', async () => {
    expect(await withinBudget('a call', 1000, async () => 'an answer')).toBe('an answer');
    const failure = new Error('HTTP 500');
    await expect(withinBudget('a call', 1000, () => Promise.reject(failure))).rejects.toBe(failure);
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
    // With the number of steps as the floor, a step that failed is not told as one that is missing.
    expect(verdict(results(9, 0, 1), 10)).toMatchObject({ ok: false, problems: ['1 step failed'] });
    expect(verdict(results(8, 1, 1), 10).problems).toHaveLength(2);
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

  it('runs the steps of its modules, and none of its own', () => {
    expect(suite).not.toMatch(/\bstep\(/);
    // From the modules, not from the imports of the suite, so that a part cannot leave the run together
    // with its import.
    const folder = join(REPO_ROOT, 'tests/integration/smoke');
    const functions = readdirSync(folder)
      .flatMap((name) => [
        ...readFileSync(join(folder, name), 'utf8').matchAll(/^export (?:async )?function (\w+)/gm),
      ])
      .map(([, name = '']) => name)
      .filter((name) => /Steps?$/.test(name));
    expect(functions.length).toBeGreaterThan(30);
    // Each of them once, in a line of its own.
    const run = suite.split('\n').filter((line) => line.startsWith('await '));
    for (const name of functions) {
      expect(run.filter((line) => line === `await ${name}(context);`)).toHaveLength(1);
    }
  });

  it('ends by the verdict', () => {
    expect(suite).toContain('verdict(results, MINIMUM_PASSED_STEPS)');
    expect(suite).toMatch(/process\.exitCode = judged\.ok \? 0 : 1;\n$/);
  });

  it('has the number of its steps as the floor, so that no step leaves the run unnoticed', () => {
    const folder = join(REPO_ROOT, 'tests/integration');
    const sources = readdirSync(folder, { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.mjs'))
      .map((name) => readFileSync(join(folder, name), 'utf8'));
    const calls = sources.flatMap((text) => text.match(/\bstep\(/g) ?? []);
    const names = sources.flatMap((text) =>
      [...text.matchAll(/\bstep\(\s*('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`[^`]*`)/g)].map(
        ([, name = '']) => name,
      ),
    );
    // Every step has its name at the call, so that none is missed here.
    expect(names).toHaveLength(calls.length);
    // A step that is written once and runs for two models or files has which one in its name.
    const twice = names.filter((name) => /\$\{(?:label|file\.name)\}/.test(name));
    const floor = Number(/^const MINIMUM_PASSED_STEPS = (\d+);$/m.exec(suite)?.[1]);
    expect(floor).toBe(names.length + twice.length);
  });
});
