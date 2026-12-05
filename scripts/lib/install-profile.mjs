// The install variant of a stack: the profile that its one-shot installation installs
// (packages/semantic-install). The preview keeps the profile that it last installed, so that a
// plain update does not switch it back, and stops when that file is lost while the preview has its
// data (issue #370); the smoke stack always installs `demo`, which its suite relies on; the
// production stack always installs `empty`: it starts without demo data (issue #137); the demo
// beside it always installs `demo` (issue #286). An update of the preview with `--profile` notes
// the profile before it starts, and settles it after: it keeps the profile once the installer has
// started with it, as the installer may have installed it, also when the update failed or was
// interrupted after that, and the earlier one when it had not (issue #401). `down`, `destroy` and
// `reset` settle a note that an interrupted update left before they remove the installer's
// container, but not while the update that wrote it still runs: `down` and `destroy` take no stack
// lock, and that update settles its own note.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
 * ({@link settlePending}), so a kept file is no proof that an installation ran.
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
 * successful update, or after a failed or interrupted one whose installer started with it
 * ({@link settlePending}, issue #401): an update that stopped before must not switch the profile of
 * later updates. The default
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

/** @typedef {{ id: string, startedAt: string, env: string[] }} Installer */

/**
 * The file in which an update of the preview with `--profile` notes, before it starts any
 * container, the profile asked for, the installer's container as it was then, and the update's
 * process, until the update has settled which profile the preview keeps (issue #401).
 * @param {string} cacheDir
 * @param {string} stackName
 */
export function pendingFile(cacheDir, stackName) {
  return join(cacheDir, `${stackName}-install-profile-pending`);
}

/**
 * What Docker says of the container of a stack's installer, also one that has exited (`--all`):
 * its ID, when it started last, and its environment; null when the stack has no such container.
 * Throws when Docker cannot say.
 * @param {string} stackName
 * @returns {Installer | null}
 */
export function inspectInstaller(stackName) {
  const id = serviceContainer(stackName, INSTALLER_SERVICE, { all: true });
  if (id === null) {
    return null;
  }
  const output = execFileSync(
    'docker',
    ['inspect', '--format', '{{json .State.StartedAt}} {{json .Config.Env}}', id],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim();
  const separator = output.indexOf(' ');
  /** @type {unknown} */
  const startedAt = JSON.parse(output.slice(0, separator));
  /** @type {unknown} */
  const env = JSON.parse(output.slice(separator + 1));
  return {
    id,
    startedAt: typeof startedAt === 'string' ? startedAt : '',
    env: Array.isArray(env) ? env.filter((entry) => typeof entry === 'string') : [],
  };
}

/**
 * Whether the installer started with `profile` since `before` was noted, told by the container's
 * identity and Docker's `StartedAt` as text, never against a clock: `started` when its ID or its
 * start changed and it ran with `WEBARCHI_INSTALL_PROFILE=<profile>`; `unknown` when the container
 * noted before is gone (removed since, so Docker can no longer say); else `not-started`, also for
 * a container that was made anew but never started (`0001-01-01...`).
 * @param {{ id: string, startedAt: string } | null} before
 * @param {Installer | null} now
 * @param {string} profile
 * @returns {'started' | 'not-started' | 'unknown'}
 */
export function installerOutcome(before, now, profile) {
  if (now === null) {
    return before === null ? 'not-started' : 'unknown';
  }
  if (now.startedAt === '' || now.startedAt.startsWith('0001-01-01')) {
    return 'not-started';
  }
  if (before !== null && before.id === now.id && before.startedAt === now.startedAt) {
    return 'not-started';
  }
  return now.env.includes(`WEBARCHI_INSTALL_PROFILE=${profile}`) ? 'started' : 'not-started';
}

/**
 * Before an update of the preview with `--profile` starts any container: notes the profile, the
 * installer's container as it is, and the update's process, so that the update, or the next action
 * when it was interrupted, can tell whether the installer started with that profile
 * ({@link settlePending}), and a removal can tell that the update still runs
 * ({@link settleBeforeRemoval}). Nothing for another source of the profile (the default is kept
 * before the start, a kept one is there) or another stack. Throws, before any container changes,
 * when Docker cannot say.
 * @param {{ cacheDir: string, stackName: string, profile: string, source: string,
 *   inspect?: (stackName: string) => Installer | null, pid?: number }} options
 */
export function notePending({
  cacheDir,
  stackName,
  profile,
  source,
  inspect = inspectInstaller,
  pid = process.pid,
}) {
  if (stackName !== 'preview' || source !== 'flag') {
    return;
  }
  let installer;
  try {
    installer = inspect(stackName);
  } catch (error) {
    throw new Error(
      `${stackName}: Docker could not say how the container of ${INSTALLER_SERVICE} is ` +
        `(${error instanceof Error ? error.message : String(error)}), which an update with ` +
        '--profile notes before it starts. No container has been changed.',
      { cause: error },
    );
  }
  const noted = installer === null ? null : { id: installer.id, startedAt: installer.startedAt };
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(
    pendingFile(cacheDir, stackName),
    `${JSON.stringify({ profile, installer: noted, pid })}\n`,
  );
}

/**
 * Forgets a noted profile: after a start that succeeded, which keeps its profile, and after a
 * removal of the stack with its volumes, which leaves no model for it to keep.
 * @param {{ cacheDir: string, stackName: string }} options
 */
export function forgetPending({ cacheDir, stackName }) {
  rmSync(pendingFile(cacheDir, stackName), { force: true });
}

/** @typedef {{ profile: string, installer: { id: string, startedAt: string } | null, pid: number | null }} Note */

/**
 * The noted profile, or the reason it cannot be read. A note without the update's process counts
 * as one whose update no longer runs.
 * @param {string} file
 * @returns {Note | string}
 */
function readPending(file) {
  /** @type {unknown} */
  let noted;
  try {
    noted = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    return `${file} cannot be read (${error instanceof Error ? error.message : String(error)})`;
  }
  const { profile, installer, pid } =
    typeof noted === 'object' && noted !== null
      ? /** @type {{ profile?: unknown, installer?: unknown, pid?: unknown }} */ (noted)
      : {};
  const owner = Number.isSafeInteger(pid) && Number(pid) > 0 ? Number(pid) : null;
  const container =
    typeof installer === 'object' && installer !== null
      ? /** @type {{ id?: unknown, startedAt?: unknown }} */ (installer)
      : null;
  if (typeof profile !== 'string' || !INSTALL_PROFILES.includes(profile)) {
    return `${file} names no known profile`;
  }
  if (installer === null) {
    return { profile, installer: null, pid: owner };
  }
  if (typeof container?.id !== 'string' || typeof container.startedAt !== 'string') {
    return `${file} names no container`;
  }
  return {
    profile,
    installer: { id: container.id, startedAt: container.startedAt },
    pid: owner,
  };
}

/**
 * What the preview keeps after an update with `profile` that stopped before its installer
 * started, in words: the kept file decides the next plain update. When the action that settles it
 * names a profile itself (`asked`), what a plain update would do is left out, and the message says
 * that the action goes on with its own.
 * @param {string} cacheDir
 * @param {string} stackName
 * @param {string} profile
 * @param {string | undefined} asked
 */
function keptAfterNoStart(cacheDir, stackName, profile, asked) {
  const file = profileFile(cacheDir, stackName);
  const kept = existsSync(file) ? readFileSync(file, 'utf8').trim() : null;
  if (asked !== undefined) {
    const what =
      kept === profile
        ? `keeps ${profile}, the profile asked for`
        : kept !== null && INSTALL_PROFILES.includes(kept)
          ? `keeps its earlier profile ${kept}`
          : 'keeps no profile';
    return `${what}; ${goesOnWith(asked)}`;
  }
  if (kept === profile) {
    return `keeps ${profile}, the profile asked for, so a plain update installs it`;
  }
  if (kept !== null && INSTALL_PROFILES.includes(kept)) {
    return (
      `keeps its earlier profile ${kept}, which a plain update installs; give ` +
      `-- --profile ${profile} again to switch it`
    );
  }
  return (
    'keeps no profile: a plain update installs the default on a preview without data, and stops ' +
    `and asks for a profile on one with data (issue #370); give -- --profile ${profile} again`
  );
}

/**
 * The words for an action that settles an earlier note and names a profile itself.
 * @param {string} asked
 */
function goesOnWith(asked) {
  return `this update goes on with -- --profile ${asked}, which it notes in turn`;
}

/**
 * Settles a profile noted by {@link notePending}: after this update's start failed (`when:
 * 'failed'`), or before the next action of the preview when an earlier update ended without
 * settling it, interrupted by a signal for example (`when: 'earlier'`; `asked` is the profile that
 * this next action names itself, if any, which its messages then name instead of the flag to give). When the installer started
 * with the profile, as it may have installed it already (the demo model, which a plain update
 * under the earlier profile `empty` would remove again, with the edits made to it; issue #401),
 * the profile is kept; when it did not, the earlier one stays, as an update that changed nothing
 * switches no later one (issue #370). Either way the note goes, and a warning says what the
 * preview keeps. When the note or Docker cannot say, the note stays, so that the next action asks
 * again, and the result is `unknown`. Nothing for another stack, or without a note.
 * @param {{ cacheDir: string, stackName: string, when: 'failed' | 'earlier', asked?: string | undefined,
 *   inspect?: (stackName: string) => Installer | null, warn?: (message: string) => void }} options
 * @returns {'none' | 'started' | 'not-started' | 'unknown'}
 */
export function settlePending({
  cacheDir,
  stackName,
  when,
  asked,
  inspect = inspectInstaller,
  warn = console.warn,
}) {
  const file = pendingFile(cacheDir, stackName);
  if (stackName !== 'preview' || !existsSync(file)) {
    return 'none';
  }
  const update = when === 'failed' ? 'this update' : 'an earlier update that did not finish';
  const noted = readPending(file);
  let outcome;
  let reason = typeof noted === 'string' ? noted : '';
  if (typeof noted !== 'string') {
    try {
      outcome = installerOutcome(noted.installer, inspect(stackName), noted.profile);
    } catch (error) {
      reason = `Docker could not say: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  if (typeof noted === 'string' || outcome === undefined || outcome === 'unknown') {
    const which = typeof noted === 'string' ? 'a profile' : `the profile ${noted.profile}`;
    warn(
      `${stackName}: whether the installer started with ${which} in ${update} is not known ` +
        `(${reason || 'its container is gone'}). ${file} stays, so the next update asks again; ` +
        'until it knows, or for good when the container is gone, a plain update stops before it ' +
        'changes anything, and -- --profile names the profile to install' +
        (asked === undefined ? '.' : `; ${goesOnWith(asked)}.`),
    );
    return 'unknown';
  }
  if (outcome === 'started') {
    keepProfile({ cacheDir, stackName, profile: noted.profile });
  }
  forgetPending({ cacheDir, stackName });
  warn(
    outcome === 'started'
      ? `${stackName}: the installer started with the profile ${noted.profile} in ${update}, ` +
          `so the ${stackName} keeps ${noted.profile}` +
          (asked === undefined
            ? ': a plain update installs it again (issue #401).'
            : `; ${goesOnWith(asked)}.`)
      : `${stackName}: ${update} stopped before the installer started with the profile ` +
          `${noted.profile}, so the ${stackName} ` +
          `${keptAfterNoStart(cacheDir, stackName, noted.profile, asked)}.`,
  );
  return outcome;
}

/**
 * Whether the process `pid` still runs: also one of another user, which may not be signalled.
 * @param {number} pid
 */
function processRuns(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return /** @type {NodeJS.ErrnoException} */ (error).code === 'EPERM';
  }
}

/**
 * Before `down`, `destroy` or `reset` removes the installer's container: settles a note that an
 * update which did not finish left ({@link settlePending}), so that what the preview keeps does
 * not depend on how that update ended. Not while the update that wrote the note still runs: `down`
 * and `destroy` take no stack lock, so they may run while an update builds, and that update
 * settles its own note when its start fails, from the installer's container as it then is. The
 * note then stays, and a warning says so; the update's process is told by its ID, so a process
 * that took that ID after the update ended leaves the note to the next update, which settles it.
 * @param {{ cacheDir: string, stackName: string,
 *   inspect?: (stackName: string) => Installer | null, warn?: (message: string) => void,
 *   runs?: (pid: number) => boolean }} options
 * @returns {'none' | 'running' | 'started' | 'not-started' | 'unknown'}
 */
export function settleBeforeRemoval({
  cacheDir,
  stackName,
  inspect = inspectInstaller,
  warn = console.warn,
  runs = processRuns,
}) {
  const file = pendingFile(cacheDir, stackName);
  if (stackName !== 'preview' || !existsSync(file)) {
    return 'none';
  }
  const noted = readPending(file);
  if (typeof noted !== 'string' && noted.pid !== null && noted.pid !== process.pid) {
    if (runs(noted.pid)) {
      warn(
        `${stackName}: the update with -- --profile ${noted.profile} that noted ${file} still ` +
          `runs (process ${noted.pid}), so the note stays for that update to settle (issue #401).`,
      );
      return 'running';
    }
  }
  return settlePending({ cacheDir, stackName, when: 'earlier', inspect, warn });
}

/**
 * Before a start of the preview chooses its profile: settles what an earlier update noted and did
 * not settle ({@link settlePending}). When that cannot be told, a plain update stops before it
 * changes anything, as it might remove what the earlier update installed; one with `--profile`
 * goes on, its flag choosing.
 * @param {{ cacheDir: string, stackName: string, flags: readonly string[],
 *   inspect?: (stackName: string) => Installer | null, warn?: (message: string) => void }} options
 */
export function settleEarlierPending({
  cacheDir,
  stackName,
  flags,
  inspect = inspectInstaller,
  warn = console.warn,
}) {
  const asked = profileFlag(flags);
  const outcome = settlePending({ cacheDir, stackName, when: 'earlier', asked, inspect, warn });
  if (outcome === 'unknown' && asked === undefined) {
    throw new Error(
      `${stackName}: an earlier update with --profile did not finish, and whether its installer ` +
        'started is not known. Name the profile: pnpm stack:session pnpm stack:preview:update -- ' +
        '--profile demo keeps a demo model that is there and installs it when it is missing; ' +
        `-- --profile empty removes a demo model. No container has been changed.`,
    );
  }
}
