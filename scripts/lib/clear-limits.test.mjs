import { describe, expect, it } from 'vitest';

import { clearSignInLimits } from './clear-limits.mjs';

const READY = { ok: true, status: 'loaded', detail: undefined, waitedMs: 4100 };

/**
 * Runs it with stand-ins for its steps; the steps in the order in which they ran, with the lines.
 * @param {Partial<Parameters<typeof clearSignInLimits>[0]>} [steps]
 */
async function run(steps = {}) {
  /** @type {string[]} */
  const done = [];
  const outcome = await clearSignInLimits({
    stackName: 'production',
    container: () => 'abc',
    restart: (container) => {
      done.push(`restart ${container}`);
      return { status: 0 };
    },
    ready: () => {
      done.push('ready');
      return Promise.resolve(READY);
    },
    log: (line) => {
      done.push(line);
    },
    ...steps,
  }).then(
    () => 'cleared',
    (/** @type {Error} */ error) => error.message,
  );
  return { done, outcome };
}

describe('clearing the limits on signing in (#296)', () => {
  it('restarts the app-api that runs, and waits until it serves again', async () => {
    const { done, outcome } = await run();
    expect(outcome).toBe('cleared');
    expect(done.filter((step) => !step.startsWith('production: '))).toEqual([
      'restart abc',
      'ready',
    ]);
    expect(done.at(-1)).toContain('the limits on signing in are cleared');
    expect(done.at(-1)).toContain('(4 s)');
  });

  it('changes nothing when the app-api does not run', async () => {
    const { done, outcome } = await run({ container: () => null });
    expect(done).toEqual([]);
    expect(outcome).toContain('the app-api does not run');
  });

  it('fails when Docker does not restart it, without waiting for it', async () => {
    const { done, outcome } = await run({ restart: () => ({ status: 1 }) });
    expect(outcome).toContain('docker restart failed (exit code 1)');
    expect(done).not.toContain('ready');
    const missing = await run({ restart: () => ({ status: null, error: new Error('ENOENT') }) });
    expect(missing.outcome).toContain('docker restart failed (ENOENT)');
  });

  it('fails when the app-api does not serve again, and says that the limits are cleared', async () => {
    const { outcome } = await run({
      ready: () =>
        Promise.resolve({ ok: false, status: 'unreachable', detail: 'refused', waitedMs: 120_000 }),
    });
    expect(outcome).toContain('which cleared the limits');
    expect(outcome).toContain('unreachable (refused)');
  });
});
