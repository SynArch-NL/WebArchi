// The generated secrets of a stack as scripts/stack.mjs hands them to Compose, by the kind of the
// call (issue #321): which calls write a secret, which refuse a lost one, and which read none. It
// is apart from scripts/stack.mjs so that a unit test runs it with a temporary folder and a
// stand-in for Docker's answer; scripts/lib/stack-command.test.mjs runs the script itself.
//
//   start   `up` and `update`: a secret that the stack has neither the file nor the volume of is
//           generated, a lost one is refused or, with `--new-secret <name>`, written anew. Nothing
//           is written here: `write` runs once every refusal that comes before the stack changes
//           has passed (startVariables below), so that a start that stops before it has changed
//           anything has written no file either. The files are written before the CA starts, as
//           its volume must never exist without its password on file; the check of the pin of the
//           CA's root needs the running CA and so comes after the write.
//   check   before a reset removes anything: refuses what the start after it would refuse, and
//           writes nothing. With `keepsCa` (the demo's reset, which keeps the CA's volume) a lost
//           pin of the CA's root is refused here too, which a start refuses only once its CA runs.
//   read    `certificate`, which reads the stack: refuses a lost file as a start does, and writes
//           nothing.
//   halt    `stop`, `down` and `destroy`: they stop or remove what is there and use no secret's
//           value, so this kind reads no file of the stack at all (no generated file, no pin, no
//           setting or credential, no state of HealthyData's sync), asks Docker for no volume, and
//           refuses nothing: a stack whose files are lost or damaged can still be stopped and
//           removed. Apart from it, the preview's `down` and `destroy` read the note of an update
//           with --profile that did not finish and the kept profile, which never stops them
//           (scripts/lib/install-profile.mjs, issue #401). Compose refuses a compose file while a variable that the file requires
//           (written `${NAME:?...}`) has no value, so each of those gets a placeholder that no
//           container takes (haltVariables below; scripts/lib/stack-secrets.test.mjs holds them
//           against the compose files). The Compose secrets (the CA's password, the session key,
//           the first admin's password) need no variable for these actions and get none.
//
// The smoke stack's values are fixed and documented, whatever the kind.

import {
  SMOKE_OIDC_CLIENT_SECRET,
  bootstrapAdminPassword,
  sessionKey,
} from './app-api-secrets.mjs';
import { DEFAULT_CONTAINER_LIMITS } from './container-limits.mjs';
import { postgresPassword } from './healthydata-database.mjs';
import { hostedStack, isHostedStack } from './hosted-stacks.mjs';
import { caProvisionerPassword, lostPinProblem } from './pki.mjs';
import { PREVIEW_WEB_VARIABLES } from './preview-web.mjs';
import { NO_PREVIEW_WEB_NAME } from './preview-settings.mjs';
import { noWebName } from './production-settings.mjs';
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
  /** @type {(() => void)[]} */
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
  /** @type {Record<string, string>} */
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
      const problem = lostPinProblem({
        cacheDir,
        stackName,
        ...(volumePresence === undefined ? {} : { volumePresence }),
      });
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

/**
 * The HealthyData revision that a compose file gets when no sync has said it: the image of a stack
 * is then tagged `unknown`, and an action that starts nothing uses it.
 */
export const UNKNOWN_HEALTHYDATA_REVISION = 'unknown';

/**
 * The environment of `stop`, `down` and `destroy`: the caller's own, and over it the values below,
 * so that a variable left set in the caller's shell does not change what these actions hand to
 * Compose, as the values read from the files did not let it before.
 * @param {string} stackName
 * @param {Record<string, string | undefined>} env the caller's environment
 * @returns {Record<string, string | undefined>}
 */
export function haltEnvironment(stackName, env) {
  return { ...env, ...haltVariables(stackName) };
}

/**
 * Every compose variable that `stop`, `down` and `destroy` hand to Compose beside the caller's own
 * environment (`haltEnvironment` above joins the two), read from no file (this file's header,
 * `halt`): a value for each variable that the stack's compose file requires, which Compose asks
 * for whatever the command, and nothing that a container could take for a setting or a secret.
 * The smoke stack gets its fixed, documented values, as for every other action.
 * @param {string} stackName
 * @returns {Record<string, string>}
 */
export function haltVariables(stackName) {
  const common = {
    HEALTHYDATA_REVISION: UNKNOWN_HEALTHYDATA_REVISION,
    // Compose reads the limits of the containers for these actions too, and refuses one that is none.
    ...DEFAULT_CONTAINER_LIMITS,
    // No file is read for it: the cache folder is not used by this kind.
    ...generatedSecretsEnv({ cacheDir: '', stackName, kind: 'halt' }).values,
  };
  if (stackName === 'test') {
    return { ...common, WEBARCHI_OIDC_CLIENT_SECRET: SMOKE_OIDC_CLIENT_SECRET };
  }
  if (isHostedStack(stackName)) {
    return { ...common, [hostedStack(stackName).webNameVariable]: noWebName(stackName) };
  }
  return {
    ...common,
    [PREVIEW_WEB_VARIABLES.name]: NO_PREVIEW_WEB_NAME,
    [PREVIEW_WEB_VARIABLES.email]: UNUSED_SECRET_PLACEHOLDER,
  };
}

/**
 * The variables of a start, in the order that keeps a stopped start from writing a secret: the
 * variables are read (which refuses a lost file, a setting or a credential), then `refuse` runs
 * every other refusal that comes before the stack changes, with those variables, and only then are
 * the secrets of a first start, and a lost one asked for with `--new-secret`, written. The caller
 * starts the stack after it, the CA first.
 * @template {Record<string, string | undefined>} E
 * @param {{ variables: () => { env: E, write: () => void }, refuse: (env: E) => void }} steps
 * @returns {E}
 */
export function startVariables({ variables, refuse }) {
  const { env, write } = variables();
  refuse(env);
  write();
  return env;
}
