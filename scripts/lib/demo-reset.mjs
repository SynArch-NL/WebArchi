// The demo's reset (issue #286; docs/testing.md, "Demo stack"): the order of its steps, apart from
// scripts/stack.mjs, which gives the steps, so that a unit test holds the order with stand-ins.
// Everything that a start would refuse or could fail at comes before anything is removed, so that a
// reset that could not start the stack again leaves the demo running with its data; the first
// password is written anew only once OneDB's volume is gone, so that a failed removal leaves the
// password that matches the users that are still there.

import { spawnSync } from 'node:child_process';

/**
 * What `docker volume inspect` said of a volume: there or not. Any other failure, such as a daemon
 * that does not answer or a `docker` that cannot be started, is no absence: taken for one, the
 * reset would start on the old data and write a first password that no user has.
 * @param {{ status: number | null, stderr?: string | Buffer | null, error?: Error }} result
 * @returns {'present' | 'absent'}
 */
export function volumePresence({ status, stderr, error }) {
  if (status === 0) {
    return 'present';
  }
  const said = String(stderr ?? '').trim();
  if (error === undefined && /no such volume/i.test(said)) {
    return 'absent';
  }
  throw new Error(
    `docker volume inspect failed (${error?.message ?? `exit code ${status}`})` +
      `${said === '' ? '' : `: ${said}`}. Nothing has been removed.`,
  );
}

/**
 * Asks Docker whether a volume is there ({@link volumePresence}), with its standard error read, as
 * the answer depends on it.
 * @param {string} volume
 * @param {typeof spawnSync} [spawn]
 */
export function inspectVolume(volume, spawn = spawnSync) {
  return volumePresence(
    spawn('docker', ['volume', 'inspect', volume], {
      stdio: ['ignore', 'ignore', 'pipe'],
      encoding: 'utf8',
    }),
  );
}

/**
 * Resets the demo with the given steps, in this order:
 *
 *   1. `check`: what a start refuses before it touches the stack or its data (the profile, the
 *      checkout, the settings and the mail), and what the start after the removal would refuse: a
 *      generated secret that is lost while the demo has its volumes, and, of the CA, whose volume
 *      the reset keeps, a lost pin of its root and a pin of another root than the CA's, read from
 *      the running CA or, when the CA does not run, from its volume (issues #321 and #374). It
 *      writes nothing.
 *   2. `prepare`: the profile, the checkout, HealthyData's sync and its role files.
 *   3. `build`: every image, while the demo still runs.
 *   4. `requireVetted`: the checkout is still the commit that `prepare` vetted, after the build.
 *   5. `down`: the containers.
 *   6. `volumePresence`, then `removeVolume` when the volume is there: OneDB's data.
 *   7. `newFirstPassword`: the first admin's new first password.
 *   8. `start`: the stack, from the same preparation and the images of `build`, ending with the
 *      health check.
 *
 * A step that throws stops the reset there.
 * @template P
 * @param {{
 *   volume: string,
 *   check: () => void,
 *   prepare: () => P,
 *   build: (prepared: P) => void,
 *   requireVetted: (prepared: P) => void,
 *   down: () => void,
 *   volumePresence: () => 'present' | 'absent',
 *   removeVolume: () => void,
 *   newFirstPassword: () => void,
 *   start: (prepared: P) => Promise<void>,
 *   log?: (line: string) => void,
 * }} steps
 */
export async function resetDemo(steps) {
  const log = steps.log ?? console.log;
  steps.check();
  const prepared = steps.prepare();
  steps.build(prepared);
  steps.requireVetted(prepared);
  steps.down();
  if (steps.volumePresence() === 'present') {
    steps.removeVolume();
    log(`demo: removed OneDB's volume ${steps.volume}; the CA's volume stays`);
  } else {
    log(`demo: OneDB has no volume ${steps.volume} yet; the start creates it`);
  }
  steps.newFirstPassword();
  await steps.start(prepared);
}
