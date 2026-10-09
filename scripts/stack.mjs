// Manages the two local Docker stacks (docs/development-agreements.md §10).
//
//   node scripts/stack.mjs preview <up|update|stop|down|destroy|reset> [--profile empty|demo] [--confirm]
//   node scripts/stack.mjs test    <up|down>
//
// `up` and `update` first move HealthyData to origin/main and verify it afterwards.
// `destroy` and `reset` delete preview data and require --confirm.
// `--profile` chooses the install variant of the preview (scripts/lib/install-profile.mjs): the
// preview keeps it for later updates; the smoke stack always installs `demo`.

import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { waitForMetamodel } from './lib/app-api-readiness.mjs';
import { chooseProfile, keepProfile } from './lib/install-profile.mjs';
import {
  CACHE_DIR,
  STACKS,
  checkStack,
  git,
  readSyncState,
  syncHealthyData,
} from './lib/healthydata.mjs';

const ACTIONS = {
  preview: ['up', 'update', 'stop', 'down', 'destroy', 'reset'],
  test: ['up', 'down'],
};

const [stackName, action, ...flags] = process.argv.slice(2);
if (!stackName || !(stackName in ACTIONS) || !ACTIONS[stackName].includes(action)) {
  console.error(
    'Usage: node scripts/stack.mjs preview <up|update|stop|down|destroy|reset> ' +
      '[--profile empty|demo] [--confirm]',
  );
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

function previewMutationToken() {
  const file = join(CACHE_DIR, 'preview-mutation-token');
  if (!existsSync(file)) {
    mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(file, `${randomBytes(32).toString('hex')}\n`);
  }
  return readFileSync(file, 'utf8').trim();
}

function composeEnv(state, profile) {
  return {
    ...process.env,
    ...(profile === undefined ? {} : { WEBARCHI_INSTALL_PROFILE: profile }),
    HEALTHYDATA_REVISION: state?.revision ?? 'unknown',
    HEALTHYDATA_NODE_IMAGE: state?.nodeImage ?? 'node:22-bookworm-slim',
    WEBARCHI_REVISION: webarchiRevision(),
    ...(stackName === 'preview' ? { WEBARCHI_MUTATION_TOKEN: previewMutationToken() } : {}),
  };
}

function compose(args, env) {
  const result = spawnSync(
    'docker',
    ['compose', '--project-name', stack.project, '--file', stack.composeFile, ...args],
    { stdio: 'inherit', env },
  );
  if (result.status !== 0) {
    throw new Error(`docker compose ${args.join(' ')} failed with exit code ${result.status}`);
  }
}

async function up() {
  const { profile, source } = chooseProfile({ cacheDir: CACHE_DIR, stackName, flags });
  console.log(`${stackName}: install profile ${profile} (${source})`);
  const state = syncHealthyData();
  compose(['up', '--build', '--detach', '--wait', '--remove-orphans'], composeEnv(state, profile));
  // The installation ran (compose fails otherwise), so a profile asked for is kept from now on.
  if (source === 'flag') {
    keepProfile({ cacheDir: CACHE_DIR, stackName, profile });
  }
  const check = checkStack(stackName);
  console.log(check.message);
  if (!check.ok) {
    throw new Error('HealthyData does not run origin/main');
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

try {
  switch (action) {
    case 'up':
    case 'update':
      await up();
      break;
    case 'stop':
      compose(['stop'], composeEnv(readSyncState()));
      break;
    case 'down':
      compose(
        stackName === 'test'
          ? ['down', '--volumes', '--remove-orphans']
          : ['down', '--remove-orphans'],
        composeEnv(readSyncState()),
      );
      break;
    case 'destroy':
      requireConfirmation();
      compose(['down', '--volumes', '--remove-orphans'], composeEnv(readSyncState()));
      break;
    case 'reset':
      requireConfirmation();
      compose(['down', '--volumes', '--remove-orphans'], composeEnv(readSyncState()));
      await up();
      break;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
