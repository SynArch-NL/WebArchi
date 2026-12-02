// The order of the demo's reset (issue #286; scripts/lib/demo-reset.mjs) with stand-ins for its
// steps: nothing is removed before everything that could fail first has passed, and the first
// password is written anew only once OneDB's volume is gone.

import { describe, expect, it } from 'vitest';

import { inspectVolume, resetDemo, volumePresence } from './demo-reset.mjs';

/** Stand-ins that record their calls; `fail` names a step that throws, `presence` the volume's. */
function steps({ fail, presence = 'present' } = {}) {
  const calls = [];
  const step =
    (name, result) =>
    (...args) => {
      calls.push(name);
      if (name === fail) {
        throw new Error(`${name} failed`);
      }
      return typeof result === 'function' ? result(...args) : result;
    };
  return {
    calls,
    steps: {
      volume: 'webarchi-demo_healthydata_postgres_data',
      check: step('check'),
      prepare: step('prepare', { revision: 'abc1234' }),
      build: step('build', (prepared) => expect(prepared.revision).toBe('abc1234')),
      requireVetted: step('requireVetted'),
      down: step('down'),
      volumePresence: step('volumePresence', presence),
      removeVolume: step('removeVolume'),
      newFirstPassword: step('newFirstPassword'),
      start: step('start', async (prepared) => expect(prepared.revision).toBe('abc1234')),
      log: () => {},
    },
  };
}

describe("the demo's reset (issue #286)", () => {
  it('checks and builds everything first, then removes the data, writes a new password, and starts', async () => {
    const { calls, steps: given } = steps();
    await resetDemo(given);
    expect(calls).toEqual([
      'check',
      'prepare',
      'build',
      'requireVetted',
      'down',
      'volumePresence',
      'removeVolume',
      'newFirstPassword',
      'start',
    ]);
  });

  it.each(['check', 'prepare', 'build', 'requireVetted'])(
    'leaves the demo running with its data when %s fails',
    async (failing) => {
      const { calls, steps: given } = steps({ fail: failing });
      await expect(resetDemo(given)).rejects.toThrow(`${failing} failed`);
      expect(calls.at(-1)).toBe(failing);
      expect(calls).not.toContain('down');
      expect(calls).not.toContain('removeVolume');
      expect(calls).not.toContain('newFirstPassword');
    },
  );

  it('keeps the first password when the volume could not be removed or inspected', async () => {
    for (const failing of ['removeVolume', 'volumePresence']) {
      const { calls, steps: given } = steps({ fail: failing });
      await expect(resetDemo(given)).rejects.toThrow(`${failing} failed`);
      expect(calls).not.toContain('newFirstPassword');
      expect(calls).not.toContain('start');
    }
  });

  it('starts on a new volume when there was none, as at the first start', async () => {
    const lines = [];
    const { calls, steps: given } = steps({ presence: 'absent' });
    await resetDemo({ ...given, log: (line) => lines.push(line) });
    expect(calls).not.toContain('removeVolume');
    expect(calls.slice(-2)).toEqual(['newFirstPassword', 'start']);
    expect(lines).toEqual([
      'demo: OneDB has no volume webarchi-demo_healthydata_postgres_data yet; the start creates it',
    ]);
  });
});

describe("what docker volume inspect says of OneDB's volume", () => {
  it('is there on exit 0, and not there when Docker says so', () => {
    expect(volumePresence({ status: 0, stderr: '' })).toBe('present');
    expect(
      volumePresence({ status: 1, stderr: 'Error response from daemon: get x: no such volume\n' }),
    ).toBe('absent');
    expect(volumePresence({ status: 1, stderr: 'Error: No such volume: x\n' })).toBe('absent');
  });

  it('takes no other failure for absence, such as a daemon that does not answer', () => {
    expect(() =>
      volumePresence({
        status: 1,
        stderr: 'Cannot connect to the Docker daemon at unix:///run/user/1/docker.sock',
      }),
    ).toThrow('Nothing has been removed');
    expect(() => volumePresence({ status: null, stderr: null })).toThrow('exit code null');
  });

  it('names a docker that could not be started, and takes it for no absence', () => {
    const error = Object.assign(new Error('spawnSync docker ENOENT'), { code: 'ENOENT' });
    expect(() => volumePresence({ status: null, stderr: null, error })).toThrow(
      'docker volume inspect failed (spawnSync docker ENOENT). Nothing has been removed.',
    );
  });

  it("is asked with Docker's standard error read, which the answer depends on", () => {
    const asked = [];
    const spawn = (command, args, options) => {
      asked.push({ command, args, options });
      return { status: 1, stderr: 'Error response from daemon: get v: no such volume\n' };
    };
    expect(inspectVolume('webarchi-demo_healthydata_postgres_data', spawn)).toBe('absent');
    expect(asked).toEqual([
      {
        command: 'docker',
        args: ['volume', 'inspect', 'webarchi-demo_healthydata_postgres_data'],
        options: { stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8' },
      },
    ]);
  });
});
