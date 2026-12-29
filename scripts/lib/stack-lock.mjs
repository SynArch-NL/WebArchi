// The check on every path that starts or removes the smoke stack or the preview, syncs the clone of
// Trilibre, or reaches the smoke stack's ports: it stops unless the lock of scripts/stack-lock.sh is
// held, by a process that still runs (docs/testing.md, "CI").

import { statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const STACK_LOCK_NAME = 'webarchi.lock';

/** Names the file with which a start of the smoke stack tells its session that it began. */
export const SMOKE_NOTE_VARIABLE = 'STACK_SESSION_SMOKE_NOTE';

/**
 * Whether the process that STACK_LOCK_PID names holds the lock: it has the lock file open as its
 * descriptor 9 for as long as it lives (scripts/stack-lock.sh). A process that has ended has no
 * descriptors, and another one that got its ID since has another file there, or none.
 * @param {NodeJS.ProcessEnv} env
 * @param {string} directory
 */
function holderLives(env, directory) {
  try {
    const held = statSync(`/proc/${Number(env.STACK_LOCK_PID)}/fd/9`);
    const lock = statSync(join(directory, STACK_LOCK_NAME));
    return held.dev === lock.dev && held.ino === lock.ino;
  } catch {
    return false;
  }
}

/** Why this process may not go on, or null. */
export function stackLockProblem(env = process.env) {
  const directory = env.STACK_LOCK_DIR;
  if (directory === 'none' || (!directory && env.RUNNER_ENVIRONMENT === 'github-hosted')) {
    return null;
  }
  if (!directory) {
    return `STACK_LOCK_DIR is not set. Set it to the folder with ${STACK_LOCK_NAME}, or to none if nothing else uses this repository's ports.`;
  }
  if (holderLives(env, directory)) {
    return null;
  }
  const ended =
    env.STACK_LOCK_HELD === STACK_LOCK_NAME
      ? 'The session that this was started in no longer holds the lock, or was started by a version of scripts/stack-lock.sh that names no holder. '
      : '';
  return `${ended}This uses the ports or the clone of Trilibre that other runs share, so it needs the lock. Run it as: pnpm stack:session <command>`;
}

export function requireStackLock(env = process.env) {
  const problem = stackLockProblem(env);
  if (problem !== null) {
    console.error(`stack-lock: ${problem}`);
    process.exit(1);
  }
}

/**
 * The same for what also runs on the host of the production stack or the demo (`pnpm stack:prod:*`,
 * `pnpm stack:demo:*`, `pnpm healthydata:sync`): that host runs no development stack, so
 * STACK_LOCK_DIR is not set there, and no lock is needed.
 */
export function requireStackLockWhereSet(env = process.env) {
  if (env.STACK_LOCK_DIR) {
    requireStackLock(env);
  }
}

/**
 * Tells the session that this runs in that it starts the smoke stack, before anything of it starts:
 * the session removes the stack itself when it is interrupted (scripts/lib/stack-session.mjs). A CI
 * job, which removes the stack in a step of its own, and a run without a lock have no such session.
 */
export function noteSmokeStart(env = process.env) {
  const note = env[SMOKE_NOTE_VARIABLE];
  if (note) {
    writeFileSync(note, '');
  }
}
