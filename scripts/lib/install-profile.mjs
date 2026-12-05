// The install variant of a stack: the profile that its one-shot installation installs
// (packages/semantic-install). The preview keeps the profile that was last installed on request,
// so that a plain update does not switch it back; the smoke stack always installs `demo`, which
// its suite relies on; the production stack always installs `empty`: it starts without demo data
// (issue #137); the demo beside it always installs `demo` (issue #286).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const INSTALL_PROFILES = ['empty', 'demo'];

/** The profile of each stack when none was chosen. */
export const DEFAULT_PROFILES = {
  preview: 'empty',
  test: 'demo',
  production: 'empty',
  demo: 'demo',
};

/**
 * The stacks that install one profile only, which `--profile` may name but not change.
 * @type {Readonly<Record<string, string>>}
 */
const FIXED_PROFILES = {
  test: 'The smoke stack always installs the profile demo, which its suite needs',
  production: 'The production stack always installs the profile empty: it holds no demo data',
  demo: 'The demo stack always installs the profile demo: it shows the demo model',
};

/**
 * The file in which a stack keeps its chosen profile.
 * @param {string} cacheDir
 * @param {string} stackName
 */
export function profileFile(cacheDir, stackName) {
  return join(cacheDir, `${stackName}-install-profile`);
}

/**
 * The value of `--profile <name>` or `--profile=<name>` among the flags; `undefined` without one.
 * Throws for a flag without a value or with an unknown profile.
 * @param {readonly string[]} flags
 * @returns {string | undefined}
 */
export function profileFlag(flags) {
  for (let index = 0; index < flags.length; index++) {
    const flag = flags[index];
    let value;
    if (flag === '--profile') {
      value = flags[index + 1];
    } else if (flag?.startsWith('--profile=')) {
      value = flag.slice('--profile='.length);
    } else {
      continue;
    }
    if (value === undefined || value === '' || value.startsWith('--')) {
      throw new Error('--profile needs a value: empty or demo');
    }
    if (!INSTALL_PROFILES.includes(value)) {
      throw new Error(`Unknown profile "${value}"; use empty or demo`);
    }
    return value;
  }
  return undefined;
}

/**
 * The profile that a stack installs: the one asked for with `--profile`, or else the one the
 * preview kept, or else its default. The smoke stack and the demo always install `demo`, the
 * production stack always `empty`. Choosing writes nothing; `keepProfile` keeps a profile once the
 * stack has installed it.
 * @param {{ cacheDir: string, stackName: 'preview' | 'test' | 'production' | 'demo', flags: readonly string[] }} options
 * @returns {{ profile: string, source: 'flag' | 'kept' | 'default' }}
 */
export function chooseProfile({ cacheDir, stackName, flags }) {
  const asked = profileFlag(flags);
  if (stackName in FIXED_PROFILES) {
    const fixed = DEFAULT_PROFILES[stackName];
    if (asked !== undefined && asked !== fixed) {
      throw new Error(FIXED_PROFILES[stackName]);
    }
    return { profile: fixed, source: asked === undefined ? 'default' : 'flag' };
  }
  if (asked !== undefined) {
    return { profile: asked, source: 'flag' };
  }
  const file = profileFile(cacheDir, stackName);
  if (existsSync(file)) {
    const kept = readFileSync(file, 'utf8').trim();
    if (INSTALL_PROFILES.includes(kept)) {
      return { profile: kept, source: 'kept' };
    }
  }
  return { profile: DEFAULT_PROFILES[stackName], source: 'default' };
}

/**
 * Keeps the profile that the preview installed, so that a plain update installs it again. Called
 * after a successful update only: a failed one must not switch the profile of later updates. The
 * smoke stack, the production stack and the demo keep nothing.
 * @param {{ cacheDir: string, stackName: 'preview' | 'test' | 'production' | 'demo', profile: string }} options
 */
export function keepProfile({ cacheDir, stackName, profile }) {
  if (stackName !== 'preview') {
    return;
  }
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(profileFile(cacheDir, stackName), `${profile}\n`);
}
