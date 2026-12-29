// Draws the images of the reference models again (tests/gui/fixtures/archi-images/): the image that
// Archi itself makes of every view, by its Linux build in a build of scripts/archi-images/Dockerfile.
// It needs Docker with BuildKit and the network, no display, and no installation of Archi.
//
//   pnpm make:archi-images
//
// The images are frozen fixtures: draw them again only deliberately, for a newer release of Archi
// (with the pinned source, ADR-0001) or a changed reference model, and look at every one that
// changes. A build that draws no image of a view, or one too many, changes no fixture.

import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  FONT_FOLDER,
  IMAGES_FOLDER,
  imagesOf,
  RECIPE_FOLDER,
  REFERENCE_MODELS,
} from './lib/archi-images.mjs';
import { REPO_ROOT } from './lib/healthydata.mjs';

const folder = mkdtempSync(join(tmpdir(), 'webarchi-archi-images-'));
try {
  const context = join(folder, 'context');
  const drawn = join(folder, 'drawn');
  cpSync(RECIPE_FOLDER, context, { recursive: true });
  cpSync(FONT_FOLDER, join(context, 'fonts'), { recursive: true });
  mkdirSync(join(context, 'models'));
  for (const [name, file] of Object.entries(REFERENCE_MODELS)) {
    copyFileSync(join(REPO_ROOT, file), join(context, 'models', `${name}.archimate`));
  }

  const build = spawnSync(
    'docker',
    [
      'build',
      ...['--platform', 'linux/amd64'],
      ...['--progress', 'plain'],
      ...['--output', `type=local,dest=${drawn}`],
      context,
    ],
    { stdio: 'inherit' },
  );
  if (build.status !== 0) {
    throw new Error(`docker build failed: ${build.error?.message ?? `exit ${build.status}`}`);
  }

  for (const name of Object.keys(REFERENCE_MODELS)) {
    const expected = imagesOf(name).join(', ');
    const found = readdirSync(join(drawn, name)).sort().join(', ');
    if (found !== expected) {
      throw new Error(`Archi drew ${found} of ${name}, and its views are ${expected}`);
    }
  }

  let changed = 0;
  for (const name of Object.keys(REFERENCE_MODELS)) {
    const target = join(IMAGES_FOLDER, name);
    const before = new Map(
      readdirSync(target).map((image) => [image, readFileSync(join(target, image))]),
    );
    rmSync(target, { recursive: true });
    cpSync(join(drawn, name), target, { recursive: true });
    for (const image of imagesOf(name)) {
      if (before.get(image)?.equals(readFileSync(join(target, image))) !== true) {
        changed += 1;
        console.log(`Changed: ${name}/${image}`);
      }
    }
  }
  console.log(`${changed} images changed in ${IMAGES_FOLDER}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  rmSync(folder, { recursive: true, force: true });
}
