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
    setting: (container, name) => {
      done.push(`${name} of ${container}`);
      return { status: 0, stdout: 'false\n' };
    },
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
  it('restarts the app-api that runs once its break-glass is off, and waits until it serves again', async () => {
    const { done, outcome } = await run();
    expect(outcome).toBe('cleared');
    expect(done.filter((step) => !step.startsWith('production: '))).toEqual([
      'WEBARCHI_BOOTSTRAP_ADMIN_RESET of abc',
      'restart abc',
      'ready',
    ]);
    expect(done.at(-1)).toContain('the limits on signing in are cleared');
    expect(done.at(-1)).toContain('(4 s)');
    // What the restart ends is said with it.
    expect(done.at(-1)).toContain('A one-time code mailed before no longer works');
    expect(done.at(-1)).toContain('link a sign-in through the provider');
    expect((await run({ setting: () => ({ status: 0, stdout: '\n' }) })).outcome).toBe('cleared');
  });

  it.each(['true', '1', 'yes', 'TRUE'])(
    'refuses while the break-glass is on (%s), before anything changes, and names the update that clears the limits',
    async (value) => {
      const { done, outcome } = await run({
        setting: () => ({ status: 0, stdout: `${value}\n` }),
      });
      expect(done).toEqual([]);
      expect(outcome).toContain('the break-glass (WEBARCHI_BOOTSTRAP_ADMIN_RESET) is still on');
      expect(outcome).toContain('Nothing has been changed. Run pnpm stack:prod:update without');
    },
  );

  it('changes nothing when the container does not say whether the break-glass is on', async () => {
    const { done, outcome } = await run({ setting: () => ({ status: 126, stdout: '' }) });
    expect(done).toEqual([]);
    expect(outcome).toContain('could not be read');
    expect(outcome).toContain('(exit code 126)');
    // The update starts another app-api for certain only when it turns the break-glass off.
    expect(outcome).toContain(
      'Nothing has been changed. Try again; if the break-glass is on, pnpm stack:prod:update ' +
        'without the variable starts the app-api without it, which clears the limits too.',
    );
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

  it('says that the limits are cleared when it cannot be checked whether the app-api serves again', async () => {
    const { outcome } = await run({ ready: () => Promise.resolve({ unchecked: 'no root' }) });
    expect(outcome).toContain('which cleared the limits');
    expect(outcome).toContain('whether it serves again could not be checked: no root');
  });
});
