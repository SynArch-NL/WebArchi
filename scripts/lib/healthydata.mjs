// HealthyData always follows the current `main` of the online repository
// (docs/development-agreements.md §10). This module manages the clone in .cache/healthydata
// and compares the revision of running stacks with origin/main.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CACHE_DIR = join(REPO_ROOT, '.cache');
export const HEALTHYDATA_DIR = join(CACHE_DIR, 'healthydata');
export const HEALTHYDATA_STATE_FILE = join(CACHE_DIR, 'healthydata.json');
export const HEALTHYDATA_BRANCH = 'main';
export const DEFAULT_HEALTHYDATA_REPO_URL = 'git@github.com:SynArch-NL/HealthyData.git';
export const REVISION_LABEL = 'org.opencontainers.image.revision';

export const STACKS = {
  preview: {
    project: 'webarchi-preview',
    composeFile: join(REPO_ROOT, 'infra', 'docker', 'docker-compose.preview.yml'),
    appApiUrl: 'http://localhost:3200',
  },
  test: {
    project: 'webarchi-smoke',
    composeFile: join(REPO_ROOT, 'infra', 'docker', 'docker-compose.test.yml'),
    appApiUrl: 'http://localhost:3201',
  },
};

/** Returns the image of the first FROM instruction of a Dockerfile. */
export function parseDockerfileBaseImage(dockerfile) {
  for (const line of dockerfile.split(/\r?\n/)) {
    const match = /^\s*FROM\s+(?:--platform=\S+\s+)?(\S+)/i.exec(line);
    if (match?.[1]) {
      return match[1];
    }
  }
  throw new Error('HealthyData Dockerfile has no FROM instruction');
}

/** Extracts the commit of `ref` from `git ls-remote` output. */
export function parseLsRemote(output, ref = `refs/heads/${HEALTHYDATA_BRANCH}`) {
  for (const line of output.split(/\r?\n/)) {
    const [sha, name] = line.trim().split(/\s+/);
    if (name === ref && /^[0-9a-f]{40}$/.test(sha ?? '')) {
      return sha;
    }
  }
  throw new Error(`git ls-remote returned no commit for ${ref}`);
}

/** Compares the revision of a running HealthyData container with origin/main. */
export function compareRevisions({ stack, expected, running }) {
  if (running === null) {
    return { ok: false, running: false, message: `${stack}: HealthyData is not running` };
  }
  if (running === expected) {
    return {
      ok: true,
      running: true,
      message: `${stack}: HealthyData runs origin/${HEALTHYDATA_BRANCH} (${short(expected)})`,
    };
  }
  return {
    ok: false,
    running: true,
    message:
      `${stack}: HealthyData runs ${running ? short(running) : 'an unlabelled image'}, ` +
      `but origin/${HEALTHYDATA_BRANCH} is ${short(expected)}. ` +
      `Run the stack update to follow ${HEALTHYDATA_BRANCH}.`,
  };
}

export function short(sha) {
  return sha.slice(0, 7);
}

export function git(args, options = {}) {
  return execFileSync('git', args, {
    cwd: options.cwd ?? REPO_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/**
 * Brings .cache/healthydata to origin/main. The clone is owned by this script:
 * local changes in it are discarded.
 */
export function syncHealthyData({
  repoUrl = process.env.HEALTHYDATA_REPO_URL ?? DEFAULT_HEALTHYDATA_REPO_URL,
  log = console.log,
} = {}) {
  if (existsSync(join(HEALTHYDATA_DIR, '.git'))) {
    log(`Fetching HealthyData origin/${HEALTHYDATA_BRANCH} ...`);
    git(
      [
        'fetch',
        '--prune',
        'origin',
        `+refs/heads/${HEALTHYDATA_BRANCH}:refs/remotes/origin/${HEALTHYDATA_BRANCH}`,
      ],
      { cwd: HEALTHYDATA_DIR },
    );
  } else {
    log(`Cloning HealthyData (${HEALTHYDATA_BRANCH}) into .cache/healthydata ...`);
    mkdirSync(CACHE_DIR, { recursive: true });
    git(['clone', '--branch', HEALTHYDATA_BRANCH, '--single-branch', repoUrl, HEALTHYDATA_DIR]);
  }

  git(['checkout', '--force', '--detach', `origin/${HEALTHYDATA_BRANCH}`], {
    cwd: HEALTHYDATA_DIR,
  });
  git(['clean', '-ffdx'], { cwd: HEALTHYDATA_DIR });

  const state = {
    branch: HEALTHYDATA_BRANCH,
    revision: git(['rev-parse', 'HEAD'], { cwd: HEALTHYDATA_DIR }),
    nodeImage: parseDockerfileBaseImage(readFileSync(join(HEALTHYDATA_DIR, 'Dockerfile'), 'utf8')),
    syncedAt: new Date().toISOString(),
  };
  writeFileSync(HEALTHYDATA_STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
  log(`HealthyData at origin/${HEALTHYDATA_BRANCH} ${short(state.revision)}`);
  return state;
}

export function readSyncState() {
  if (!existsSync(HEALTHYDATA_STATE_FILE)) {
    return null;
  }
  return JSON.parse(readFileSync(HEALTHYDATA_STATE_FILE, 'utf8'));
}

/** Current commit of main on the online repository. */
export function remoteMainRevision({
  repoUrl = process.env.HEALTHYDATA_REPO_URL ?? DEFAULT_HEALTHYDATA_REPO_URL,
} = {}) {
  const ref = `refs/heads/${HEALTHYDATA_BRANCH}`;
  const output = existsSync(join(HEALTHYDATA_DIR, '.git'))
    ? git(['ls-remote', 'origin', ref], { cwd: HEALTHYDATA_DIR })
    : git(['ls-remote', repoUrl, ref]);
  return parseLsRemote(output, ref);
}

/** Revision label of the running HealthyData container of a stack, or null. */
export function runningRevision(stackName) {
  const stack = STACKS[stackName];
  const containerId = execFileSync(
    'docker',
    [
      'ps',
      '--quiet',
      '--filter',
      `label=com.docker.compose.project=${stack.project}`,
      '--filter',
      'label=com.docker.compose.service=healthydata-api',
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  )
    .trim()
    .split(/\r?\n/)[0];
  if (!containerId) {
    return null;
  }
  return execFileSync(
    'docker',
    ['inspect', '--format', `{{ index .Config.Labels "${REVISION_LABEL}" }}`, containerId],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim();
}

export function checkStack(stackName, expected = remoteMainRevision()) {
  return compareRevisions({ stack: stackName, expected, running: runningRevision(stackName) });
}
