// Manages the two local Docker stacks, the production stack, and the demo beside it
// (docs/development-agreements.md §10).
//
//   node scripts/stack.mjs preview <up|update|stop|down|destroy|reset> [--profile empty|demo] [--confirm]
//   node scripts/stack.mjs preview certificate
//   node scripts/stack.mjs test    <up|down|certificate>
//   node scripts/stack.mjs production <up|update> [--allow-unmerged]
//   node scripts/stack.mjs production <stop|status|backup>
//   node scripts/stack.mjs demo <up|update|reset> [--allow-unmerged]
//   node scripts/stack.mjs demo <stop|status>
//   node scripts/stack.mjs <preview|test|production|demo> clear-limits
//   `up` and `update` of the preview, production and the demo also take --new-secret <name>.
//
// `up` and `update` are one action under two names, kept as the package scripts and the documents
// use both: either starts a stack that is not there and updates one that is. They first move
// HealthyData to origin/main and verify it afterwards.
// The stack `test` is the smoke stack: the command and its package scripts say `test`
// (`stack:test:*`), its Compose project, its folders under .cache/pki and the documents `smoke`.
// `destroy` and `reset` delete preview data and require --confirm.
// `up`, `update`, `reset`, `down` and `destroy` need the stack lock, so they run in a session:
// pnpm stack:session <command> (scripts/stack-lock.sh; docs/testing.md, "CI").
// A secret that this script generates for the preview, production or the demo (the CA's
// provisioner password, PostgreSQL's bootstrap password, the session key, the first admin's
// password) is written at the stack's first start and never anew while the stack has the volume
// that depends on it: every action that starts, changes or reads the stack then stops and names
// the missing file (issue #321; scripts/lib/secret-file.mjs). `stop`, `down` and `destroy` read no
// file of the stack at all and go on, so that such a stack can still be stopped and removed
// (scripts/lib/stack-secrets.mjs). `--new-secret <name>` writes a lost session-key, admin-password
// or postgres-password anew, deliberately, once every refusal that comes before the stack changes
// has passed and before the CA starts; the check of the pin of the CA's root, which needs the
// running CA, comes after that write. The CA's password is taken from the CA's volume instead, and
// a lost pin of its root is written by hand (infra/docker/README.md, "A lost file of a stack").
// `--profile` chooses the install variant of the preview (scripts/lib/install-profile.mjs): the
// preview keeps it for later updates, also after an update that failed or was interrupted once its
// installer started with it, which the update notes before it starts and settles after, or the
// next action settles (issue #401); an update that finds it lost while the preview has its data
// stops (issue #370); the smoke stack always installs `demo`.
// `up` starts the stack's CA first, checks its root against the fingerprint the preview pinned
// (scripts/lib/pki.mjs), and exports the root to .cache/pki/<preview|smoke>/root_ca.crt; once the
// stack runs, it exports the test scripts' client certificate there too (webarchi-smoke.crt and
// .key, from the sidecar smoke-cert); `certificate` takes that copy again from the running stack,
// which the scripts also do by themselves once it is due (scripts/lib/scripts-certificate.mjs).
// WEBARCHI_HEALTHYDATA_REF=<branch> lets the smoke stack follow a HealthyData branch other than
// main, for a readiness run (scripts/lib/healthydata.mjs); the preview refuses it.
// Trilibre's clients (ADR-0015, scripts/lib/healthydata-clients.mjs) authenticate by their
// sidecars' client certificates alone since W5d; both compose files carry their AUTH_CLIENTS, which
// holds no secret, and nothing here generates or passes on a client secret any more.
// PostgreSQL's bootstrap superuser gets its password from here (W6): fixed in the smoke stack,
// generated once into .cache/preview-postgres-password for the preview.
// The web serves over TLS (ADR-0016): the smoke stack's from the stack's CA, the preview's from
// Let's Encrypt through its ACME sidecar, whose deSEC token and account e-mail the user keeps in
// .cache/preview-dns-credentials (scripts/lib/preview-web.mjs); a preview start refuses without it.
// The production stack (issue #137; scripts/lib/production.mjs) runs on a host of its own behind a
// reverse proxy: it needs no stack lock there (it takes it where STACK_LOCK_DIR is set, on a
// development machine), always installs `empty`, builds a clean checkout of
// origin/main only (--allow-unmerged: a test run of the stack), and has no down, destroy or reset;
// `status` is its health check, with an exit code, which `up` and `update` run last, and `backup`
// writes a dump of its database. Its settings and secrets are .cache/production-* files.
// The demo stack (issue #286) is built as production and runs beside it on its host, behind the
// same reverse proxy, on a port, subnets and .cache/demo-* files of its own
// (scripts/lib/hosted-stacks.mjs): with the same checkout rules, lock and health check, but always
// with the profile `demo`, without a backup, and with a `reset` that needs no --confirm and returns
// OneDB to a fresh installation (resetDemo below).
// `clear-limits` clears the limits on signing in, which the app-api keeps in its memory, by
// restarting the app-api alone (issue #296; scripts/lib/clear-limits.mjs): it builds nothing, reads
// no file of the stack but the root of a hosted one's CA, and takes no stack lock. It refuses while
// the break-glass (WEBARCHI_BOOTSTRAP_ADMIN_RESET) is on, which a restart would run again.

import { spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join, relative } from 'node:path';

import { waitForMetamodel } from './lib/app-api-readiness.mjs';
import {
  SMOKE_ADMIN_EMAIL,
  SMOKE_OIDC_CLIENT_SECRET,
  adminPasswordFile,
  bootstrapAdminPassword,
} from './lib/app-api-secrets.mjs';
import { clearSignInLimits } from './lib/clear-limits.mjs';
import { DEFAULT_CONTAINER_LIMITS } from './lib/container-limits.mjs';
import { inspectVolume, resetDemo as resetDemoInOrder } from './lib/demo-reset.mjs';
import {
  chooseProfile,
  forgetPending,
  keepProfile,
  notePending,
  settleEarlierPending,
  settleFailedStart,
  settlePending,
} from './lib/install-profile.mjs';
import {
  CACHE_DIR,
  CACHE_DIR_VARIABLE,
  HEALTHYDATA_BRANCH,
  HEALTHYDATA_DIR,
  HEALTHYDATA_REF_VARIABLE,
  REPO_ROOT,
  STACKS,
  checkStack,
  git,
  healthyDataBranch,
  readSyncState,
  requestedHealthyDataBranch,
  runningRevision,
  serviceContainer,
  syncHealthyData,
} from './lib/healthydata.mjs';
import { SCRIPTS_CLIENT_ID } from './lib/healthydata-clients.mjs';
import { compareCopies, describeDifferences } from './lib/healthydata-copies.mjs';
import { missingRoleFiles, postgresDataVolume } from './lib/healthydata-database.mjs';
import {
  CA_ROOT_PATH,
  caDataVolume,
  compareFingerprints,
  exportRoot,
  forgetCa,
  keptPinProblem,
  pinFingerprint,
  readPinnedFingerprint,
  rootFingerprint,
} from './lib/pki.mjs';
import { previewMailEnv } from './lib/preview-mail.mjs';
import { previewSettings } from './lib/preview-settings.mjs';
import { previewWebEnv } from './lib/preview-web.mjs';
import { hostedStack, isHostedStack } from './lib/hosted-stacks.mjs';
import {
  ALLOW_UNMERGED_FLAG,
  BACKUP_DIR_VARIABLE,
  backupDirectory,
  checkoutProblem,
  defaultBackupDirectory,
  hostedStatus,
  hostedWeb,
  readHostedRoot,
  runningWebArchiRevision,
  webFetch,
  writeBackup,
} from './lib/production.mjs';
import { productionSettings } from './lib/production-settings.mjs';
import { NEW_SECRET_FLAG, newSecretFlags } from './lib/secret-file.mjs';
import { noteSmokeStart, requireStackLock, requireStackLockWhereSet } from './lib/stack-lock.mjs';
import {
  UNKNOWN_HEALTHYDATA_REVISION,
  generatedSecretsEnv,
  haltEnvironment,
  startVariables,
} from './lib/stack-secrets.mjs';
import { SCRIPTS_SIDECAR, exportScriptsCertificate } from './lib/scripts-certificate.mjs';
import { NO_WEB_EDGE_SETTINGS, webEdgeEnv } from './lib/web-edge-settings.mjs';

// The production stack has no down, destroy or reset: no script removes its data (issue #137). The
// demo has a reset, which keeps its CA, and no backup, down or destroy (issue #286).
const ACTIONS = {
  preview: ['up', 'update', 'stop', 'down', 'destroy', 'reset', 'certificate', 'clear-limits'],
  test: ['up', 'down', 'certificate', 'clear-limits'],
  production: ['up', 'update', 'stop', 'status', 'backup', 'clear-limits'],
  demo: ['up', 'update', 'stop', 'status', 'reset', 'clear-limits'],
};

const [stackName, action, ...flags] = process.argv.slice(2);
if (!stackName || !(stackName in ACTIONS) || !ACTIONS[stackName].includes(action)) {
  console.error(
    'Usage: node scripts/stack.mjs preview <up|update|stop|down|destroy|reset> ' +
      '[--profile empty|demo] [--confirm]',
  );
  console.error('       node scripts/stack.mjs preview certificate');
  console.error('       node scripts/stack.mjs test <up|down|certificate>');
  console.error(`       node scripts/stack.mjs production <up|update> [${ALLOW_UNMERGED_FLAG}]`);
  console.error('       node scripts/stack.mjs production <stop|status|backup>');
  console.error(`       node scripts/stack.mjs demo <up|update|reset> [${ALLOW_UNMERGED_FLAG}]`);
  console.error('       node scripts/stack.mjs demo <stop|status>');
  console.error('       node scripts/stack.mjs <preview|test|production|demo> clear-limits');
  console.error(
    `       up and update of preview, production and demo also take ${NEW_SECRET_FLAG} <name>`,
  );
  process.exit(2);
}

const stack = STACKS[stackName];
const confirmed = flags.includes('--confirm');
/** The production stack and the demo: behind the reverse proxy on their host (ADR-0018). */
const hosted = isHostedStack(stackName);
/** The stacks that pin their CA's root and keep their secrets in generated files. */
const persistent = stackName === 'preview' || hosted;
/** The lost generated secrets that this action was asked to write anew (--new-secret), set below. */
let newSecrets = [];

function webarchiRevision() {
  const revision = git(['rev-parse', '--short', 'HEAD']);
  const dirty = git(['status', '--porcelain', '--untracked-files=no']) !== '';
  return dirty ? `${revision}-dirty` : revision;
}

/**
 * The variables of a compose file, and the write of the secrets that a start generated. `kind` says
 * what the call is for (scripts/lib/stack-secrets.mjs), and has no default:
 *
 *   - `start`: the action starts the stack, so a secret that the preview, the production stack or
 *     the demo does not have yet is generated, at its first start, and a lost one asked for with
 *     --new-secret is written anew; the settings and credentials of a start are required. The files
 *     are written by `write`, which the start runs once every refusal that comes before the stack
 *     changes has passed (`startVariables`).
 *   - `check`: refuses as a start would, and writes nothing (before a reset removes anything).
 *     `keepsCa`: the reset keeps the CA's volume, so a lost pin of its root is refused too.
 *   - `read`: the action reads the stack; a lost generated secret stops it, nothing else is required.
 *
 * `stop`, `down` and `destroy` do not come here: they read no secret, setting or credential
 * ({@link haltEnv}); of the preview, `down` and `destroy` read only the note of an update with
 * --profile that did not finish, and the kept profile, which settling the note may write, as
 * `down` may write the note again ({@link settleBeforeDown}).
 *
 * Whatever the kind, a generated secret that is missing while the stack has the volume
 * that depends on it stops the action here, before anything changes (issue #321). The generated
 * secrets come first, so that a lost file is named before a setting that is missing with it.
 * @returns {{ env: Record<string, string | undefined>, write: () => void }}
 */
function composeVariables(state, profile, kind, { keepsCa = false } = {}) {
  if (kind === 'halt') {
    throw new Error('An action that stops or removes the stack reads no file: haltEnv');
  }
  const secrets = generatedSecretsEnv({
    cacheDir: CACHE_DIR,
    stackName,
    kind,
    newSecrets,
    keepsCa,
  });
  const required = kind === 'start' || kind === 'check';
  // The preview's own settings (its DNS name, the proxies in front of its web, and its web's edge),
  // outside Git, read once per action; those of the production stack and the demo (their public
  // name and their web's edge) likewise.
  const settings =
    stackName === 'preview' ? previewSettings({ cacheDir: CACHE_DIR, required }) : undefined;
  const hostedSettings = hosted
    ? productionSettings({ cacheDir: CACHE_DIR, required, stackName })
    : undefined;
  const env = {
    ...process.env,
    ...(profile === undefined ? {} : { WEBARCHI_INSTALL_PROFILE: profile }),
    HEALTHYDATA_REVISION: state?.revision ?? UNKNOWN_HEALTHYDATA_REVISION,
    WEBARCHI_REVISION: webarchiRevision(),
    // The CA's provisioner password and PostgreSQL's bootstrap password; and the app-api's end
    // users (ADR-0016): the key of the session tokens and the first admin's password. Fixed for
    // the smoke stack, generated once for the preview, the production stack and the demo
    // (scripts/lib/stack-secrets.mjs).
    ...secrets.values,
    // The smoke stack's mock provider (iteration 20b, workset O3): the app-api's client secret at
    // it, fixed and documented, a Compose secret of the smoke stack's compose file alone; the
    // preview's provider comes with its credentials file (workset O5).
    ...(stackName === 'test' ? { WEBARCHI_OIDC_CLIENT_SECRET: SMOKE_OIDC_CLIENT_SECRET } : {}),
    // The sidecars of the preview, the production stack and the demo check the CA's root against
    // the pinned fingerprint as well as against the one ca-fingerprint hands on; the smoke stack
    // pins none.
    WEBARCHI_CA_FINGERPRINT: persistent ? (readPinnedFingerprint(CACHE_DIR, stackName) ?? '') : '',
    // The preview's web: its DNS name and its ACME sidecar's credentials, required to start it.
    ...(settings === undefined
      ? {}
      : previewWebEnv({ cacheDir: CACHE_DIR, required, webName: settings.webName })),
    ...(settings === undefined ? {} : { WEBARCHI_WEB_TRUSTED_PROXY: settings.trustedProxy }),
    // The sites that may show the web in a frame, and the rate of its session routes (#303); the
    // smoke stack has its own site in its compose file, and the web's default rate.
    ...webEdgeEnv(settings ?? hostedSettings ?? NO_WEB_EDGE_SETTINGS),
    // What a container may take (#319); the smoke stack always runs with the compose file's defaults.
    ...((settings ?? hostedSettings)?.limits ?? DEFAULT_CONTAINER_LIMITS),
    // The public name of the production stack or the demo, for the web's HSTS header.
    ...(hostedSettings === undefined
      ? {}
      : { [hostedStack(stackName).webNameVariable]: hostedSettings.webName }),
    // The mail and the first admin's address (ADR-0017) of the preview, the production stack or the
    // demo, required to start it since the e-mail address is the login; the relay is optional.
    ...(persistent
      ? previewMailEnv({
          cacheDir: CACHE_DIR,
          webName: settings?.webName ?? hostedSettings?.webName ?? '',
          required,
          stackName,
        })
      : {}),
  };
  return { env, write: secrets.write };
}

/**
 * The variables of a compose file for a call that writes nothing ({@link composeVariables}); a
 * start takes its variables with their write, in `up`.
 */
function composeEnv(state, profile, kind, options) {
  if (kind === 'start') {
    throw new Error('A start takes its variables with the write of its secrets');
  }
  return composeVariables(state, profile, kind, options).env;
}

/**
 * The environment of `stop`, `down` and `destroy`, which stop or remove what is there: the caller's
 * own, and a value read from no file for every variable that the stack's compose file requires
 * (scripts/lib/stack-secrets.mjs, `halt`). No generated file, pin, setting, credential or state of
 * HealthyData's sync is read, so that a stack whose files are lost or damaged can still be stopped
 * and removed.
 */
function haltEnv() {
  return haltEnvironment(stackName, process.env);
}

function composeArgs(args) {
  return ['compose', '--project-name', stack.project, '--file', stack.composeFile, ...args];
}

function compose(args, env) {
  const result = spawnSync('docker', composeArgs(args), { stdio: 'inherit', env });
  if (result.status !== 0) {
    throw new Error(`docker compose ${args.join(' ')} failed with exit code ${result.status}`);
  }
}

/** Runs a compose command and returns its standard output. */
function composeOutput(args, env) {
  const result = spawnSync('docker', composeArgs(args), {
    stdio: ['ignore', 'pipe', 'inherit'],
    encoding: 'utf8',
    env,
  });
  if (result.status !== 0) {
    throw new Error(`docker compose ${args.join(' ')} failed with exit code ${result.status}`);
  }
  return result.stdout;
}

/**
 * Starts the stack's CA alone and checks its root before any sidecar trusts it: the preview's, the
 * production stack's and the demo's against the pinned fingerprint (pinned at the CA's first
 * start), so that a replaced CA stops the update before anything else changes. A CA whose volume was
 * there before this start is no first start: without a pin it stops as well, instead of pinning
 * whatever answers (issue #321). Exports the root for the scripts on this machine (and the reverse
 * proxy in front of the production stack and the demo), as an operator hands a root certificate on,
 * and returns its fingerprint.
 */
function startCa(env, build = '--build') {
  const established = persistent && inspectVolume(caDataVolume(stackName)) === 'present';
  // --build: the CA's image is WebArchi's own (infra/docker/ca.Dockerfile) since W5c, so that a
  // changed entrypoint takes effect here, before the sidecars, and not in the middle of the update.
  compose(['up', build, '--detach', '--wait', 'ca'], env);
  const pem = composeOutput(['exec', '-T', 'ca', 'cat', CA_ROOT_PATH], env);
  const fingerprint = rootFingerprint(pem);
  if (persistent) {
    const check = compareFingerprints({
      stack: stackName,
      pinned: readPinnedFingerprint(CACHE_DIR, stackName),
      actual: fingerprint,
      established,
    });
    if (!check.ok) {
      throw new Error(check.message);
    }
    console.log(check.message);
    if (check.pin) {
      pinFingerprint(CACHE_DIR, fingerprint, stackName);
    }
  }
  const rootFile = exportRoot({ cacheDir: CACHE_DIR, stackName, pem, fingerprint });
  console.log(`${stackName}: the CA's root is exported to ${relative(REPO_ROOT, rootFile)}`);
  return fingerprint;
}

/**
 * Copies the test scripts' client certificate and key out of their host group (`smoke-cert`) to
 * .cache/pki/<preview|smoke>/, as an operator copies a certificate, for the scripts on this
 * machine (plan W5). The sidecar renews the certificate in its volume; the scripts take the copy
 * again once it is past that renewal (scripts/lib/scripts-certificate.mjs), and `certificate` does
 * on demand, as for an app-api of `pnpm dev` that presents it.
 */
function exportScriptsCertificateOf(env) {
  const read = (_stackName, path) =>
    composeOutput(['exec', '-T', SCRIPTS_SIDECAR, 'cat', path], env);
  const files = exportScriptsCertificate({ cacheDir: CACHE_DIR, stackName, read });
  console.log(
    `${stackName}: the client certificate of ${SCRIPTS_CLIENT_ID} (valid until ` +
      `${files.validTo}) is exported to ${relative(REPO_ROOT, files.certFile)}`,
  );
}

/**
 * Refuses a checkout that the production stack or the demo may not be built from (a change that is
 * not committed, or a commit outside origin/main without --allow-unmerged), before anything changes.
 */
function requireBuildableCheckout() {
  const problem = checkoutProblem({ allowUnmerged: flags.includes(ALLOW_UNMERGED_FLAG) });
  if (problem !== null) {
    throw new Error(`${stackName}: ${problem}`);
  }
}

/**
 * Refuses a start while a shell script copied from HealthyData (infra/docker/pki) differs from the
 * HealthyData that was just synced: the stack's own images would run another script than the
 * HealthyData they are built beside (#320). A readiness run against another branch than main only
 * warns: it tests that branch, with the copies of main.
 * @param {{ branch: string, revision: string }} state
 */
function requireCurrentCopies(state) {
  const problem = describeDifferences(
    compareCopies({ repoRoot: REPO_ROOT, healthyDataDir: HEALTHYDATA_DIR }),
    state,
  );
  if (problem === null) {
    return;
  }
  if (state.branch !== HEALTHYDATA_BRANCH) {
    console.warn(`${stackName}: warning: ${problem}`);
    return;
  }
  throw new Error(`${stackName}: ${problem} No container has been changed.`);
}

/**
 * What a start checks and fetches before it changes any container: the profile, the checkout of
 * the production stack or the demo (whose vetted revision the start compares after its build), and
 * HealthyData at the branch the stack follows, with its role files and the shell scripts that are
 * copies of its own.
 * @returns {{ profile: string, source: string, branch: string, state: object, revision?: string }}
 */
function prepareStart() {
  // What an earlier update with --profile noted and did not settle (issue #401).
  settleEarlierPending({ cacheDir: CACHE_DIR, stackName, flags });
  const { profile, source } = chooseProfile({ cacheDir: CACHE_DIR, stackName, flags });
  console.log(`${stackName}: install profile ${profile} (${source})`);
  let revision;
  if (hosted) {
    requireBuildableCheckout();
    revision = webarchiRevision();
    console.log(`${stackName}: builds WebArchi ${revision} from a clean checkout`);
  }
  const branch = healthyDataBranch(stackName);
  if (branch !== HEALTHYDATA_BRANCH) {
    console.warn(
      `${stackName}: HealthyData follows origin/${branch} (${HEALTHYDATA_REF_VARIABLE}), not ` +
        `${HEALTHYDATA_BRANCH}: a readiness run, whose results say nothing about WebArchi's main.`,
    );
  }
  const state = syncHealthyData({ branch });
  // PostgreSQL's init scripts run HealthyData's role files on a new volume (W6); a HealthyData
  // without its phase 2 has none, and initdb would fail with nothing but the container's log.
  const missingFiles = missingRoleFiles(join(HEALTHYDATA_DIR, 'sql'));
  if (missingFiles.length > 0) {
    throw new Error(
      `HealthyData origin/${branch} has no ${missingFiles.join(' and ')} (its phase 2, pull ` +
        "request #45), which PostgreSQL's init scripts run on a new volume (W6). No container " +
        'has been changed.',
    );
  }
  requireCurrentCopies(state);
  return { profile, source, branch, state, revision };
}

/**
 * Starts or updates the stack from a {@link prepareStart}, by default a new one. `built`: the images
 * were built from the vetted checkout already (the demo's reset, before it removed anything), so the
 * start takes them as they are (`--no-build`) instead of building the working tree again.
 */
async function up(prepared = prepareStart()) {
  const { profile, source, branch, state } = prepared;
  // The secrets of a first start, and a lost one asked for with --new-secret, get their files once
  // every refusal that comes before the stack changes has passed, and before the CA starts with
  // its password (scripts/lib/stack-secrets.mjs, `startVariables`).
  const env = startVariables({
    variables: () => composeVariables(state, profile, 'start'),
    refuse: (variables) => {
      // The checkout that the images are labelled and built with is still the vetted commit; a
      // change during HealthyData's sync is refused before any container changes.
      if (prepared.revision !== undefined && variables.WEBARCHI_REVISION !== prepared.revision) {
        throw new Error(
          `${stackName}: the checkout changed after it was checked (${prepared.revision} then, ` +
            `${variables.WEBARCHI_REVISION} now). Restore it and run the action again. No ` +
            'container has been changed.',
        );
      }
    },
  });
  // The default comes only without OneDB's volume (chooseProfile), so with no demo model that it
  // could remove: it is kept before the stack changes, so that a first start that fails after the
  // volume was made leaves no lost variant for the next one to stop at (issue #370).
  if (source === 'default') {
    keepProfile({ cacheDir: CACHE_DIR, stackName, profile });
  }
  // A profile asked for is noted with the installer's container as it is, before any container
  // changes, and settled after the start: kept once the installer started with it, as it may have
  // installed it (the demo model, which a plain update under the earlier profile would remove
  // again), also when the start fails after that; when the script is interrupted, the next action
  // settles it. What was noted is kept here too, for a `down` or `destroy` that settles the note
  // while this update runs (issue #401).
  const noted = notePending({ cacheDir: CACHE_DIR, stackName, profile, source });
  const build = prepared.built ? '--no-build' : '--build';
  if (stackName === 'test') {
    noteSmokeStart();
  }
  try {
    const fingerprint = startCa(env, build);
    if (persistent) {
      env.WEBARCHI_CA_FINGERPRINT = fingerprint;
    }
    compose(['up', build, '--detach', '--wait', '--remove-orphans'], env);
  } catch (error) {
    settleFailedStart({ cacheDir: CACHE_DIR, stackName, noted });
    throw error;
  }
  if (hosted) {
    // The commit that prepareStart vetted, which a reset's earlier build also had.
    requireUnchangedCheckout(prepared.revision ?? env.WEBARCHI_REVISION);
  }
  // The installation ran (compose fails otherwise), so its profile is kept from now on: a profile
  // asked for with --profile here, or when a failed or interrupted start is settled once its
  // installer started (issue #401), as an update that stopped before must not switch later ones;
  // the default of a first start was kept before the start already. A missing file then means a
  // lost one (issue #370).
  keepProfile({ cacheDir: CACHE_DIR, stackName, profile });
  forgetPending({ cacheDir: CACHE_DIR, stackName });
  // The production stack and the demo have no client for the scripts on their host.
  if (!hosted) {
    exportScriptsCertificateOf(env);
  }
  const check = checkStack(stackName);
  console.log(check.message);
  if (!check.ok) {
    throw new Error(`HealthyData does not run origin/${branch}`);
  }
  if (hosted) {
    await upHosted(env);
    return;
  }
  // The stack runs; report whether the app-api is ready. A metamodel problem leaves the web
  // service running with a degraded app-api, so it is a warning here, not a failure.
  const readiness = await waitForMetamodel(stack.appApiUrl, { fetch });
  if (readiness.ok) {
    console.log(
      `${stackName}: app-api loaded the metamodel (${Math.round(readiness.waitedMs / 1000)} s)`,
    );
    console.log(
      stackName === 'preview'
        ? `${stackName}: the web is at https://${env.WEBARCHI_PREVIEW_WEB_NAME}:5273 (its ACME ` +
            'sidecar web-acme obtains the certificate for that name: docker logs ' +
            `webarchi-preview-web-acme-1); ${stack.webUrl} answers too, with a certificate warning`
        : `${stackName}: the web is at ${stack.webUrl} (the stack's root: .cache/pki/smoke/root_ca.crt)`,
    );
    // The proxies whose X-Forwarded-For nginx takes, so that an empty setting behind a proxy shows.
    if (stackName === 'preview') {
      console.log(
        env.WEBARCHI_WEB_TRUSTED_PROXY
          ? `${stackName}: nginx takes the client's address from X-Forwarded-For of ${env.WEBARCHI_WEB_TRUSTED_PROXY} only (WEB_TRUSTED_PROXY)`
          : `${stackName}: nginx trusts no proxy (WEB_TRUSTED_PROXY is empty): behind a proxy on the host, every client shares its address, and with it the limits on signing in and the rate of the session routes (WEB_SESSION_RATE)`,
      );
    }
    // The first admin (ADR-0016, ADR-0017): its address and the password's file, never the password.
    // Whether the address was verified or given is the app-api's start log's to say.
    console.log(
      stackName === 'preview'
        ? `${stackName}: the first admin's address is ${env.WEBARCHI_BOOTSTRAP_ADMIN_EMAIL} ` +
            '(ADMIN_EMAIL): the app-api verifies it for the admin who holds it, or gives it to "admin" ' +
            'without one, and logs which; .cache/preview-admin-password creates the first admin ' +
            'while no user exists, and serves the break-glass'
        : `${stackName}: the first admin signs in as ${SMOKE_ADMIN_EMAIL} with the documented smoke password (docs/testing.md)`,
    );
  } else {
    console.warn(
      `${stackName}: app-api has not loaded the metamodel: ${readiness.status}` +
        (readiness.detail ? ` (${readiness.detail})` : ''),
    );
  }
}

/**
 * Fails an update of the production stack or the demo whose checkout changed while its images were
 * built from the working tree: the stack would run other code than the revision it reports. A
 * rollout then restores the checkout and updates again.
 */
function requireUnchangedCheckout(built) {
  const now = webarchiRevision();
  const problem = checkoutProblem({ allowUnmerged: true });
  if (now !== built || problem !== null) {
    throw new Error(
      `${stackName}: the checkout changed while the images were built (${built} before, ${now} ` +
        `now${problem === null ? '' : ', with changes'}), so the stack may run other code than ` +
        `${built}. Restore the checkout and run the update again.`,
    );
  }
}

/**
 * The end of a start, update or reset of the production stack or the demo: waits for the metamodel
 * through the web, as the reverse proxy reaches the app-api, and then runs the health check, whose
 * failure fails the action, with the revision the action built, so that a rollout can decide by the
 * exit code.
 */
async function upHosted(env) {
  const web = hostedWeb(stackName);
  const root = readHostedRoot(CACHE_DIR, stackName);
  if (root === null) {
    throw new Error(`${stackName}: the CA's root was not exported`);
  }
  const readiness = await hostedReadiness(root);
  console.log(
    readiness.ok
      ? `${stackName}: app-api loaded the metamodel (${Math.round(readiness.waitedMs / 1000)} s)`
      : `${stackName}: app-api has not loaded the metamodel: ${readiness.status}` +
          (readiness.detail ? ` (${readiness.detail})` : ''),
  );
  console.log(
    `${stackName}: the web is at ${web.url} for the reverse proxy on this host, which ` +
      `verifies it by the name ${web.servername} against ` +
      `${relative(REPO_ROOT, root.file)}, and serves ` +
      `https://${env[hostedStack(stackName).webNameVariable]}`,
  );
  console.log(
    `${stackName}: the first admin's address is ${env.WEBARCHI_BOOTSTRAP_ADMIN_EMAIL} ` +
      `(ADMIN_EMAIL); ${relative(REPO_ROOT, adminPasswordFile(CACHE_DIR, stackName))} creates ` +
      'the first admin while no user exists, and serves the break-glass',
  );
  await reportStatus(env.WEBARCHI_REVISION);
}

/** Waits for the metamodel of the production stack or the demo through its web, given its root. */
function hostedReadiness(root) {
  const web = hostedWeb(stackName);
  return waitForMetamodel(web.url, {
    fetch: webFetch({ ca: root.pem, servername: web.servername }),
  });
}

/**
 * Clears the limits on signing in (issue #296) by restarting the app-api alone, and waits until it
 * serves again (scripts/lib/clear-limits.mjs).
 */
async function clearLimits() {
  await clearSignInLimits({
    stackName,
    container: () => serviceContainer(stackName, 'app-api'),
    // By name: the container's whole environment is not for a terminal.
    setting: (container, name) =>
      spawnSync(
        'docker',
        ['exec', container, 'node', '-e', 'console.log(process.env[process.argv[1]] ?? "")', name],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] },
      ),
    restart: (container) =>
      spawnSync('docker', ['restart', container], { stdio: ['ignore', 'ignore', 'inherit'] }),
    ready: async () => {
      if (!hosted) {
        return waitForMetamodel(stack.appApiUrl, { fetch });
      }
      const root = readHostedRoot(CACHE_DIR, stackName);
      return root === null
        ? { unchecked: "the CA's root was not exported" }
        : hostedReadiness(root);
    },
  });
}

/**
 * Refuses, before the demo's reset removes anything, a pin that names another root than the CA's
 * (scripts/lib/pki.mjs, `keptPinProblem`): the reset keeps the CA, and the start after the removal
 * would stop at that pin with OneDB's volume gone. The root is asked of the running CA, or read
 * from the CA's volume when the CA does not run (issue #374). Nothing of the stack is started or
 * written here.
 */
function requirePinOfKeptCa(env) {
  const problem = keptPinProblem({
    stackName,
    pinned: readPinnedFingerprint(CACHE_DIR, stackName),
    caRuns: () => serviceContainer(stackName, 'ca') !== null,
    readServed: () => composeOutput(['exec', '-T', 'ca', 'cat', CA_ROOT_PATH], env),
  });
  if (problem !== null) {
    throw new Error(problem);
  }
}

/**
 * The demo's reset (issue #286), in the order of scripts/lib/demo-reset.mjs: everything that a
 * start would refuse or could fail at (the profile, a lost generated secret or pin of the CA's
 * root, the settings and the mail, a pin of another root than the CA's, the checkout,
 * then HealthyData's sync and role files, and the build of every image) while the demo still runs;
 * then the containers and OneDB's volume, with the models and the users in it; then a new first
 * password in .cache/demo-admin-password, so that a first password known from before does not come back; then
 * the start, as `update` does it, ending with the health check. It keeps the CA's volume with its
 * pinned root, which the reverse proxy trusts, and the other .cache/demo-* files. No --confirm: the
 * environment that calls it has asked already.
 */
async function resetDemo() {
  const volume = postgresDataVolume(stackName);
  const passwordFile = adminPasswordFile(CACHE_DIR, stackName);
  let env;
  await resetDemoInOrder({
    volume,
    check: () => {
      chooseProfile({ cacheDir: CACHE_DIR, stackName, flags });
      // The reset keeps the CA's volume, so a lost pin of its root is refused here, and a pin of
      // another root than the CA's, running or not, as the start after the removal would refuse
      // them (issues #321 and #374).
      requirePinOfKeptCa(composeEnv(readSyncState(), undefined, 'check', { keepsCa: true }));
      requireBuildableCheckout();
    },
    prepare: prepareStart,
    build: (prepared) => {
      env = composeEnv(prepared.state, prepared.profile, 'check', { keepsCa: true });
      compose(['build'], env);
    },
    requireVetted: (prepared) => requireUnchangedCheckout(prepared.revision),
    down: () => compose(['down', '--remove-orphans'], env ?? haltEnv()),
    volumePresence: () => inspectVolume(volume),
    removeVolume: () => {
      const removed = spawnSync('docker', ['volume', 'rm', volume], {
        stdio: ['ignore', 'ignore', 'inherit'],
      });
      if (removed.status !== 0) {
        throw new Error(
          `${stackName}: docker volume rm ${volume} failed with exit code ${removed.status}; the ` +
            'stack is down with its data. Run the reset again, or pnpm stack:demo:update to ' +
            'start it with its data.',
        );
      }
    },
    newFirstPassword: () => {
      // OneDB's volume is gone, so this is the first password of a new stack, not a lost one's.
      rmSync(passwordFile, { force: true });
      bootstrapAdminPassword({ cacheDir: CACHE_DIR, stackName });
      console.log(
        `${stackName}: a new first password for the first admin is in ` +
          relative(REPO_ROOT, passwordFile),
      );
    },
    // The images that the build step made from the vetted checkout, not a second build.
    start: (prepared) => up({ ...prepared, built: true }),
  });
}

/**
 * Runs the health check of the production stack or the demo, prints it, and fails the action when
 * it fails.
 */
async function reportStatus(expectedRevision) {
  const status = await hostedStatus({ cacheDir: CACHE_DIR, expectedRevision, stackName });
  for (const line of status.lines) {
    console.log(`${stackName}: ${line}`);
  }
  if (!status.ok) {
    throw new Error(`${stackName}: the stack is not healthy`);
  }
  console.log(`${stackName}: healthy`);
}

/** Writes a backup of the production stack's database (scripts/lib/production.mjs). */
async function backup() {
  const container = serviceContainer(stackName, 'healthydata-postgres');
  if (container === null) {
    throw new Error(
      `${stackName}: PostgreSQL does not run, so there is nothing to dump. Nothing has been written.`,
    );
  }
  const dir = backupDirectory({ cacheDir: CACHE_DIR });
  console.log(`${stackName}: dumping OneDB to ${dir} ...`);
  const written = await writeBackup({
    container,
    dir,
    healthyDataRevision: runningHealthyDataRevision(),
    webarchiRevision: runningWebArchiRevision(),
  });
  console.log(
    `${stackName}: wrote ${written.path} (${written.bytes} bytes, ${written.tables} tables' ` +
      `rows, sha256 ${written.sha256}), with its description in ${written.path}.json`,
  );
  if (dir === defaultBackupDirectory(CACHE_DIR)) {
    // The default folder is in the checkout, under a folder that Git ignores (issue #321).
    console.log(
      `${stackName}: ${relative(REPO_ROOT, dir)} is in this checkout and ignored by Git, so a ` +
        'clean of ignored files (git clean -x) removes the backups with it: copy them off this ' +
        `checkout, or name another folder with ${BACKUP_DIR_VARIABLE}`,
    );
  }
}

/** The revision label of the running HealthyData, or `unknown`. */
function runningHealthyDataRevision() {
  try {
    return runningRevision(stackName) || 'unknown';
  } catch {
    return 'unknown';
  }
}

function requireConfirmation() {
  if (!confirmed) {
    throw new Error(
      `"${action}" removes all preview data. Repeat with --confirm, ` +
        'only when the preview database must be deleted explicitly.',
    );
  }
}

/**
 * Settles, before `down`, `destroy` or `reset` removes the installer's container, a profile that
 * an update noted and has not settled, at once (issue #401). When the installer had not started
 * with it, `down` writes the note again without the container, so that an installer that an
 * update that still runs starts after it counts as started, for that update or, when it is
 * interrupted, for the next one; `destroy` and `reset` (`withVolumes`) forget the note with the
 * data, and an update that still runs settles what its installer starts from there itself. It
 * reads the note and the kept profile under .cache/ and asks Docker for the installer; whatever
 * happens, a damaged file or a Docker that cannot answer included, the removal goes on.
 * @param {{ withVolumes?: boolean }} [options]
 */
function settleBeforeDown({ withVolumes = false } = {}) {
  try {
    settlePending({ cacheDir: CACHE_DIR, stackName, when: 'removal', withVolumes });
  } catch (error) {
    console.warn(
      `${stackName}: the profile of an update that did not finish could not be settled ` +
        `(${error instanceof Error ? error.message : String(error)})`,
    );
  }
}

/** Removes the stack with its volumes, the CA's included, and forgets that CA. */
function downWithVolumes() {
  // Settled first, as `down` does, so that the profile a reset installs, or the next start after
  // `destroy`, does not depend on whether that update failed or was interrupted (issue #401).
  settleBeforeDown({ withVolumes: true });
  compose(['down', '--volumes', '--remove-orphans'], haltEnv());
  forgetCa({ cacheDir: CACHE_DIR, stackName });
  // A note that could not be settled is forgotten: no model is left for it to keep (issue #401).
  forgetPending({ cacheDir: CACHE_DIR, stackName });
}

try {
  if (CACHE_DIR !== join(REPO_ROOT, '.cache')) {
    // Never silently: the compose files build HealthyData from the checkout's own clone.
    console.warn(
      `${stackName}: the scripts' files are read from and written to ${CACHE_DIR} ` +
        `(${CACHE_DIR_VARIABLE}), not this checkout's .cache/: for the tests of the scripts only`,
    );
  }
  // Before anything changes: the development stacks share fixed ports and the checkout of Trilibre,
  // and a removal takes away what another run started or uses. The production stack and the demo run
  // on a host without them, where STACK_LOCK_DIR is not set, and need no lock there; on a machine
  // that has the lock, a test run of either takes the lock as well, as its update syncs the same
  // clone of Trilibre.
  if (['up', 'update', 'reset', 'down', 'destroy'].includes(action)) {
    if (hosted) {
      requireStackLockWhereSet();
    } else {
      requireStackLock();
    }
  }
  // A lost generated secret is written anew only where a start hands it to the stack.
  newSecrets = newSecretFlags(flags);
  if (newSecrets.length > 0 && !(persistent && ['up', 'update'].includes(action))) {
    throw new Error(
      `${NEW_SECRET_FLAG} applies to up and update of the preview, the production stack and the ` +
        `demo, not to ${stackName} ${action}. Nothing has been changed.`,
    );
  }
  // The preview, the production stack and the demo always follow main; refuse before anything
  // changes.
  if (
    persistent &&
    ['up', 'update', 'reset'].includes(action) &&
    requestedHealthyDataBranch() !== HEALTHYDATA_BRANCH
  ) {
    throw new Error(
      `${HEALTHYDATA_REF_VARIABLE} applies to the smoke stack only; the ${stackName} stack always ` +
        `follows ${HEALTHYDATA_BRANCH}. Unset it.`,
    );
  }
  switch (action) {
    case 'up':
    case 'update':
      await up();
      break;
    // `stop`, `down` and `destroy` stop or remove what is there and use no secret's value: they
    // read no secret, setting or credential, so a stack whose files are lost or damaged can still
    // be stopped and removed. Of the preview, `down` and `destroy` read the note of an update with
    // --profile that did not finish, and the kept profile, which never stops them (issue #401).
    case 'stop':
      compose(['stop'], haltEnv());
      break;
    case 'down':
      if (stackName === 'test') {
        downWithVolumes();
      } else {
        // The installer's container goes with the others: settle first what an update that did
        // not finish noted of it (issue #401). It never stops the removal.
        settleBeforeDown();
        compose(['down', '--remove-orphans'], haltEnv());
      }
      break;
    case 'destroy':
      requireConfirmation();
      downWithVolumes();
      break;
    case 'reset':
      if (stackName === 'demo') {
        await resetDemo();
        break;
      }
      requireConfirmation();
      // What a start needs, checked before anything is deleted: a reset that could not start the
      // stack again would leave it without its data and without a stack.
      composeEnv(readSyncState(), undefined, 'check');
      downWithVolumes();
      await up();
      break;
    case 'certificate':
      exportScriptsCertificateOf(composeEnv(readSyncState(), undefined, 'read'));
      break;
    case 'status':
      await reportStatus();
      break;
    case 'backup':
      await backup();
      break;
    case 'clear-limits':
      await clearLimits();
      break;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
