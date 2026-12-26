// The way on the host to clear the limits on signing in (issue #296; ADR-0017): a restart of the
// app-api alone, whose memory holds the counts, for a user or an admin whom the counts keep out.
// It is apart from scripts/stack.mjs, which gives the steps, so that a unit test runs it with
// stand-ins. `docker restart` starts the container that is there: nothing is built, and its
// settings and secrets stay as they are. No file under .cache/ is read but the exported root of a
// hosted stack's CA, for the wait: the limits are cleared without it too, but whether the app-api
// serves again is then not checked.
//
// As the settings stay, a break-glass that is still on would run again: at every start with it the
// app-api sets the first admin's password from the file and ends the admin's sessions. The command
// therefore asks the container first, and refuses while it is on.

import { updateCommand } from './secret-file.mjs';

/** The break-glass's setting of the app-api, and the values that turn it on (its config.ts). */
export const ADMIN_RESET = 'WEBARCHI_BOOTSTRAP_ADMIN_RESET';
const ON = ['true', '1', 'yes'];

/**
 * @typedef {{ status: number | null, error?: Error }} Outcome of a call of docker
 */

/** @param {Outcome} outcome */
const failureOf = ({ status, error }) => error?.message ?? `exit code ${status}`;

/**
 * Restarts the stack's app-api and waits until it serves again. Throws when it does not run, when
 * its break-glass is on or cannot be read, when Docker cannot restart it, or when it does not come
 * back or cannot be asked.
 * @param {object} steps
 * @param {string} steps.stackName
 * @param {() => string | null} steps.container the running app-api's container
 * @param {(container: string, name: string) => Outcome & { stdout: string }} steps.setting reads a
 *   variable of the container's environment, empty when it is not set
 * @param {(container: string) => Outcome} steps.restart
 * @param {() => Promise<import('./app-api-readiness.mjs').Readiness | { unchecked: string }>}
 *   steps.ready waits for it, or says why that cannot be done
 * @param {(line: string) => void} [steps.log]
 */
export async function clearSignInLimits({
  stackName,
  container,
  setting,
  restart,
  ready,
  log = console.log,
}) {
  const running = container();
  if (running === null) {
    throw new Error(
      `${stackName}: the app-api does not run, so it keeps no counts. Nothing has been changed.`,
    );
  }
  const reset = setting(running, ADMIN_RESET);
  if (reset.status !== 0) {
    throw new Error(
      `${stackName}: whether the break-glass (${ADMIN_RESET}) is still on could not be read from ` +
        `the app-api's container (${failureOf(reset)}). Nothing has been changed. Try again; if ` +
        `the break-glass is on, ${updateCommand(stackName)} without the variable starts the ` +
        'app-api without it, which clears the limits too.',
    );
  }
  if (ON.includes(reset.stdout.trim().toLowerCase())) {
    throw new Error(
      `${stackName}: the break-glass (${ADMIN_RESET}) is still on in the app-api's container, so a ` +
        "restart would set the first admin's password from the file again and end the admin's " +
        `sessions. Nothing has been changed. Run ${updateCommand(stackName)} without the ` +
        'variable: it starts the app-api without the break-glass, which clears the limits too.',
    );
  }
  log(`${stackName}: restarting the app-api, whose memory holds the limits on signing in ...`);
  const restarted = restart(running);
  if (restarted.status !== 0) {
    throw new Error(
      `${stackName}: docker restart failed (${failureOf(restarted)}); the limits may still hold.`,
    );
  }
  const readiness = await ready();
  if ('unchecked' in readiness) {
    throw new Error(
      `${stackName}: the app-api was restarted, which cleared the limits, but whether it serves ` +
        `again could not be checked: ${readiness.unchecked}`,
    );
  }
  if (!readiness.ok) {
    throw new Error(
      `${stackName}: the app-api was restarted, which cleared the limits, but it does not serve ` +
        `yet: ${readiness.status}${readiness.detail ? ` (${readiness.detail})` : ''}`,
    );
  }
  log(
    `${stackName}: the limits on signing in are cleared, and the app-api serves again ` +
      `(${Math.round(readiness.waitedMs / 1000)} s). Everyone who is signed in stays so. A ` +
      'one-time code mailed before no longer works, so ask for another; and whoever waits for an ' +
      'admin to link a sign-in through the provider signs in that way once more.',
  );
}
