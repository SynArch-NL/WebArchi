// The HealthyData API's image is built from the clone `.cache/healthydata` with WebArchi's own
// Dockerfile (#196): Docker reads the Dockerfile's own ignore file beside it instead of the clone's
// `.dockerignore`, which leaves out the whole working copy. Each stack builds with that Dockerfile,
// the ignore file is beside it, and it leaves out what the image must not hold but keeps what the
// Dockerfile copies.

import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { REPO_ROOT } from './healthydata.mjs';

const STACKS = [
  'infra/docker/docker-compose.test.yml',
  'infra/docker/docker-compose.preview.yml',
  'infra/docker/docker-compose.production.yml',
  'infra/docker/docker-compose.demo.yml',
];

/**
 * The Dockerfile of a stack's HealthyData API, as a path from the repository's root.
 * @param {string} file
 */
function healthydataDockerfile(file) {
  const compose = parse(readFileSync(join(REPO_ROOT, file), 'utf8'), { merge: true });
  const build = compose.services['healthydata-api']?.build;
  const context = join(dirname(file), build.context);
  return { context, dockerfile: join(context, build.dockerfile) };
}

/**
 * The patterns of an ignore file, without its comments and empty lines.
 * @param {string} path
 */
function patterns(path) {
  return readFileSync(join(REPO_ROOT, path), 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
}

/**
 * Whether a pattern of the ignore file leaves out a path of the clone (literal or `*` globs).
 * @param {string} pattern
 * @param {string} path
 */
function leavesOut(pattern, path) {
  const expression = new RegExp(
    `^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}(/.*)?$`,
  );
  return expression.test(path);
}

describe("the HealthyData API's build (#196)", () => {
  for (const file of STACKS) {
    it(`builds ${basename(file)}'s HealthyData from the clone with the Dockerfile that has its own ignore file`, () => {
      const { context, dockerfile } = healthydataDockerfile(file);
      expect(context).toBe('.cache/healthydata');
      expect(dockerfile).toBe('infra/docker/healthydata.Dockerfile');
      expect(existsSync(join(REPO_ROOT, `${dockerfile}.dockerignore`))).toBe(true);
    });
  }

  const ignored = patterns('infra/docker/healthydata.Dockerfile.dockerignore');

  it('leaves out Git data, environment files, keys, and built output', () => {
    for (const path of [
      '.git',
      '.git/config',
      '.env',
      '.env.local',
      '.pki/client.key',
      'node_modules/x',
      'dist/main.js',
    ]) {
      expect(
        ignored.some((pattern) => leavesOut(pattern, path)),
        path,
      ).toBe(true);
    }
  });

  it('keeps the package files and the sources that the Dockerfile copies and builds', () => {
    expect(ignored).not.toContain('*');
    for (const path of [
      'package.json',
      'package-lock.json',
      'tsconfig.json',
      'tsconfig.build.json',
      'src/main.ts',
      'sql/schema.sql',
    ]) {
      expect(
        ignored.some((pattern) => leavesOut(pattern, path)),
        path,
      ).toBe(false);
    }
  });
});
