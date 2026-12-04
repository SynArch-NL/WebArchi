// The generated secrets of a stack as scripts/stack.mjs hands them to Compose, by the kind of the
// call (issue #321): which calls write a secret, which refuse a lost one, and which read none. It
// is apart from scripts/stack.mjs so that a unit test runs it with a temporary folder and a
// stand-in for Docker's answer; scripts/lib/stack-command.test.mjs runs the script itself.
//
//   start   `up` and `update`: a secret that the stack has neither the file nor the volume of is
//           generated, a lost one is refused or, with `--new-secret <name>`, written anew. Nothing
//           is written here: the caller runs `write` once every other refusal of the action has
//           passed, so that a stopped start has changed no file.
//   check   before a reset removes anything: refuses what the start after it would refuse, and
//           writes nothing. With `keepsCa` (the demo's reset, which keeps the CA's volume) a lost
//           pin of the CA's root is refused here too, which a start refuses only once its CA runs.
//   read    `certificate`, which reads the stack: refuses a lost file as a start does, and writes
//           nothing.
//   halt    `stop`, `down` and `destroy`: they stop or remove what is there and use no secret's
//           value, so they read no generated file, ask Docker for no volume, and refuse nothing: a
//           stack with a lost file can still be stopped and removed. Compose needs one variable to
//           read the compose file for them, PostgreSQL's password, which the file requires
//           (`${WEBARCHI_POSTGRES_PASSWORD:?}`); it gets the placeholder. The three Compose secrets
//           (the CA's password, the session key, the first admin's password) need no variable for
//           these actions and get none.
//
// The smoke stack's values are fixed and documented, whatever the kind.

import { bootstrapAdminPassword, sessionKey } from './app-api-secrets.mjs';
import { postgresPassword } from './healthydata-database.mjs';
import { caProvisionerPassword, lostPinProblem } from './pki.mjs';
import { NEW_SECRET_FLAG, UNUSED_SECRET_PLACEHOLDER } from './secret-file.mjs';

/** The kinds of a call for a stack's generated secrets (this file's header). */
export const SECRET_KINDS = Object.freeze(['start', 'check', 'read', 'halt']);

/**
 * The compose variables of a stack's generated secrets, and the write of the ones that a start
 * generated or was asked to write anew.
 *
 * Every refusal of the four secrets (and of the pin, with `keepsCa`) is collected before the
 * function throws, so that one message names every lost file; `write` writes the files of a
 * `start` and is empty for every other kind.
 * @param {{ cacheDir: string, stackName: string, kind: 'start' | 'check' | 'read' | 'halt',
 *   newSecrets?: readonly string[], keepsCa?: boolean,
 *   volumePresence?: (volume: string) => 'present' | 'absent' }} options
 * @returns {{ values: Record<string, string>, write: () => void }}
 */
export function generatedSecretsEnv({
  cacheDir,
  stackName,
  kind,
  newSecrets = [],
  keepsCa = false,
  volumePresence,
}) {
  if (!SECRET_KINDS.includes(kind)) {
    throw new Error(`The secrets of ${stackName} were asked for without a kind of action`);
  }
  if (newSecrets.length > 0 && (kind !== 'start' || stackName === 'test')) {
    throw new Error(
      `${NEW_SECRET_FLAG} writes a lost secret anew at a start of the preview, the production ` +
        'stack or the demo only. Nothing has been changed.',
    );
  }
  if (kind === 'halt' && stackName !== 'test') {
    return {
      values: { WEBARCHI_POSTGRES_PASSWORD: UNUSED_SECRET_PLACEHOLDER },
      write: () => {},
    };
  }
  const generate = kind === 'start';
  const pending = [];
  const shared = { cacheDir, stackName, generate, volumePresence, pending };
  const makers = {
    WEBARCHI_CA_PROVISIONER_PASSWORD: () => caProvisionerPassword(shared),
    WEBARCHI_POSTGRES_PASSWORD: () =>
      postgresPassword({ ...shared, renew: newSecrets.includes('postgres-password') }),
    WEBARCHI_SESSION_KEY: () =>
      sessionKey({ ...shared, renew: newSecrets.includes('session-key') }),
    WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD: () =>
      bootstrapAdminPassword({ ...shared, renew: newSecrets.includes('admin-password') }),
  };
  const values = {};
  const problems = [];
  for (const [variable, make] of Object.entries(makers)) {
    try {
      values[variable] = make();
      // The second line behind `generate`: no start hands the placeholder to a stack as a secret.
      if (generate && stackName !== 'test' && values[variable] === UNUSED_SECRET_PLACEHOLDER) {
        throw new Error(
          `${variable} of ${stackName} would be the placeholder of an action that starts ` +
            'nothing: its file holds that text, which is no secret. Nothing has been changed.',
        );
      }
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (keepsCa && kind === 'check' && stackName !== 'test') {
    try {
      const problem = lostPinProblem({ cacheDir, stackName, volumePresence });
      if (problem !== null) {
        problems.push(problem);
      }
    } catch (error) {
      problems.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (problems.length > 0) {
    // Each once: a Docker that cannot say whether a volume is there answers every question alike.
    throw new Error([...new Set(problems)].join('\n'));
  }
  return {
    values,
    write: () => {
      for (const write of pending.splice(0)) {
        write();
      }
    },
  };
}
