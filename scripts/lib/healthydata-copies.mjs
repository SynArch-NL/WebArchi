// The shell scripts that are copies of HealthyData's (infra/docker/README.md, "The scripts, copied
// from HealthyData"): the stacks bake them into their own images, so a change of HealthyData's file
// does not reach them by itself. Every start and update of a stack compares the copies with the
// HealthyData that it is about to build, after the sync, and refuses a difference before any
// container changes (#320).

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The folder of the copies, relative to the repository root. */
export const COPIES_DIR = 'infra/docker/pki';

/**
 * Each copy, by its file name in {@link COPIES_DIR}, with the path of HealthyData's file in its
 * repository.
 * @type {Readonly<Record<string, string>>}
 */
export const HEALTHYDATA_COPIES = Object.freeze({
  '10-onedb-schema.sh': 'docker/postgres/initdb/10-onedb-schema.sh',
  '20-onedb-roles.sh': 'docker/postgres/initdb/20-onedb-roles.sh',
  '30-pg-hba.sh': 'docker/postgres/initdb/30-pg-hba.sh',
  'ca-entrypoint.sh': 'scripts/pki/ca-entrypoint.sh',
  'issue-and-renew.sh': 'scripts/pki/issue-and-renew.sh',
  'pg-hba.sh': 'scripts/pki/pg-hba.sh',
  'wait-for-files.sh': 'scripts/pki/wait-for-files.sh',
});

/** The files of {@link COPIES_DIR} that are WebArchi's own, and compared with nothing. */
export const OWN_SCRIPTS = Object.freeze(['acme-issue-and-renew.sh']);

/**
 * @typedef {{ copy: string, source: string, problem: 'differs' | 'missing in HealthyData' | 'missing here',
 *   diff: string }} CopyDifference
 */

/**
 * HealthyData's file as its commit stores it, or null when the commit has none: the bytes of the
 * blob, whatever line ends the working copy of the clone got.
 * @param {string} healthyDataDir
 * @param {string} path
 * @returns {Buffer | null}
 */
function committedFile(healthyDataDir, path) {
  const result = spawnSync('git', ['show', `HEAD:${path}`], {
    cwd: healthyDataDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error !== undefined) {
    throw result.error;
  }
  return result.status === 0 ? result.stdout : null;
}

/**
 * What differs between HealthyData's file in the clone and the copy, as `git diff` prints it.
 * @param {string} from
 * @param {string} to
 */
function diffOf(from, to) {
  const result = spawnSync('git', ['diff', '--no-index', '--no-color', '--', from, to], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return result.status === 1 ? result.stdout.trimEnd() : '';
}

/**
 * Compares every copy with the HealthyData clone at the commit it has checked out.
 * @param {{ repoRoot: string, healthyDataDir: string, copies?: Readonly<Record<string, string>> }} folders
 * @returns {CopyDifference[]}
 */
export function compareCopies({ repoRoot, healthyDataDir, copies = HEALTHYDATA_COPIES }) {
  /** @type {CopyDifference[]} */
  const differences = [];
  for (const [name, source] of Object.entries(copies)) {
    const copy = `${COPIES_DIR}/${name}`;
    const theirs = committedFile(healthyDataDir, source);
    const ours = existsSync(join(repoRoot, copy)) ? readFileSync(join(repoRoot, copy)) : null;
    if (theirs === null) {
      differences.push({ copy, source, problem: 'missing in HealthyData', diff: '' });
    } else if (ours === null) {
      differences.push({ copy, source, problem: 'missing here', diff: '' });
    } else if (!theirs.equals(ours)) {
      differences.push({
        copy,
        source,
        problem: 'differs',
        diff: diffOf(join(healthyDataDir, source), join(repoRoot, copy)),
      });
    }
  }
  return differences;
}

/**
 * The differences as one message, or null without any.
 * @param {CopyDifference[]} differences
 * @param {{ branch: string, revision: string }} healthyData
 */
export function describeDifferences(differences, { branch, revision }) {
  if (differences.length === 0) {
    return null;
  }
  const at = `HealthyData origin/${branch} (${revision.slice(0, 7)})`;
  const lines = differences.map(({ copy, source, problem, diff }) => {
    if (problem === 'missing in HealthyData') {
      return `- ${copy}: ${at} has no ${source} any more`;
    }
    if (problem === 'missing here') {
      return `- ${copy} is missing; it is the copy of ${source}`;
    }
    return `- ${copy} is not ${source} of ${at}:\n${diff}`;
  });
  return (
    `${differences.length} of the shell scripts copied from HealthyData ` +
    `${differences.length === 1 ? 'differs' : 'differ'} from ${at}:\n${lines.join('\n')}\n` +
    'Bring the copies up to date in a pull request (infra/docker/README.md, "The scripts, copied ' +
    'from HealthyData").'
  );
}

/**
 * The revision that the clone has checked out.
 * @param {string} healthyDataDir
 */
export function cloneRevision(healthyDataDir) {
  return execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: healthyDataDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}
