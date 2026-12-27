// The runner of the smoke suite (tests/integration/smoke-suite.mjs): its steps, its `assert`, and
// its verdict. A step passed, was skipped, or failed, and a skipped step is not a passed one. The
// suite fails when a step failed, and also when fewer steps passed than its floor: steps that sit
// behind a condition, or that someone removed, do not leave a green run of a suite that checked
// little (#320).

/**
 * @typedef {'passed' | 'skipped' | 'failed'} StepStatus
 * @typedef {{ name: string, status: StepStatus, durationMs: number, detail?: unknown, error?: string }} StepResult
 * @typedef {{ skipped: string }} Skip
 * @typedef {(name: string, run: () => unknown) => Promise<void>} Step
 */

/**
 * What a step returns when it has nothing to check: it is reported as skipped, with the reason, and
 * does not count as passed.
 * @param {string} reason
 * @returns {Skip}
 */
export function skip(reason) {
  return { skipped: reason };
}

/**
 * @param {unknown} value
 * @returns {value is Skip}
 */
function isSkip(value) {
  return typeof value === 'object' && value !== null && 'skipped' in value;
}

/**
 * Fails the step with `message` unless `condition` is true. Anything but true or false is refused,
 * so that a promise that was not awaited, an object, or an `undefined` from an optional chain never
 * counts as an answer.
 * @param {boolean} condition
 * @param {string} message
 * @returns {asserts condition}
 */
export function assert(condition, message) {
  if (typeof condition !== 'boolean') {
    /** @type {unknown} */
    const given = condition;
    const what =
      given instanceof Promise
        ? 'a promise that was not awaited'
        : given === null
          ? 'null'
          : `a value of the type ${typeof given}`;
    throw new TypeError(`assert takes true or false, and was given ${what} (for: ${message})`);
  }
  if (!condition) {
    throw new Error(message);
  }
}

/** @param {unknown} error */
const textOf = (error) => (error instanceof Error ? error.message : String(error));

/**
 * What a step throws that needs something which no step before it gave (`createShared`, and a role
 * that is not signed in). After a failed step it is skipped, as the run fails by that step already
 * and a second error would only hide the first; with no failed step before it, it fails (#322).
 */
export class NotGiven extends Error {}

/**
 * What the steps of a suite give to later ones, by name (#322).
 * @template {object} Values
 * @typedef {object} Shared
 * @property {<Name extends keyof Values>(name: Name, value: Values[Name]) => void} give
 * @property {<Name extends keyof Values>(name: Name) => Values[Name]} need the value, or `NotGiven`
 * @property {<Name extends keyof Values>(name: Name) => Values[Name] | undefined} withdraw takes
 *   away what no longer holds, such as a token whose session has ended, and answers what it was, or
 *   undefined when it is not there, as a clean-up after the steps asks for it
 */

/**
 * An empty store of what steps give to later ones. `described` says what each name holds, so that a
 * step without it says what it misses, and not that it cannot read a property of undefined.
 * @template {object} Values
 * @param {Readonly<Record<keyof NoInfer<Values>, string>>} described
 * @returns {Shared<Values>}
 */
export function createShared(described) {
  /** @type {Partial<Values>} */
  const values = {};
  return {
    give(name, value) {
      values[name] = value;
    },
    need(name) {
      if (!Object.hasOwn(values, name)) {
        throw new NotGiven(`${described[name]} is not there: no step before this one gave it`);
      }
      return /** @type {Values[typeof name]} */ (values[name]);
    },
    withdraw(name) {
      const value = values[name];
      delete values[name];
      return value;
    },
  };
}

/**
 * Runs `work`, and then `cleanUp`, whatever became of the work, as a `finally` does. But where an
 * error in a `finally` takes the place of the error before it, the step here fails with the work's
 * own error, and names the clean-up's after it (#322).
 * @template T
 * @param {() => Promise<T>} work
 * @param {() => Promise<unknown>} cleanUp
 * @returns {Promise<T>} what the work answers
 */
export async function withCleanUp(work, cleanUp) {
  /** @type {{ value: T } | { error: unknown }} */
  let outcome;
  try {
    outcome = { value: await work() };
  } catch (error) {
    outcome = { error };
  }
  try {
    await cleanUp();
  } catch (after) {
    if ('error' in outcome) {
      const failed = `${textOf(outcome.error)}; and the clean-up after it failed: ${textOf(after)}`;
      throw new Error(failed, { cause: after });
    }
    throw after;
  }
  if ('error' in outcome) {
    throw outcome.error;
  }
  return outcome.value;
}

/**
 * Runs `run` with a signal that aborts it after `budgetMs`, and says then which call took too long.
 * The abort is the check of the budget: an assertion on the duration behind it cannot fail (#322).
 * @template T
 * @param {string} what the call, for the error
 * @param {number} budgetMs
 * @param {(signal: AbortSignal) => Promise<T>} run
 * @returns {Promise<T>}
 */
export async function withinBudget(what, budgetMs, run) {
  const signal = AbortSignal.timeout(budgetMs);
  try {
    return await run(signal);
  } catch (error) {
    if (signal.aborted && error instanceof Error && error.name === 'TimeoutError') {
      throw new Error(`${what} took more than its budget of ${budgetMs} ms`, { cause: error });
    }
    throw error;
  }
}

/**
 * A runner with its own list of results.
 * @param {{ log?: (line: string) => void, logError?: (line: string) => void }} [output]
 * @returns {{ results: StepResult[], step: Step }}
 */
export function createRunner({ log = console.log, logError = console.error } = {}) {
  /** @type {StepResult[]} */
  const results = [];
  /** @type {Step} */
  async function step(name, run) {
    const started = performance.now();
    const duration = () => Math.round(performance.now() - started);
    const skipped = (/** @type {string} */ reason) => {
      results.push({ name, status: 'skipped', durationMs: duration(), detail: reason });
      log(`SKIP ${name} - ${reason}`);
    };
    try {
      const detail = await run();
      if (isSkip(detail)) {
        skipped(detail.skipped);
        return;
      }
      results.push({ name, status: 'passed', durationMs: duration(), detail });
      log(`PASS ${name}${detail ? ` - ${String(detail)}` : ''}`);
    } catch (error) {
      const message = textOf(error);
      if (error instanceof NotGiven && results.some(({ status }) => status === 'failed')) {
        skipped(message);
        return;
      }
      results.push({ name, status: 'failed', durationMs: duration(), error: message });
      logError(`FAIL ${name} - ${message}`);
    }
  }
  return { results, step };
}

/**
 * The verdict of a run: `ok` when no step failed and at least `minimum` steps passed. `minimum` is
 * the number of steps of a whole run, so a failed step is not also told as one that is missing.
 * @param {StepResult[]} results
 * @param {number} minimum the floor of passed steps
 * @returns {{ ok: boolean, passed: number, skipped: number, failed: number, line: string, problems: string[] }}
 */
export function verdict(results, minimum) {
  if (!Number.isInteger(minimum) || minimum < 1) {
    throw new Error(`The floor of passed steps must be a whole number from 1, not ${minimum}`);
  }
  /** @param {StepStatus} status */
  const count = (status) => results.filter((result) => result.status === status).length;
  const passed = count('passed');
  const skipped = count('skipped');
  const failed = count('failed');
  /** @type {string[]} */
  const problems = [];
  if (failed > 0) {
    problems.push(`${failed} ${failed === 1 ? 'step' : 'steps'} failed`);
  }
  // A step that failed is told above; what is missing beside it was not run to its end.
  if (passed + failed < minimum) {
    problems.push(
      `${passed} steps passed, and the suite needs at least ${minimum}: steps were skipped, ` +
        'not reached, or removed',
    );
  }
  return {
    ok: problems.length === 0,
    passed,
    skipped,
    failed,
    line:
      `${passed}/${results.length} smoke steps passed` +
      (skipped > 0 ? `, ${skipped} skipped` : '') +
      (failed > 0 ? `, ${failed} failed` : ''),
    problems,
  };
}
