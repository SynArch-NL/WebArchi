// The way on the host to clear the limits on signing in (issue #296; ADR-0017): a restart of the
// app-api alone, whose memory holds the counts, for a user or an admin whom the counts keep out.
// It is apart from scripts/stack.mjs, which gives the steps, so that a unit test runs it with
// stand-ins. `docker restart` starts the container that is there: nothing is built, no file of the
// stack is read, and its settings and secrets stay as they are, so that it also works while a file
// under .cache/ is lost.

/**
 * Restarts the stack's app-api and waits until it serves again. Throws when it does not run, when
 * Docker cannot restart it, or when it does not come back.
 * @param {object} steps
 * @param {string} steps.stackName
 * @param {() => string | null} steps.container the running app-api's container
 * @param {(container: string) => { status: number | null, error?: Error }} steps.restart
 * @param {() => Promise<import('./app-api-readiness.mjs').Readiness>} steps.ready waits for it
 * @param {(line: string) => void} [steps.log]
 */
export async function clearSignInLimits({
  stackName,
  container,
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
  log(`${stackName}: restarting the app-api, whose memory holds the limits on signing in ...`);
  const { status, error } = restart(running);
  if (status !== 0) {
    throw new Error(
      `${stackName}: docker restart failed (${error?.message ?? `exit code ${status}`}); the ` +
        'limits may still hold.',
    );
  }
  const readiness = await ready();
  if (!readiness.ok) {
    throw new Error(
      `${stackName}: the app-api was restarted, which cleared the limits, but it does not serve ` +
        `yet: ${readiness.status}${readiness.detail ? ` (${readiness.detail})` : ''}`,
    );
  }
  log(
    `${stackName}: the limits on signing in are cleared, and the app-api serves again ` +
      `(${Math.round(readiness.waitedMs / 1000)} s). Everyone who is signed in stays so; a ` +
      'one-time code mailed before no longer works, so ask for another.',
  );
}
