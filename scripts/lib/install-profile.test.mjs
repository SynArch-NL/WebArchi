import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  chooseProfile,
  installerStartedWith,
  keepProfile,
  keepProfileOfFailedStart,
  profileFile,
  profileFlag,
} from './install-profile.mjs';

/** @type {string} */
let cacheDir;

/**
 * A preview without OneDB's volume: its first start, or after a removal with its volumes.
 * @returns {'absent'}
 */
const noVolume = () => 'absent';
/**
 * A stand-in for Docker that may not be asked.
 * @returns {never}
 */
const noDocker = () => {
  throw new Error('Docker was asked');
};

beforeEach(() => {
  cacheDir = mkdtempSync(join(tmpdir(), 'webarchi-profile-'));
});

afterEach(() => {
  rmSync(cacheDir, { recursive: true, force: true });
});

describe('profileFlag', () => {
  it('reads --profile with a value, in both forms, past a literal --', () => {
    expect(profileFlag(['--', '--profile', 'demo'])).toBe('demo');
    expect(profileFlag(['--profile=empty'])).toBe('empty');
    expect(profileFlag(['--confirm'])).toBeUndefined();
  });

  it('refuses a missing or unknown profile', () => {
    expect(() => profileFlag(['--profile'])).toThrow('--profile needs a value');
    expect(() => profileFlag(['--profile', '--confirm'])).toThrow('--profile needs a value');
    expect(() => profileFlag(['--profile', 'full'])).toThrow('Unknown profile "full"');
  });
});

describe('chooseProfile and keepProfile', () => {
  it('gives the preview empty until a profile is asked for and kept, and then that one', () => {
    expect(
      chooseProfile({ cacheDir, stackName: 'preview', flags: [], volumePresence: noVolume }),
    ).toEqual({ profile: 'empty', source: 'default' });
    expect(
      chooseProfile({
        cacheDir,
        stackName: 'preview',
        flags: ['--profile', 'demo'],
        volumePresence: noDocker,
      }),
    ).toEqual({ profile: 'demo', source: 'flag' });
    // Choosing keeps nothing, so an update that fails afterwards does not switch later updates.
    expect(existsSync(profileFile(cacheDir, 'preview'))).toBe(false);
    expect(
      chooseProfile({ cacheDir, stackName: 'preview', flags: [], volumePresence: noVolume })
        .profile,
    ).toBe('empty');

    keepProfile({ cacheDir, stackName: 'preview', profile: 'demo' });
    expect(readFileSync(profileFile(cacheDir, 'preview'), 'utf8').trim()).toBe('demo');
    // A kept profile asks Docker nothing.
    expect(
      chooseProfile({ cacheDir, stackName: 'preview', flags: [], volumePresence: noDocker }),
    ).toEqual({ profile: 'demo', source: 'kept' });
    expect(chooseProfile({ cacheDir, stackName: 'preview', flags: ['--profile=empty'] })).toEqual({
      profile: 'empty',
      source: 'flag',
    });
    keepProfile({ cacheDir, stackName: 'preview', profile: 'empty' });
    expect(
      chooseProfile({ cacheDir, stackName: 'preview', flags: [], volumePresence: noDocker }),
    ).toEqual({ profile: 'empty', source: 'kept' });
  });

  it('ignores a kept file with an unknown profile while the preview has no data', () => {
    writeFileSync(profileFile(cacheDir, 'preview'), 'full\n');
    expect(
      chooseProfile({ cacheDir, stackName: 'preview', flags: [], volumePresence: noVolume }),
    ).toEqual({ profile: 'empty', source: 'default' });
  });

  it('stops a plain update of a preview with data whose kept profile is lost (issue #370)', () => {
    // The preview had demo, with its demo model in OneDB's volume, and the kept file is gone: the
    // default empty would remove that model, so the choice stops and names the file.
    keepProfile({ cacheDir, stackName: 'preview', profile: 'demo' });
    rmSync(profileFile(cacheDir, 'preview'));
    /** @type {string[]} */
    const asked = [];
    /**
     * @param {string} volume
     * @returns {'present'}
     */
    const withData = (volume) => {
      asked.push(volume);
      return 'present';
    };
    const lost = () =>
      chooseProfile({ cacheDir, stackName: 'preview', flags: [], volumePresence: withData });
    expect(lost).toThrow(`${profileFile(cacheDir, 'preview')} is missing`);
    // It claims no demo model, and says which answer removes nothing (the review of #370).
    expect(lost).toThrow('would remove the demo model if the preview has one');
    expect(lost).toThrow('--profile demo keeps a demo model');
    expect(lost).toThrow('so it removes nothing; -- --profile empty removes a demo model');
    expect(asked).toContain('webarchi-preview_healthydata_postgres_data');

    // A damaged file is a lost one too.
    writeFileSync(profileFile(cacheDir, 'preview'), 'full\n');
    expect(lost).toThrow('names no known profile ("full")');

    // The way out: naming the profile, which the update then keeps.
    expect(
      chooseProfile({
        cacheDir,
        stackName: 'preview',
        flags: ['--profile', 'demo'],
        volumePresence: withData,
      }),
    ).toEqual({ profile: 'demo', source: 'flag' });
    keepProfile({ cacheDir, stackName: 'preview', profile: 'demo' });
    expect(
      chooseProfile({ cacheDir, stackName: 'preview', flags: [], volumePresence: withData }),
    ).toEqual({ profile: 'demo', source: 'kept' });
  });

  it('keeps the default of a first start, so a later plain update needs no flag (issue #370)', () => {
    /** @returns {'present'} */
    const withData = () => 'present';
    const first = chooseProfile({
      cacheDir,
      stackName: 'preview',
      flags: [],
      volumePresence: noVolume,
    });
    expect(first).toEqual({ profile: 'empty', source: 'default' });
    keepProfile({ cacheDir, stackName: 'preview', profile: first.profile });
    expect(
      chooseProfile({ cacheDir, stackName: 'preview', flags: [], volumePresence: withData }),
    ).toEqual({ profile: 'empty', source: 'kept' });
  });

  it('asks Docker nothing for the stacks whose profile is fixed', () => {
    for (const stackName of /** @type {const} */ (['test', 'production', 'demo'])) {
      expect(() =>
        chooseProfile({ cacheDir, stackName, flags: [], volumePresence: noDocker }),
      ).not.toThrow();
    }
  });

  it('always gives the smoke stack demo, and keeps nothing for it', () => {
    expect(chooseProfile({ cacheDir, stackName: 'test', flags: [] }).profile).toBe('demo');
    expect(
      chooseProfile({ cacheDir, stackName: 'test', flags: ['--profile', 'demo'] }).profile,
    ).toBe('demo');
    expect(() =>
      chooseProfile({ cacheDir, stackName: 'test', flags: ['--profile', 'empty'] }),
    ).toThrow('always installs the profile demo');
    keepProfile({ cacheDir, stackName: 'test', profile: 'demo' });
    expect(existsSync(profileFile(cacheDir, 'test'))).toBe(false);
  });

  it('always gives the production stack empty, refuses demo, and keeps nothing (issue #137)', () => {
    expect(chooseProfile({ cacheDir, stackName: 'production', flags: [] })).toEqual({
      profile: 'empty',
      source: 'default',
    });
    expect(
      chooseProfile({ cacheDir, stackName: 'production', flags: ['--profile=empty'] }).profile,
    ).toBe('empty');
    expect(() =>
      chooseProfile({ cacheDir, stackName: 'production', flags: ['--profile', 'demo'] }),
    ).toThrow('always installs the profile empty');
    // A kept file of the production stack, written by hand, counts for nothing.
    writeFileSync(profileFile(cacheDir, 'production'), 'demo\n');
    expect(chooseProfile({ cacheDir, stackName: 'production', flags: [] }).profile).toBe('empty');
    rmSync(profileFile(cacheDir, 'production'));
    keepProfile({ cacheDir, stackName: 'production', profile: 'empty' });
    expect(existsSync(profileFile(cacheDir, 'production'))).toBe(false);
  });

  it('always gives the demo stack demo, refuses empty, and keeps nothing (issue #286)', () => {
    expect(chooseProfile({ cacheDir, stackName: 'demo', flags: [] })).toEqual({
      profile: 'demo',
      source: 'default',
    });
    expect(chooseProfile({ cacheDir, stackName: 'demo', flags: ['--profile=demo'] }).profile).toBe(
      'demo',
    );
    expect(() =>
      chooseProfile({ cacheDir, stackName: 'demo', flags: ['--profile', 'empty'] }),
    ).toThrow('The demo stack always installs the profile demo');
    // A kept file of the demo, written by hand, counts for nothing.
    writeFileSync(profileFile(cacheDir, 'demo'), 'empty\n');
    expect(chooseProfile({ cacheDir, stackName: 'demo', flags: [] }).profile).toBe('demo');
    rmSync(profileFile(cacheDir, 'demo'));
    keepProfile({ cacheDir, stackName: 'demo', profile: 'demo' });
    expect(existsSync(profileFile(cacheDir, 'demo'))).toBe(false);
  });
});

describe('keepProfileOfFailedStart (issue #401)', () => {
  const since = Date.parse('2026-12-05T10:00:00.500Z');
  /** @param {string} startedAt @param {string} profile */
  const container = (startedAt, profile) => ({
    startedAt,
    env: ['PATH=/usr/local/bin', `WEBARCHI_INSTALL_PROFILE=${profile}`],
  });
  /** @type {string[]} */
  let warnings;
  /** @param {string} message */
  const warn = (message) => {
    warnings.push(message);
  };
  beforeEach(() => {
    warnings = [];
  });

  it('tells an installer of this start with the profile from an older one, another, or none', () => {
    // Docker's own form, with nanoseconds.
    expect(installerStartedWith(container('2026-12-05T10:00:00.5Z', 'demo'), 'demo', since)).toBe(
      true,
    );
    expect(
      installerStartedWith(container('2026-12-05T10:00:01.123456789Z', 'demo'), 'demo', since),
    ).toBe(true);
    expect(
      installerStartedWith(container('2026-12-05T10:00:00.499999999Z', 'demo'), 'demo', since),
    ).toBe(false);
    // A container that never started.
    expect(installerStartedWith(container('0001-01-01T00:00:00Z', 'demo'), 'demo', since)).toBe(
      false,
    );
    expect(installerStartedWith(container('', 'demo'), 'demo', since)).toBe(false);
    expect(installerStartedWith(container('2026-12-05T10:00:01Z', 'empty'), 'demo', since)).toBe(
      false,
    );
    expect(
      installerStartedWith(container('2026-12-05T10:00:01Z', 'demo-archisurance'), 'demo', since),
    ).toBe(false);
    expect(installerStartedWith(null, 'demo', since)).toBe(false);
  });

  it('keeps a profile asked for once the installer started with it, and else nothing', () => {
    keepProfile({ cacheDir, stackName: 'preview', profile: 'empty' });
    const options = {
      cacheDir,
      stackName: /** @type {const} */ ('preview'),
      source: 'flag',
      since,
      warn,
    };
    expect(
      keepProfileOfFailedStart({
        ...options,
        profile: 'demo',
        inspect: () => container('2026-12-05T09:00:00Z', 'demo'),
      }),
    ).toBe(false);
    expect(readFileSync(profileFile(cacheDir, 'preview'), 'utf8')).toBe('empty\n');
    expect(warnings.at(-1)).toContain('give -- --profile demo again');
    expect(
      keepProfileOfFailedStart({
        ...options,
        profile: 'demo',
        inspect: () => {
          throw new Error('Cannot connect to the Docker daemon');
        },
      }),
    ).toBe(false);
    expect(readFileSync(profileFile(cacheDir, 'preview'), 'utf8')).toBe('empty\n');
    expect(warnings.at(-1)).toContain('Cannot connect to the Docker daemon');
    expect(
      keepProfileOfFailedStart({
        ...options,
        profile: 'demo',
        inspect: () => container('2026-12-05T10:00:02Z', 'demo'),
      }),
    ).toBe(true);
    expect(readFileSync(profileFile(cacheDir, 'preview'), 'utf8')).toBe('demo\n');
    // Switching back to empty: the installer that started with it has removed the demo model.
    expect(
      keepProfileOfFailedStart({
        ...options,
        profile: 'empty',
        inspect: () => container('2026-12-05T10:00:02Z', 'empty'),
      }),
    ).toBe(true);
    expect(readFileSync(profileFile(cacheDir, 'preview'), 'utf8')).toBe('empty\n');
  });

  it('asks Docker nothing for a profile that was not asked for, or for another stack', () => {
    for (const source of ['default', 'kept']) {
      expect(
        keepProfileOfFailedStart({
          cacheDir,
          stackName: 'preview',
          profile: 'demo',
          source,
          since,
          inspect: noDocker,
          warn,
        }),
      ).toBe(false);
    }
    for (const stackName of /** @type {const} */ (['test', 'production', 'demo'])) {
      expect(
        keepProfileOfFailedStart({
          cacheDir,
          stackName,
          profile: 'demo',
          source: 'flag',
          since,
          inspect: noDocker,
          warn,
        }),
      ).toBe(false);
    }
    expect(warnings).toEqual([]);
    expect(existsSync(profileFile(cacheDir, 'preview'))).toBe(false);
  });
});
