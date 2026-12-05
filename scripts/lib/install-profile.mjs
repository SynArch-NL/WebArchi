// The install variant of a stack: the profile that its one-shot installation installs
// (packages/semantic-install). The preview keeps the profile that it last installed, so that a
// plain update does not switch it back, and stops when that file is lost while the preview has its
// data (issue #370); the smoke stack always installs `demo`, which its suite relies on; the
// production stack always installs `empty`: it starts without demo data (issue #137); the demo
// beside it always installs `demo` (issue #286). A start that fails after the installer started
// with a profile asked for keeps that profile too, as the installer may have installed it
// (issue #401).

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { inspectVolume } from './demo-reset.mjs';
import { serviceContainer } from './healthydata.mjs';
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
 * the start and every profile once the stack has started or its installer has
 * ({@link keepProfileOfFailedStart}), so a kept file is no proof that an installation ran.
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
 * successful update, or after a failed one whose installer started with it
 * ({@link keepProfileOfFailedStart}, issue #401): an update that failed before must not switch the
 * profile of later updates. The default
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

/** The one-shot service of every stack that installs the profile (packages/semantic-install). */
export const INSTALLER_SERVICE = 'semantic-install';

/**
 * What Docker says of the container of a stack's installer: when it started last, and its
 * environment; null when the stack has no such container. Throws when Docker cannot say.
 * @param {string} stackName
 * @returns {{ startedAt: string, env: string[] } | null}
 */
export function inspectInstaller(stackName) {
  const containerId = serviceContainer(stackName, INSTALLER_SERVICE, { all: true });
  if (containerId === null) {
    return null;
  }
  const output = execFileSync(
    'docker',
    ['inspect', '--format', '{{json .State.StartedAt}} {{json .Config.Env}}', containerId],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim();
  const separator = output.indexOf(' ');
  /** @type {unknown} */
  const startedAt = JSON.parse(output.slice(0, separator));
  /** @type {unknown} */
  const env = JSON.parse(output.slice(separator + 1));
  return {
    startedAt: typeof startedAt === 'string' ? startedAt : '',
    env: Array.isArray(env) ? env.filter((entry) => typeof entry === 'string') : [],
  };
}

/**
 * Whether the installer started at or after `since` (milliseconds since the epoch) with `profile`.
 * @param {{ startedAt: string, env: readonly string[] } | null} installer
 * @param {string} profile
 * @param {number} since
 */
export function installerStartedWith(installer, profile, since) {
  if (installer === null) {
    return false;
  }
  const started = Date.parse(installer.startedAt);
  return (
    Number.isFinite(started) &&
    started >= since &&
    installer.env.includes(`WEBARCHI_INSTALL_PROFILE=${profile}`)
  );
}

/**
 * After a start of the preview with `--profile` that failed once the start of the whole stack
 * began at `since`: keeps the profile when the installer started with it during that start, as it
 * may have installed it already (the demo model, which a plain update under the old profile
 * `empty` would remove again, with the edits made to it; issue #401), and says so; otherwise says
 * that the preview keeps its earlier profile and which flag the next update needs. A start that
 * failed before the installer started changed no model, so it switches no later update. When
 * Docker cannot say, nothing is kept and the message names the flag for both cases. Nothing for
 * another source of the profile (the default is kept before the start, a kept one is there) or
 * another stack.
 * @param {{ cacheDir: string, stackName: 'preview' | 'test' | 'production' | 'demo', profile: string,
 *   source: string, since: number,
 *   inspect?: (stackName: string) => { startedAt: string, env: string[] } | null,
 *   warn?: (message: string) => void }} options
 * @returns {boolean} whether the profile was kept
 */
export function keepProfileOfFailedStart({
  cacheDir,
  stackName,
  profile,
  source,
  since,
  inspect = inspectInstaller,
  warn = console.warn,
}) {
  if (stackName !== 'preview' || source !== 'flag') {
    return false;
  }
  let installer;
  try {
    installer = inspect(stackName);
  } catch (error) {
    warn(
      `${stackName}: Docker could not say whether the installer started with the profile ` +
        `${profile} (${error instanceof Error ? error.message : String(error)}), so the ` +
        `${stackName} keeps its earlier profile. If ${INSTALLER_SERVICE} ran in this start, give ` +
        `-- --profile ${profile} to the next update, as a plain one installs the earlier profile.`,
    );
    return false;
  }
  if (installerStartedWith(installer, profile, since)) {
    keepProfile({ cacheDir, stackName, profile });
    warn(
      `${stackName}: the installer started with the profile ${profile} before the start failed, ` +
        `so the ${stackName} keeps it: a plain update installs ${profile} again (issue #401).`,
    );
    return true;
  }
  warn(
    `${stackName}: the start failed before the installer started with the profile ${profile}, ` +
      `so the ${stackName} keeps its earlier profile; give -- --profile ${profile} again to ` +
      'switch it.',
  );
  return false;
}
