// The check on every path that starts the smoke stack or the preview, or reaches the smoke stack's
// ports: it stops unless the lock of scripts/stack-lock.sh is held (docs/testing.md, "CI").

export const STACK_LOCK_NAME = 'webarchi.lock';

/** Why this process may not go on, or null. */
export function stackLockProblem(env = process.env) {
  if (env.STACK_LOCK_HELD === STACK_LOCK_NAME || env.STACK_LOCK_DIR === 'none') {
    return null;
  }
  if (!env.STACK_LOCK_DIR && env.RUNNER_ENVIRONMENT === 'github-hosted') {
    return null;
  }
  if (!env.STACK_LOCK_DIR) {
    return `STACK_LOCK_DIR is not set. Set it to the folder with ${STACK_LOCK_NAME}, or to none if nothing else uses this repository's ports.`;
  }
  return `This uses ports other runs share, so it needs the lock. Run it as: pnpm stack:session <command>`;
}

export function requireStackLock(env = process.env) {
  const problem = stackLockProblem(env);
  if (problem !== null) {
    console.error(`stack-lock: ${problem}`);
    process.exit(1);
  }
}
