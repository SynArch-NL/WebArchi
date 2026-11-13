// Manages the two local Docker stacks (docs/development-agreements.md §10).
//
//   node scripts/stack.mjs preview <up|update|stop|down|destroy|reset> [--profile empty|demo] [--confirm]
//   node scripts/stack.mjs preview certificate
//   node scripts/stack.mjs test    <up|down|certificate>
//
// `up` and `update` first move HealthyData to origin/main and verify it afterwards.
// `destroy` and `reset` delete preview data and require --confirm.
// `--profile` chooses the install variant of the preview (scripts/lib/install-profile.mjs): the
// preview keeps it for later updates; the smoke stack always installs `demo`.
// `up` starts the stack's CA first, checks its root against the fingerprint the preview pinned
// (scripts/lib/pki.mjs), and exports the root to .cache/pki/<preview|smoke>/root_ca.crt; once the
// stack runs, it exports the test scripts' client certificate there too (webarchi-smoke.crt and
// .key, from the sidecar smoke-cert); `certificate` takes that copy again from the running stack,
// which the scripts also do by themselves once it is due (scripts/lib/scripts-certificate.mjs).
// WEBARCHI_HEALTHYDATA_REF=<branch> lets the smoke stack follow a HealthyData branch other than
// main, for a readiness run (scripts/lib/healthydata.mjs); the preview refuses it.
// HealthyData's clients (ADR-0015, scripts/lib/healthydata-clients.mjs) authenticate by their
// sidecars' client certificates alone since W5d; both compose files carry their AUTH_CLIENTS, which
// holds no secret, and nothing here generates or passes on a client secret any more.
// PostgreSQL's bootstrap superuser gets its password from here (W6): fixed in the smoke stack,
// generated once into .cache/preview-postgres-password for the preview. Before `up` changes
// anything, it checks that a running PostgreSQL has the database roles of W6 and their pg_hba.conf
// lines, which an existing volume gets by a one-time step only (infra/docker/README.md).
// The web serves over TLS (ADR-0016): the smoke stack's from the stack's CA, the preview's from
// Let's Encrypt through its ACME sidecar, whose deSEC token and account e-mail the user keeps in
// .cache/preview-dns-credentials (scripts/lib/preview-web.mjs); a preview start refuses without it.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, relative } from 'node:path';

import { waitForMetamodel } from './lib/app-api-readiness.mjs';
import {
  SMOKE_ADMIN_EMAIL,
  SMOKE_OIDC_CLIENT_SECRET,
  bootstrapAdminPassword,
  sessionKey,
} from './lib/app-api-secrets.mjs';
import { chooseProfile, keepProfile } from './lib/install-profile.mjs';
import {
  CACHE_DIR,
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
  syncHealthyData,
} from './lib/healthydata.mjs';
import { SCRIPTS_CLIENT_ID, formerPreviewSecretsFile } from './lib/healthydata-clients.mjs';
import {
  missingRoleFiles,
  postgresPassword,
  readMissingForRoles,
} from './lib/healthydata-database.mjs';
import {
  CA_ROOT_PATH,
  caProvisionerPassword,
  compareFingerprints,
  exportRoot,
  forgetCa,
  pinFingerprint,
  readPinnedFingerprint,
  rootFingerprint,
} from './lib/pki.mjs';
import { previewMailEnv } from './lib/preview-mail.mjs';
import { previewOidcEnv } from './lib/preview-oidc.mjs';
import { previewSettings } from './lib/preview-settings.mjs';
import { previewWebEnv } from './lib/preview-web.mjs';
import { requireStackLock } from './lib/stack-lock.mjs';
import { SCRIPTS_SIDECAR, exportScriptsCertificate } from './lib/scripts-certificate.mjs';

const ACTIONS = {
  preview: ['up', 'update', 'stop', 'down', 'destroy', 'reset', 'certificate'],
  test: ['up', 'down', 'certificate'],
};

const [stackName, action, ...flags] = process.argv.slice(2);
if (!stackName || !(stackName in ACTIONS) || !ACTIONS[stackName].includes(action)) {
  console.error(
    'Usage: node scripts/stack.mjs preview <up|update|stop|down|destroy|reset> ' +
      '[--profile empty|demo] [--confirm]',
  );
  console.error('       node scripts/stack.mjs preview certificate');
  console.error('       node scripts/stack.mjs test <up|down|certificate>');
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
 * The variables of a compose file. `generate`: the action starts the stack, so a secret the preview
 * does not have yet is generated (the PostgreSQL superuser's password; W6); the other actions need
 * the variable only.
 */
function composeEnv(state, profile, { generate = false, check = false } = {}) {
  // `check`: refuse as a start would, without generating anything (before a reset deletes).
  const required = generate || check;
  // The preview's own settings (its DNS name, the proxies in front of its web), outside Git, read
  // once per action.
  const settings =
    stackName === 'preview' ? previewSettings({ cacheDir: CACHE_DIR, required }) : undefined;
  return {
    ...process.env,
    ...(profile === undefined ? {} : { WEBARCHI_INSTALL_PROFILE: profile }),
    HEALTHYDATA_REVISION: state?.revision ?? 'unknown',
    HEALTHYDATA_NODE_IMAGE: state?.nodeImage ?? 'node:22-bookworm-slim',
    WEBARCHI_REVISION: webarchiRevision(),
    WEBARCHI_CA_PROVISIONER_PASSWORD: caProvisionerPassword({ cacheDir: CACHE_DIR, stackName }),
    WEBARCHI_POSTGRES_PASSWORD: postgresPassword({ cacheDir: CACHE_DIR, stackName, generate }),
    // The app-api's end users (ADR-0016): the key of the session tokens and the first admin's
    // password, fixed for the smoke stack, generated once for the preview (scripts/lib/app-api-secrets.mjs).
    WEBARCHI_SESSION_KEY: sessionKey({ cacheDir: CACHE_DIR, stackName }),
    WEBARCHI_BOOTSTRAP_ADMIN_PASSWORD: bootstrapAdminPassword({ cacheDir: CACHE_DIR, stackName }),
    // The smoke stack's mock provider (iteration 20b, workset O3): the app-api's client secret at
    // it, fixed and documented, a Compose secret of the smoke stack's compose file alone; the
    // preview's provider comes with its credentials file (workset O5).
    ...(stackName === 'preview' ? {} : { WEBARCHI_OIDC_CLIENT_SECRET: SMOKE_OIDC_CLIENT_SECRET }),
    // The preview's sidecars check the CA's root against the pinned fingerprint as well as
    // against the one ca-fingerprint hands on; the smoke stack pins none.
    WEBARCHI_CA_FINGERPRINT:
      stackName === 'preview' ? (readPinnedFingerprint(CACHE_DIR) ?? '') : '',
    // The preview's web: its DNS name and its ACME sidecar's credentials, required to start it.
    ...(settings === undefined
      ? {}
      : previewWebEnv({ cacheDir: CACHE_DIR, required, webName: settings.webName })),
    ...(settings === undefined ? {} : { WEBARCHI_WEB_TRUSTED_PROXY: settings.trustedProxy }),
    // The preview's mail and its first admin's address (ADR-0017), required to start it since the
    // e-mail address is the login; the relay is optional.
    ...(stackName === 'preview'
      ? previewMailEnv({
          cacheDir: CACHE_DIR,
          webName: settings?.webName ?? '',
          required,
        })
      : {}),
    // The preview's single sign-on (iteration 20b, decision 10.11): the app registration from its
    // optional credentials file; without the file the preview runs without a provider.
    ...(stackName === 'preview' ? previewOidcEnv({ cacheDir: CACHE_DIR, required }) : {}),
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
 * The preview's secrets file of before W5d, which nothing reads any more: named while it exists,
 * so that it is removed once the way back to W5c is no longer needed.
 */
function noteFormerSecrets() {
  const file = formerPreviewSecretsFile(CACHE_DIR);
  if (stackName === 'preview' && existsSync(file)) {
    console.log(
      `${stackName}: ${relative(REPO_ROOT, file)} holds the client secrets of before W5d, which ` +
        'nothing uses any more; keep it only for the way back to W5c, then remove it ' +
        '(docs/commit-summaries/commit-summary-healthydata-auth-w5d.md)',
    );
  }
}

/**
 * Refuses to update a stack whose PostgreSQL volume lacks the database roles of W6, their
 * ownership or their pg_hba.conf lines, before anything changes: the init scripts give them to a
 * new volume only, and the update would otherwise issue HealthyData a certificate for a role that
 * cannot log in. A running PostgreSQL is asked; of a stopped one, the pg_hba.conf in its volume is
 * read. A stack without a volume is not checked.
 */
function requireDatabaseRoles() {
  const missing = readMissingForRoles(stackName);
  if (missing === null) {
    return;
  }
  if (missing.length > 0) {
    throw new Error(
      `${stackName}: PostgreSQL's volume is from before W6 and lacks ${missing.join(', ')}. ` +
        (stackName === 'test'
          ? 'Run pnpm stack:test:down first, or the one-time steps of '
          : 'Carry out the one-time steps of ') +
        'infra/docker/README.md, "Moving an existing volume to the database roles (W6)", ' +
        'before this update. Nothing has been changed.',
    );
  }
  console.log(`${stackName}: PostgreSQL has the database roles of W6 and their pg_hba.conf lines`);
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
  requireDatabaseRoles();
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
  const env = composeEnv(state, profile, { generate: true });
  const fingerprint = startCa(env);
  if (stackName === 'preview') {
    env.WEBARCHI_CA_FINGERPRINT = fingerprint;
  }
  compose(['up', '--build', '--detach', '--wait', '--remove-orphans'], env);
  if (stackName === 'preview') {
    // A Compose secret from the environment (the mail's and the provider's client secrets) is
    // copied into the app-api's container when it is created and never changes afterwards, and
    // `up` recreates the container only when its image or configuration changed: a rotated secret
    // in .cache/ would otherwise stay unread on an unchanged checkout. The app-api alone, without
    // its dependencies; the web reaches it by name again within its resolver's ten seconds.
    compose(['up', '--detach', '--wait', '--no-deps', '--force-recreate', 'app-api'], env);
  }
  // The installation ran (compose fails otherwise), so a profile asked for is kept from now on.
  if (source === 'flag') {
    keepProfile({ cacheDir: CACHE_DIR, stackName, profile });
  }
  exportScriptsCertificateOf(env);
  noteFormerSecrets();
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
          : `${stackName}: nginx trusts no proxy (WEB_TRUSTED_PROXY is empty): behind a proxy on the host, every client shares its address`,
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

function requireConfirmation() {
  if (!confirmed) {
    throw new Error(
      `"${action}" removes all preview data. Repeat with --confirm, ` +
        'only when the preview database must be deleted explicitly.',
    );
  }
}

/** Removes the stack with its volumes, the CA's included, and forgets that CA. */
function downWithVolumes() {
  compose(['down', '--volumes', '--remove-orphans'], composeEnv(readSyncState()));
  forgetCa({ cacheDir: CACHE_DIR, stackName });
}

try {
  // Before anything changes: the stacks share fixed ports and the checkout of HealthyData.
  if (['up', 'update', 'reset'].includes(action)) {
    requireStackLock();
  }
  // The preview always follows main; refuse before anything changes.
  if (
    stackName === 'preview' &&
    ['up', 'update', 'reset'].includes(action) &&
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
      // What a start needs, checked before anything is deleted: a reset that could not start the
      // stack again would leave it without its data and without a stack.
      composeEnv(readSyncState(), undefined, { check: true });
      downWithVolumes();
      await up();
      break;
    case 'certificate':
      exportScriptsCertificateOf(composeEnv(readSyncState()));
      break;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
