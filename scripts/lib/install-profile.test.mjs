import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { chooseProfile, profileFile, profileFlag } from './install-profile.mjs';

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

describe('chooseProfile', () => {
  it('gives the preview empty until a profile is asked for, and keeps that one', () => {
    expect(chooseProfile({ cacheDir, stackName: 'preview', flags: [] })).toEqual({
      profile: 'empty',
      source: 'default',
    });
    expect(chooseProfile({ cacheDir, stackName: 'preview', flags: ['--profile', 'demo'] })).toEqual(
      { profile: 'demo', source: 'flag' },
    );
    expect(readFileSync(profileFile(cacheDir, 'preview'), 'utf8').trim()).toBe('demo');
    expect(chooseProfile({ cacheDir, stackName: 'preview', flags: [] })).toEqual({
      profile: 'demo',
      source: 'kept',
    });
    expect(chooseProfile({ cacheDir, stackName: 'preview', flags: ['--profile=empty'] })).toEqual({
      profile: 'empty',
      source: 'flag',
    });
    expect(chooseProfile({ cacheDir, stackName: 'preview', flags: [] }).profile).toBe('empty');
  });

  it('ignores a kept file with an unknown profile', () => {
    writeFileSync(profileFile(cacheDir, 'preview'), 'full\n');
    expect(chooseProfile({ cacheDir, stackName: 'preview', flags: [] })).toEqual({
      profile: 'empty',
      source: 'default',
    });
  });

  it('always gives the smoke stack demo', () => {
    expect(chooseProfile({ cacheDir, stackName: 'test', flags: [] }).profile).toBe('demo');
    expect(
      chooseProfile({ cacheDir, stackName: 'test', flags: ['--profile', 'demo'] }).profile,
    ).toBe('demo');
    expect(() =>
      chooseProfile({ cacheDir, stackName: 'test', flags: ['--profile', 'empty'] }),
    ).toThrow('always installs the profile demo');
  });
});
