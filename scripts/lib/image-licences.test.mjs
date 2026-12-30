// The licence of WebArchi and the notices of what it derives from others, in the images that hold its
// code (#666, ADR-0023): those that a stack builds from the root of this repository. The other images
// are Trilibre's, and published ones with the entrypoint scripts of `infra/docker/pki`.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { readCompose } from './compose-parity.mjs';
import { REPO_ROOT } from './healthydata.mjs';
import { dockerignorePatterns, leftOutOfBuild } from './production.mjs';

const FILES = ['LICENSE', 'THIRD_PARTY_NOTICES.md'];

/** @typedef {{ services: Record<string, { build?: { context: string, dockerfile: string } }> }} Compose */

/** The Dockerfiles that a stack builds with the root of this repository as the context. */
const dockerfiles = readdirSync(join(REPO_ROOT, 'infra/docker'))
  .filter((name) => /^docker-compose\..*\.yml$/.test(name))
  .flatMap((name) => Object.values(/** @type {Compose} */ (readCompose(name)).services))
  .flatMap(({ build }) => (build?.context === '../..' ? [build.dockerfile] : []))
  .filter((dockerfile, at, all) => all.indexOf(dockerfile) === at)
  .toSorted();

describe("the images with this repository's code", () => {
  it('are the web, the app-api, the installation, and the mock provider of the smoke stack', () => {
    expect(dockerfiles).toEqual([
      'apps/app-api/Dockerfile',
      'apps/web/Dockerfile',
      'infra/docker/oidc-mock/Dockerfile',
      'infra/docker/semantic-install.Dockerfile',
    ]);
  });

  it.each(dockerfiles)('hold LICENSE and THIRD_PARTY_NOTICES.md: %s', (dockerfile) => {
    // The last stage is the image; what a stage before it holds does not count.
    const image = readFileSync(join(REPO_ROOT, dockerfile), 'utf8')
      .split(/^FROM /m)
      .at(-1);
    // The web's folder of licences is the one that nginx serves.
    const target = dockerfile === 'apps/web/Dockerfile' ? '/usr/share/nginx/html/licences/' : './';
    expect(image?.split('\n')).toContain(`COPY ${FILES.join(' ')} ${target}`);
  });

  it('find both files in the build context', () => {
    const patterns = dockerignorePatterns(readFileSync(join(REPO_ROOT, '.dockerignore'), 'utf8'));
    for (const file of FILES) {
      expect(existsSync(join(REPO_ROOT, file)), file).toBe(true);
      expect(leftOutOfBuild(file, patterns), file).toBe(false);
    }
  });
});
