// Manages the two local Docker stacks (docs/development-agreements.md §10).
//
//   node scripts/stack.mjs preview <up|update|stop|down|destroy|reset> [--profile empty|demo] [--confirm]
//   node scripts/stack.mjs preview rotate-client <client-id>
//   node scripts/stack.mjs test    <up|down>
//
// `up` and `update` first move HealthyData to origin/main and verify it afterwards.
// `destroy` and `reset` delete preview data and require --confirm.
// `--profile` chooses the install variant of the preview (scripts/lib/install-profile.mjs): the
// preview keeps it for later updates; the smoke stack always installs `demo`.
// `up` starts the stack's CA first, checks its root against the fingerprint the preview pinned
// (scripts/lib/pki.mjs), and exports the root to .cache/pki/<preview|smoke>/root_ca.crt; once the
// stack runs, it exports the test scripts' client certificate there too (webarchi-smoke.crt and
// .key, from the sidecar smoke-cert).
// WEBARCHI_HEALTHYDATA_REF=<branch> lets the smoke stack follow a HealthyData branch other than
// main, for a readiness run (scripts/lib/healthydata.mjs); the preview refuses it.
// HealthyData's clients (ADR-0015, scripts/lib/healthydata-clients.mjs): the smoke stack's fixed
// secrets stand in its compose file; the preview's are generated into
// .cache/preview-healthydata-clients.json and passed on here. `rotate-client <id>` gives a client
// of the preview a new secret: HealthyData accepts the old and the new one while the stack is
// updated and the caller gets the new one, and then HealthyData is recreated without the old one.

import { spawnSync } from 'node:child_process';
import { relative } from 'node:path';

import { waitForMetamodel } from './lib/app-api-readiness.mjs';
import { chooseProfile, keepProfile } from './lib/install-profile.mjs';
import {
  CACHE_DIR,
  HEALTHYDATA_BRANCH,
  HEALTHYDATA_REF_VARIABLE,
  REPO_ROOT,
  STACKS,
  checkStack,
  git,
  healthyDataBranch,
  readSyncState,
  requestedHealthyDataBranch,
  syncHealthyData,
} from './lib/healthydata.mjs';
import {
  APP_API_CLIENT_ID,
  CLIENT_IDS,
  INSTALLER_CLIENT_ID,
  SCRIPTS_CLIENT_ID,
  addPreviewSecret,
  authClients,
  currentSecret,
  previewClientSecrets,
  retireOldPreviewSecrets,
} from './lib/healthydata-clients.mjs';
import {
  CA_ROOT_PATH,
  caProvisionerPassword,
  compareFingerprints,
  exportClientCertificate,
  exportRoot,
  forgetCa,
  pinFingerprint,
  readPinnedFingerprint,
  rootFingerprint,
} from './lib/pki.mjs';

const ACTIONS = {
  preview: ['up', 'update', 'stop', 'down', 'destroy', 'reset', 'rotate-client'],
  test: ['up', 'down'],
};

const [stackName, action, ...flags] = process.argv.slice(2);
if (!stackName || !(stackName in ACTIONS) || !ACTIONS[stackName].includes(action)) {
  console.error(
    'Usage: node scripts/stack.mjs preview <up|update|stop|down|destroy|reset> ' +
      '[--profile empty|demo] [--confirm]',
  );
  console.error(`       node scripts/stack.mjs preview rotate-client <${CLIENT_IDS.join('|')}>`);
  console.error('       node scripts/stack.mjs test <up|down>');
  process.exit(2);
}

const stack = STACKS[stackName];
const confirmed = flags.includes('--confirm');

function webarchiRevision() {
  const revision = git(['rev-parse', '--short', 'HEAD']);
  const dirty = git(['status', '--porcelain', '--untracked-files=no']) !== '';
  return dirty ? `${revision}-dirty` : revision;
}

/**
 * The preview's HealthyData clients for Compose: `AUTH_CLIENTS` with the hashes of every secret,
 * and the newest secret of the app-api and of the installer. Generated at the first call.
 */
function previewClientEnv() {
  const secrets = previewClientSecrets(CACHE_DIR, { create: true });
  return {
    WEBARCHI_AUTH_CLIENTS: authClients(secrets),
    WEBARCHI_APP_API_CLIENT_SECRET: currentSecret(secrets[APP_API_CLIENT_ID]),
    WEBARCHI_INSTALLER_CLIENT_SECRET: currentSecret(secrets[INSTALLER_CLIENT_ID]),
  };
}

function composeEnv(state, profile) {
  return {
    ...process.env,
    ...(profile === undefined ? {} : { WEBARCHI_INSTALL_PROFILE: profile }),
    HEALTHYDATA_REVISION: state?.revision ?? 'unknown',
    HEALTHYDATA_NODE_IMAGE: state?.nodeImage ?? 'node:22-bookworm-slim',
    WEBARCHI_REVISION: webarchiRevision(),
    WEBARCHI_CA_PROVISIONER_PASSWORD: caProvisionerPassword({ cacheDir: CACHE_DIR, stackName }),
    // The preview's sidecars check the CA's root against the pinned fingerprint as well as
    // against the one ca-fingerprint hands on; the smoke stack pins none.
    WEBARCHI_CA_FINGERPRINT:
      stackName === 'preview' ? (readPinnedFingerprint(CACHE_DIR) ?? '') : '',
    ...(stackName === 'preview' ? previewClientEnv() : {}),
  };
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
 * Starts the stack's CA alone and checks its root before any sidecar trusts it: the preview's
 * against the pinned fingerprint (pinned at the CA's first start), so that a replaced CA stops
 * the update before anything else changes. Exports the root for the scripts on this machine, as
 * an operator hands a root certificate on, and returns its fingerprint.
 */
function startCa(env) {
  // --build: the CA's image is WebArchi's own (infra/docker/ca.Dockerfile) since W5c, so that a
  // changed entrypoint takes effect here, before the sidecars, and not in the middle of the update.
  compose(['up', '--build', '--detach', '--wait', 'ca'], env);
  const pem = composeOutput(['exec', '-T', 'ca', 'cat', CA_ROOT_PATH], env);
  const fingerprint = rootFingerprint(pem);
  if (stackName === 'preview') {
    const check = compareFingerprints({
      stack: stackName,
      pinned: readPinnedFingerprint(CACHE_DIR),
      actual: fingerprint,
    });
    if (!check.ok) {
      throw new Error(check.message);
    }
    console.log(check.message);
    if (check.pin) {
      pinFingerprint(CACHE_DIR, fingerprint);
    }
  }
  const rootFile = exportRoot({ cacheDir: CACHE_DIR, stackName, pem, fingerprint });
  console.log(`${stackName}: the CA's root is exported to ${relative(REPO_ROOT, rootFile)}`);
  return fingerprint;
}

/**
 * Copies the test scripts' client certificate and key out of their host group (`smoke-cert`) to
 * .cache/pki/<preview|smoke>/, as an operator copies a certificate, for the scripts on this
 * machine (plan W5). The sidecar renews the certificate in its volume; the copy is current as of
 * this start, and the next `up` or update copies it again.
 */
function exportScriptsCertificate(env) {
  const certificatePem = composeOutput(['exec', '-T', 'smoke-cert', 'cat', '/certs/tls.crt'], env);
  const keyPem = composeOutput(['exec', '-T', 'smoke-cert', 'cat', '/certs/tls.key'], env);
  const files = exportClientCertificate({
    cacheDir: CACHE_DIR,
    stackName,
    subject: SCRIPTS_CLIENT_ID,
    certificatePem,
    keyPem,
  });
  console.log(
    `${stackName}: the client certificate of ${SCRIPTS_CLIENT_ID} (valid until ` +
      `${files.validTo}) is exported to ${relative(REPO_ROOT, files.certFile)}`,
  );
}

async function up() {
  const { profile, source } = chooseProfile({ cacheDir: CACHE_DIR, stackName, flags });
  console.log(`${stackName}: install profile ${profile} (${source})`);
  const branch = healthyDataBranch(stackName);
  if (branch !== HEALTHYDATA_BRANCH) {
    console.warn(
      `${stackName}: HealthyData follows origin/${branch} (${HEALTHYDATA_REF_VARIABLE}), not ` +
        `${HEALTHYDATA_BRANCH}: a readiness run, whose results say nothing about WebArchi's main.`,
    );
  }
  const state = syncHealthyData({ branch });
  const env = composeEnv(state, profile);
  const fingerprint = startCa(env);
  if (stackName === 'preview') {
    env.WEBARCHI_CA_FINGERPRINT = fingerprint;
  }
  compose(['up', '--build', '--detach', '--wait', '--remove-orphans'], env);
  // The installation ran (compose fails otherwise), so a profile asked for is kept from now on.
  if (source === 'flag') {
    keepProfile({ cacheDir: CACHE_DIR, stackName, profile });
  }
  exportScriptsCertificate(env);
  const check = checkStack(stackName);
  console.log(check.message);
  if (!check.ok) {
    throw new Error(`HealthyData does not run origin/${branch}`);
  }
  // The stack runs; report whether the app-api is ready. A metamodel problem leaves the web
  // service running with a degraded app-api, so it is a warning here, not a failure.
  const readiness = await waitForMetamodel(stack.appApiUrl);
  if (readiness.ok) {
    console.log(
      `${stackName}: app-api loaded the metamodel (${Math.round(readiness.waitedMs / 1000)} s)`,
    );
  } else {
    console.warn(
      `${stackName}: app-api has not loaded the metamodel: ${readiness.status}` +
        (readiness.detail ? ` (${readiness.detail})` : ''),
    );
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
 * Rotates the secret of one of the preview's clients without a moment in which HealthyData and
 * its caller disagree: a new secret next to the old one, the usual update (HealthyData accepts
 * both, the caller gets the new one), then HealthyData alone recreated with the new hash only.
 */
async function rotateClient() {
  // The client ID is the argument that is neither a flag nor the value of --profile.
  const clientId = flags.find(
    (flag, index) => !flag.startsWith('--') && flags[index - 1] !== '--profile',
  );
  if (clientId === undefined || !CLIENT_IDS.includes(clientId)) {
    throw new Error(`rotate-client needs one of ${CLIENT_IDS.join(', ')}, got "${clientId ?? ''}"`);
  }
  addPreviewSecret(CACHE_DIR, clientId);
  console.log(
    `${stackName}: client ${clientId} has a new secret; updating with the old and new one`,
  );
  await up();
  retireOldPreviewSecrets(CACHE_DIR, clientId);
  console.log(`${stackName}: retiring the old secret of ${clientId}; recreating HealthyData`);
  compose(
    ['up', '--detach', '--wait', '--no-build', '--no-deps', 'healthydata-api'],
    composeEnv(readSyncState()),
  );
  console.log(`${stackName}: client ${clientId} rotated`);
}

/** Removes the stack with its volumes, the CA's included, and forgets that CA. */
function downWithVolumes() {
  compose(['down', '--volumes', '--remove-orphans'], composeEnv(readSyncState()));
  forgetCa({ cacheDir: CACHE_DIR, stackName });
}

try {
  // The preview always follows main; refuse before anything changes.
  if (
    stackName === 'preview' &&
    ['up', 'update', 'reset', 'rotate-client'].includes(action) &&
    requestedHealthyDataBranch() !== HEALTHYDATA_BRANCH
  ) {
    throw new Error(
      `${HEALTHYDATA_REF_VARIABLE} applies to the smoke stack only; the preview always follows ` +
        `${HEALTHYDATA_BRANCH}. Unset it.`,
    );
  }
  switch (action) {
    case 'up':
    case 'update':
      await up();
      break;
    case 'stop':
      compose(['stop'], composeEnv(readSyncState()));
      break;
    case 'down':
      if (stackName === 'test') {
        downWithVolumes();
      } else {
        compose(['down', '--remove-orphans'], composeEnv(readSyncState()));
      }
      break;
    case 'destroy':
      requireConfirmation();
      downWithVolumes();
      break;
    case 'reset':
      requireConfirmation();
      downWithVolumes();
      await up();
      break;
    case 'rotate-client':
      await rotateClient();
      break;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
