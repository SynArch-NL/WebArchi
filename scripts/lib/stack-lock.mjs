// The check of this repository's stack lock, which scripts/stack-lock.sh takes and whose header
// says what it covers. Every path that the lock covers stops here unless the lock is held: the
// actions of scripts/stack.mjs that start, update, reset or remove a development stack, the sync of
// the HealthyData clone by itself (scripts/healthydata-sync.mjs), and everything that reaches the
// smoke stack's ports (the suites and measurements, through scripts/lib/require-stack-lock.mjs).
//
// Held means: STACK_LOCK_HELD names this repository's lock, and the process that holds it, whose
// ID the session or the CI step left in STACK_LOCK_PID, still runs. The variable alone does not
// say so: a background process keeps its environment after its session has ended and freed the
// lock (issue #321). A process ID that the system gave out again would pass; a session's holder is
// gone only once its command has ended, so what is left is a process that outlived it by long.

export const STACK_LOCK_NAME = 'webarchi.lock';

/** Whether a process with this ID runs, as this user may ask (signal 0 delivers nothing). */
function processRuns(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** The process ID in STACK_LOCK_PID, or null without a usable one. */
function holder(env) {
  const pid = Number(env.STACK_LOCK_PID);
  return /^[1-9]\d*$/.test(env.STACK_LOCK_PID ?? '') && Number.isSafeInteger(pid) ? pid : null;
}

/**
 * Why this process may not go on, or null.
 * @param {Record<string, string | undefined>} [env]
 * @param {{ runs?: (pid: number) => boolean }} [options] whether the lock's holder still runs
 */
export function stackLockProblem(env = process.env, { runs = processRuns } = {}) {
  if (env.STACK_LOCK_DIR === 'none') {
    return null;
  }
  if (env.STACK_LOCK_HELD === STACK_LOCK_NAME) {
    const pid = holder(env);
    if (pid !== null && runs(pid)) {
      return null;
    }
    return (
      'STACK_LOCK_HELD is set, but ' +
      (pid === null
        ? 'STACK_LOCK_PID names no process that holds the lock'
        : `the process that held the lock (${pid}) has ended`) +
      ': this process outlived its session, or the variable was set by hand. Run it as: ' +
      'pnpm stack:session <command>'
    );
  }
  if (!env.STACK_LOCK_DIR && env.RUNNER_ENVIRONMENT === 'github-hosted') {
    return null;
  }
  if (!env.STACK_LOCK_DIR) {
    return `STACK_LOCK_DIR is not set. Set it to the folder with ${STACK_LOCK_NAME}, or to none if nothing else uses this repository's ports or its clone of HealthyData.`;
  }
  return `This uses what other runs share (the smoke stack's ports, the clone of HealthyData, or a stack itself), so it needs the lock. Run it as: pnpm stack:session <command>`;
}

export function requireStackLock(env = process.env) {
  const problem = stackLockProblem(env);
  if (problem !== null) {
    console.error(`stack-lock: ${problem}`);
    process.exit(1);
  }
}
