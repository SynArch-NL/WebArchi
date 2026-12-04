// HealthyData always follows the current `main` of the online repository
// (docs/development-agreements.md §10). This module manages the clone in .cache/healthydata
// and compares the revision of running stacks with origin/main. For a readiness run against a
// phase branch of HealthyData, the smoke stack may follow another branch instead
// (WEBARCHI_HEALTHYDATA_REF, see healthyDataBranch); the preview, the production stack and the
// demo always follow main.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** The variable that names another folder than the checkout's .cache/ ({@link cacheDirectory}). */
export const CACHE_DIR_VARIABLE = 'WEBARCHI_CACHE_DIR';

/**
 * The folder of the scripts' local state: `.cache/` of the checkout. WEBARCHI_CACHE_DIR names
 * another one, an absolute path, for the tests that run a script itself with a temporary folder
 * and a stand-in for Docker (scripts/lib/stack-command.test.mjs), so that they never read or write
 * the files of the stacks of this checkout. It is no setting of an installation: the compose files
 * build HealthyData from the checkout's own .cache/healthydata, so a stack is never started with it.
 */
export function cacheDirectory(env = process.env, repoRoot = REPO_ROOT) {
  const named = env[CACHE_DIR_VARIABLE] ?? '';
  if (named === '') {
    return join(repoRoot, '.cache');
  }
  if (!isAbsolute(named)) {
    throw new Error(`${CACHE_DIR_VARIABLE} must be an absolute path, not "${named}"`);
  }
  return resolve(named);
}

export const CACHE_DIR = cacheDirectory();
export const HEALTHYDATA_DIR = join(CACHE_DIR, 'healthydata');
export const HEALTHYDATA_STATE_FILE = join(CACHE_DIR, 'healthydata.json');
export const HEALTHYDATA_BRANCH = 'main';
export const HEALTHYDATA_REF_VARIABLE = 'WEBARCHI_HEALTHYDATA_REF';
export const DEFAULT_HEALTHYDATA_REPO_URL = 'git@github.com:SynArch-NL/HealthyData.git';
export const REVISION_LABEL = 'org.opencontainers.image.revision';

export const STACKS = {
  preview: {
    project: 'webarchi-preview',
    composeFile: join(REPO_ROOT, 'infra', 'docker', 'docker-compose.preview.yml'),
    appApiUrl: 'http://localhost:3200',
    // The web over TLS (ADR-0016); on this machine by localhost, on the network by its DNS name.
    webUrl: 'https://localhost:5273',
  },
  test: {
    project: 'webarchi-smoke',
    composeFile: join(REPO_ROOT, 'infra', 'docker', 'docker-compose.test.yml'),
    appApiUrl: 'http://localhost:3201',
    webUrl: 'https://localhost:5274',
  },
  // Behind the reverse proxy on its host (issue #137): the web alone is published, on the loopback
  // interface; the app-api is reached through it (scripts/lib/production.mjs).
  production: {
    project: 'webarchi-production',
    composeFile: join(REPO_ROOT, 'infra', 'docker', 'docker-compose.production.yml'),
    appApiUrl: null,
    webUrl: 'https://127.0.0.1:5275',
  },
  // Production's twin beside it on its host (issue #286), on a port and subnets of its own.
  demo: {
    project: 'webarchi-demo',
    composeFile: join(REPO_ROOT, 'infra', 'docker', 'docker-compose.demo.yml'),
    appApiUrl: null,
    webUrl: 'https://127.0.0.1:5276',
  },
};

/**
 * The HealthyData branch asked for in WEBARCHI_HEALTHYDATA_REF (`feat/x` or `origin/feat/x`), or
 * `main` without one. For the readiness confirmation that HealthyData asks of its consumers before
 * it merges a phase (docs/healthydata-authentication-plan.md, section 5); results against another
 * branch than main say nothing about WebArchi's main.
 */
export function requestedHealthyDataBranch(env = process.env) {
  const value = (env[HEALTHYDATA_REF_VARIABLE] ?? '').trim().replace(/^origin\//, '');
  if (value === '') {
    return HEALTHYDATA_BRANCH;
  }
  if (
    !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(value) ||
    value.includes('..') ||
    value.includes('//') ||
    value.endsWith('/') ||
    value.endsWith('.lock')
  ) {
    throw new Error(`${HEALTHYDATA_REF_VARIABLE}="${value}" is not a branch name`);
  }
  return value;
}

/**
 * The HealthyData branch a stack follows: the smoke stack as asked, the preview, the production
 * stack and the demo always main.
 */
export function healthyDataBranch(stackName, env = process.env) {
  return stackName === 'test' ? requestedHealthyDataBranch(env) : HEALTHYDATA_BRANCH;
}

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

/** Compares the revision of a running HealthyData container with origin/<branch>. */
export function compareRevisions({ stack, expected, running, branch = HEALTHYDATA_BRANCH }) {
  if (running === null) {
    return { ok: false, running: false, message: `${stack}: HealthyData is not running` };
  }
  if (running === expected) {
    return {
      ok: true,
      running: true,
      message: `${stack}: HealthyData runs origin/${branch} (${short(expected)})`,
    };
  }
  return {
    ok: false,
    running: true,
    message:
      `${stack}: HealthyData runs ${running ? short(running) : 'an unlabelled image'}, ` +
      `but origin/${branch} is ${short(expected)}. ` +
      `Run the stack update to follow ${branch}.`,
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
 * Brings .cache/healthydata to origin/<branch> (main unless WEBARCHI_HEALTHYDATA_REF asks for
 * another). The clone is owned by this script: local changes in it are discarded.
 */
export function syncHealthyData({
  repoUrl = process.env.HEALTHYDATA_REPO_URL ?? DEFAULT_HEALTHYDATA_REPO_URL,
  branch = requestedHealthyDataBranch(),
  log = console.log,
} = {}) {
  const cloned = !existsSync(join(HEALTHYDATA_DIR, '.git'));
  if (cloned) {
    log(`Cloning HealthyData (${HEALTHYDATA_BRANCH}) into .cache/healthydata ...`);
    mkdirSync(CACHE_DIR, { recursive: true });
    git(['clone', '--branch', HEALTHYDATA_BRANCH, '--single-branch', repoUrl, HEALTHYDATA_DIR]);
  }
  if (!cloned || branch !== HEALTHYDATA_BRANCH) {
    log(`Fetching HealthyData origin/${branch} ...`);
    git(['fetch', '--prune', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`], {
      cwd: HEALTHYDATA_DIR,
    });
  }

  git(['checkout', '--force', '--detach', `origin/${branch}`], {
    cwd: HEALTHYDATA_DIR,
  });
  git(['clean', '-ffdx'], { cwd: HEALTHYDATA_DIR });

  const state = {
    branch,
    revision: git(['rev-parse', 'HEAD'], { cwd: HEALTHYDATA_DIR }),
    nodeImage: parseDockerfileBaseImage(readFileSync(join(HEALTHYDATA_DIR, 'Dockerfile'), 'utf8')),
    syncedAt: new Date().toISOString(),
  };
  writeFileSync(HEALTHYDATA_STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
  log(`HealthyData at origin/${branch} ${short(state.revision)}`);
  return state;
}

export function readSyncState() {
  if (!existsSync(HEALTHYDATA_STATE_FILE)) {
    return null;
  }
  return JSON.parse(readFileSync(HEALTHYDATA_STATE_FILE, 'utf8'));
}

/** Current commit of a branch (default main) on the online repository. */
export function remoteRevision({
  repoUrl = process.env.HEALTHYDATA_REPO_URL ?? DEFAULT_HEALTHYDATA_REPO_URL,
  branch = HEALTHYDATA_BRANCH,
} = {}) {
  const ref = `refs/heads/${branch}`;
  const output = existsSync(join(HEALTHYDATA_DIR, '.git'))
    ? git(['ls-remote', 'origin', ref], { cwd: HEALTHYDATA_DIR })
    : git(['ls-remote', repoUrl, ref]);
  return parseLsRemote(output, ref);
}

/**
 * The ID of the running container of a service of a stack, or null; with `all`, also of a
 * container that has exited (a one-shot service's).
 */
export function serviceContainer(stackName, service, { all = false } = {}) {
  const stack = STACKS[stackName];
  const containerId = execFileSync(
    'docker',
    [
      'ps',
      ...(all ? ['--all'] : []),
      '--quiet',
      '--filter',
      `label=com.docker.compose.project=${stack.project}`,
      '--filter',
      `label=com.docker.compose.service=${service}`,
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  )
    .trim()
    .split(/\r?\n/)[0];
  return containerId || null;
}

/** Revision label of the running HealthyData container of a stack, or null. */
export function runningRevision(stackName) {
  const containerId = serviceContainer(stackName, 'healthydata-api');
  if (!containerId) {
    return null;
  }
  return execFileSync(
    'docker',
    ['inspect', '--format', `{{ index .Config.Labels "${REVISION_LABEL}" }}`, containerId],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim();
}

/** Compares a running stack with the branch it follows (healthyDataBranch). */
export function checkStack(
  stackName,
  expected = remoteRevision({ branch: healthyDataBranch(stackName) }),
) {
  return compareRevisions({
    stack: stackName,
    expected,
    running: runningRevision(stackName),
    branch: healthyDataBranch(stackName),
  });
}
