// The shell scripts copied from HealthyData and their comparison with the clone
// (scripts/lib/healthydata-copies.mjs, #320). scripts/lib/stack-command.test.mjs runs a start that
// the comparison refuses.

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  COPIES_DIR,
  HEALTHYDATA_COPIES,
  OWN_SCRIPTS,
  cloneRevision,
  compareCopies,
  describeDifferences,
} from './healthydata-copies.mjs';
import { REPO_ROOT } from './healthydata.mjs';

/** @type {string[]} */
const folders = [];
afterEach(() => {
  for (const folder of folders.splice(0)) {
    rmSync(folder, { recursive: true, force: true });
  }
});

/**
 * A HealthyData with the given files committed, and a checkout of WebArchi with the given copies.
 * @param {{ theirs: Record<string, string>, ours: Record<string, string>, workingCopy?: Record<string, string> }} files
 */
function folderPair({ theirs, ours, workingCopy = {} }) {
  const healthyDataDir = mkdtempSync(join(tmpdir(), 'webarchi-copies-healthydata-'));
  const repoRoot = mkdtempSync(join(tmpdir(), 'webarchi-copies-repo-'));
  folders.push(healthyDataDir, repoRoot);
  /**
   * @param {string} root
   * @param {Record<string, string>} files
   */
  const write = (root, files) => {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
    }
  };
  /** @param {...string} args */
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: healthyDataDir,
      stdio: 'pipe',
      env: {
        PATH: process.env.PATH,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_SYSTEM: '/dev/null',
        GIT_AUTHOR_NAME: 'test',
        GIT_AUTHOR_EMAIL: 'test@example.org',
        GIT_COMMITTER_NAME: 'test',
        GIT_COMMITTER_EMAIL: 'test@example.org',
      },
    });
  write(healthyDataDir, { 'README.md': 'stand-in\n', ...theirs });
  git('init', '--quiet', '--initial-branch', 'main');
  git('add', '.');
  git('commit', '--quiet', '--message', 'stand-in');
  // What the working copy holds beside the commit does not count.
  write(healthyDataDir, workingCopy);
  write(
    repoRoot,
    Object.fromEntries(Object.entries(ours).map(([name, text]) => [`${COPIES_DIR}/${name}`, text])),
  );
  return { repoRoot, healthyDataDir };
}

const COPIES = { 'a.sh': 'scripts/pki/a.sh', 'b.sh': 'docker/initdb/b.sh' };

describe('the list of the copies', () => {
  it('names every shell script of the folder, or lists it as WebArchi own', () => {
    const files = readdirSync(join(REPO_ROOT, COPIES_DIR)).sort();
    expect([...Object.keys(HEALTHYDATA_COPIES), ...OWN_SCRIPTS].sort()).toEqual(files);
    expect(Object.keys(HEALTHYDATA_COPIES)).toHaveLength(7);
  });

  it('is what the document of the stacks names', () => {
    const readme = readFileSync(join(REPO_ROOT, 'infra/docker/README.md'), 'utf8');
    for (const name of Object.keys(HEALTHYDATA_COPIES)) {
      expect(readme, name).toContain(`\`pki/${name}\``);
    }
    expect(readme).toContain('scripts/lib/healthydata-copies.mjs');
  });
});

describe('the comparison of the copies with the clone', () => {
  it('finds nothing when every copy has the bytes of the commit', () => {
    const pair = folderPair({
      theirs: { 'scripts/pki/a.sh': '#!/bin/sh\necho a\n', 'docker/initdb/b.sh': 'echo b\n' },
      ours: { 'a.sh': '#!/bin/sh\necho a\n', 'b.sh': 'echo b\n' },
    });
    expect(compareCopies({ ...pair, copies: COPIES })).toEqual([]);
    expect(describeDifferences([], { branch: 'main', revision: 'abcdef0123' })).toBeNull();
  });

  it('reads the commit, not what the working copy of the clone holds', () => {
    const pair = folderPair({
      theirs: { 'scripts/pki/a.sh': 'echo a\n', 'docker/initdb/b.sh': 'echo b\n' },
      ours: { 'a.sh': 'echo a\n', 'b.sh': 'echo b\n' },
      workingCopy: { 'scripts/pki/a.sh': 'echo a\r\n' },
    });
    expect(compareCopies({ ...pair, copies: COPIES })).toEqual([]);
  });

  it('names a copy that differs, with the lines', () => {
    const pair = folderPair({
      theirs: { 'scripts/pki/a.sh': 'echo a\necho new\n', 'docker/initdb/b.sh': 'echo b\n' },
      ours: { 'a.sh': 'echo a\n', 'b.sh': 'echo b\n' },
    });
    const differences = compareCopies({ ...pair, copies: COPIES });
    expect(differences).toHaveLength(1);
    expect(differences[0]).toMatchObject({
      copy: 'infra/docker/pki/a.sh',
      source: 'scripts/pki/a.sh',
      problem: 'differs',
    });
    expect(differences[0]?.diff).toContain('-echo new');
    const message = describeDifferences(differences, {
      branch: 'main',
      revision: cloneRevision(pair.healthyDataDir),
    });
    expect(message).toMatch(
      /^1 of the shell scripts copied from HealthyData differs from HealthyData origin\/main \([0-9a-f]{7}\):/,
    );
    expect(message).toContain('- infra/docker/pki/a.sh is not scripts/pki/a.sh of HealthyData');
    expect(message).toContain('-echo new');
    expect(message).toContain('infra/docker/README.md');
  });

  it('finds a difference of one byte: a line end, a last newline', () => {
    for (const ours of ['echo a\r\n', 'echo a', 'echo a\n\n']) {
      const pair = folderPair({
        theirs: { 'scripts/pki/a.sh': 'echo a\n', 'docker/initdb/b.sh': 'echo b\n' },
        ours: { 'a.sh': ours, 'b.sh': 'echo b\n' },
      });
      expect(compareCopies({ ...pair, copies: COPIES }), JSON.stringify(ours)).toHaveLength(1);
    }
  });

  it('names a file that HealthyData no longer has, and a copy that is gone', () => {
    const pair = folderPair({
      theirs: { 'scripts/pki/a.sh': 'echo a\n' },
      ours: { 'b.sh': 'echo b\n' },
    });
    const differences = compareCopies({ ...pair, copies: COPIES });
    expect(differences.map(({ copy, problem }) => [copy, problem])).toEqual([
      ['infra/docker/pki/a.sh', 'missing here'],
      ['infra/docker/pki/b.sh', 'missing in HealthyData'],
    ]);
    const message = describeDifferences(differences, { branch: 'main', revision: 'abcdef0123' });
    expect(message).toContain('2 of the shell scripts copied from HealthyData differ from');
    expect(message).toContain('has no docker/initdb/b.sh any more');
    expect(message).toContain('infra/docker/pki/a.sh is missing');
  });
});
