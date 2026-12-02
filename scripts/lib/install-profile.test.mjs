import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { chooseProfile, keepProfile, profileFile, profileFlag } from './install-profile.mjs';

let cacheDir;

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
    expect(chooseProfile({ cacheDir, stackName: 'preview', flags: [] })).toEqual({
      profile: 'empty',
      source: 'default',
    });
    expect(chooseProfile({ cacheDir, stackName: 'preview', flags: ['--profile', 'demo'] })).toEqual(
      { profile: 'demo', source: 'flag' },
    );
    // Choosing keeps nothing, so an update that fails afterwards does not switch later updates.
    expect(existsSync(profileFile(cacheDir, 'preview'))).toBe(false);
    expect(chooseProfile({ cacheDir, stackName: 'preview', flags: [] }).profile).toBe('empty');

    keepProfile({ cacheDir, stackName: 'preview', profile: 'demo' });
    expect(readFileSync(profileFile(cacheDir, 'preview'), 'utf8').trim()).toBe('demo');
    expect(chooseProfile({ cacheDir, stackName: 'preview', flags: [] })).toEqual({
      profile: 'demo',
      source: 'kept',
    });
    expect(chooseProfile({ cacheDir, stackName: 'preview', flags: ['--profile=empty'] })).toEqual({
      profile: 'empty',
      source: 'flag',
    });
    keepProfile({ cacheDir, stackName: 'preview', profile: 'empty' });
    expect(chooseProfile({ cacheDir, stackName: 'preview', flags: [] }).profile).toBe('empty');
  });

  it('ignores a kept file with an unknown profile', () => {
    writeFileSync(profileFile(cacheDir, 'preview'), 'full\n');
    expect(chooseProfile({ cacheDir, stackName: 'preview', flags: [] })).toEqual({
      profile: 'empty',
      source: 'default',
    });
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
