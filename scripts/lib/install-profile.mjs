// The install variant of a stack: the profile that its one-shot installation installs
// (packages/semantic-install). The preview keeps the profile that it last installed, so that a
// plain update does not switch it back, and stops when that file is lost while the preview has its
// data (issue #370); the smoke stack always installs `demo`, which its suite relies on; the
// production stack always installs `empty`: it starts without demo data (issue #137); the demo
// beside it always installs `demo` (issue #286).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { inspectVolume } from './demo-reset.mjs';
import { postgresDataVolume } from './healthydata-database.mjs';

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
 * production stack always `empty`. Choosing writes nothing; `keepProfile` keeps the default before
 * the start and every profile once the stack has started, so a kept file is no proof that an
 * installation ran.
 *
 * A preview without a kept profile (the file is missing or names no known profile) gets its
 * default only while it has no OneDB volume, at its first start or after a removal with its
 * volumes. With that volume there, the file is lost: the default `empty` would remove the demo
 * model of a preview that had `demo`, with the edits made to it, so the choice stops and names the
 * file (issue #370). Docker is asked only then (`volumePresence`, which throws when Docker cannot
 * say).
 * @param {{ cacheDir: string, stackName: 'preview' | 'test' | 'production' | 'demo', flags: readonly string[],
 *   volumePresence?: (volume: string) => 'present' | 'absent' }} options
 * @returns {{ profile: string, source: 'flag' | 'kept' | 'default' }}
 */
export function chooseProfile({ cacheDir, stackName, flags, volumePresence = inspectVolume }) {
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
  const kept = existsSync(file) ? readFileSync(file, 'utf8').trim() : null;
  if (kept !== null && INSTALL_PROFILES.includes(kept)) {
    return { profile: kept, source: 'kept' };
  }
  const volume = postgresDataVolume(stackName);
  if (volumePresence(volume) === 'present') {
    const state = kept === null ? 'is missing' : `names no known profile ("${kept}")`;
    throw new Error(
      `${file} ${state}, while the ${stackName} has its data in the Docker volume ${volume}: ` +
        `the default profile ${DEFAULT_PROFILES[stackName]} would remove the demo model if the ` +
        `${stackName} has one, with the edits made to it. Name the profile that it installs, ` +
        'which is kept from then on: pnpm stack:session pnpm stack:preview:update -- --profile ' +
        'demo keeps a demo model that is there and installs it when it is missing, so it ' +
        'removes nothing; -- --profile empty removes a demo model. No container has been changed.',
    );
  }
  return { profile: DEFAULT_PROFILES[stackName], source: 'default' };
}

/**
 * Keeps the profile that the preview installed, so that a plain update installs it again: also
 * the default of its first start, so that a missing file means a lost one once the preview has its
 * data ({@link chooseProfile}, issue #370). A profile asked for with `--profile` is kept after a
 * successful update only: a failed one must not switch the profile of later updates. The default
 * is kept before the start as well, as it comes only with no OneDB volume, so with no demo model
 * to remove: a first start that fails after the volume was made then leaves no lost file behind.
 * The smoke stack, the production stack and the demo keep nothing.
 * @param {{ cacheDir: string, stackName: 'preview' | 'test' | 'production' | 'demo', profile: string }} options
 */
export function keepProfile({ cacheDir, stackName, profile }) {
  if (stackName !== 'preview') {
    return;
  }
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(profileFile(cacheDir, stackName), `${profile}\n`);
}
