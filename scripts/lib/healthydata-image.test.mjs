// The HealthyData API's image is HealthyData's reference image (#536, HealthyData ADR 0010): each
// stack builds the clone `.cache/healthydata` with HealthyData's own Dockerfile and runs the image
// as built, as its unprivileged user, and WebArchi keeps no Dockerfile of its own for it.
// HealthyData's `.dockerignore` decides what of the clone reaches the build. The sidecars of
// HealthyData's certificates hand the key files to the image's user, which cannot read a key of
// root's with mode 0600.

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

/** The uid:gid of the user `node` in HealthyData's image. */
const IMAGE_USER = '1000:1000';

/** @param {string} file */
function services(file) {
  return parse(readFileSync(join(REPO_ROOT, file), 'utf8'), { merge: true }).services;
}

describe("the HealthyData API's image (#536)", () => {
  for (const file of STACKS) {
    it(`builds ${basename(file)}'s HealthyData with HealthyData's own Dockerfile and runs it as built`, () => {
      const api = services(file)['healthydata-api'];
      expect(join(dirname(file), api.build.context)).toBe('.cache/healthydata');
      expect(api.build.dockerfile).toBe('Dockerfile');
      expect(api.build.args).toBeUndefined();
      for (const key of ['command', 'entrypoint', 'user', 'working_dir']) {
        expect(api[key], key).toBeUndefined();
      }
      // Only production refuses HealthyData's development switches; a deployment keeps the image's.
      expect(api.environment?.NODE_ENV).toBeUndefined();
    });

    it(`hands the key files of ${basename(file)}'s HealthyData to the image's user`, () => {
      const all = services(file);
      for (const sidecar of ['healthydata-api-cert', 'healthydata-db-cert']) {
        expect(all[sidecar].environment.CERT_OWNER, sidecar).toBe(IMAGE_USER);
      }
    });
  }

  it('keeps no Dockerfile or ignore file of its own for HealthyData', () => {
    expect(existsSync(join(REPO_ROOT, 'infra/docker/healthydata.Dockerfile'))).toBe(false);
    expect(existsSync(join(REPO_ROOT, 'infra/docker/healthydata.Dockerfile.dockerignore'))).toBe(
      false,
    );
  });
});
