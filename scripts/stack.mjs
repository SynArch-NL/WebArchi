// Beheert de twee lokale Docker-stacks (docs/ontwikkelafspraken.md §10).
//
//   node scripts/stack.mjs preview <up|update|stop|down|destroy|reset> [--confirm]
//   node scripts/stack.mjs test    <up|down>
//
// `up` en `update` zetten HealthyData eerst op origin/main en controleren dat daarna.
// `destroy` en `reset` verwijderen previewdata en vereisen --confirm.

import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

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
    'Usage: node scripts/stack.mjs preview <up|update|stop|down|destroy|reset> [--confirm]',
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

function composeEnv(state) {
  return {
    ...process.env,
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

function up() {
  const state = syncHealthyData();
  compose(['up', '--build', '--detach', '--wait', '--remove-orphans'], composeEnv(state));
  const check = checkStack(stackName);
  console.log(check.message);
  if (!check.ok) {
    throw new Error('HealthyData does not run origin/main');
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
      up();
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
      up();
      break;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
