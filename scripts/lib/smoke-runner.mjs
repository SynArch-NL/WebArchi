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
    try {
      const detail = await run();
      if (isSkip(detail)) {
        results.push({ name, status: 'skipped', durationMs: duration(), detail: detail.skipped });
        log(`SKIP ${name} - ${detail.skipped}`);
        return;
      }
      results.push({ name, status: 'passed', durationMs: duration(), detail });
      log(`PASS ${name}${detail ? ` - ${String(detail)}` : ''}`);
    } catch (error) {
      const message = textOf(error);
      results.push({ name, status: 'failed', durationMs: duration(), error: message });
      logError(`FAIL ${name} - ${message}`);
    }
  }
  return { results, step };
}

/**
 * The verdict of a run: `ok` when no step failed and at least `minimum` steps passed.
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
  if (passed < minimum) {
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
