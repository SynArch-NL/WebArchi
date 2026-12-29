// Draws the images of the reference models again (tests/gui/fixtures/archi-images/): the image that
// Archi itself makes of every view, by its Linux build in a build of scripts/archi-images/Dockerfile.
// It needs Docker with BuildKit and the network, no display, and no installation of Archi.
//
//   pnpm make:archi-images
//
// The images are frozen fixtures: draw them again only deliberately, for a newer release of Archi
// (with the pinned source, ADR-0001) or a changed reference model, and look at every one that
// changes. A build that draws no image of a view, or one too many, or that lacks a face of Liberation
// that the repository has, changes no fixture. Beside the images, it takes over those faces from the
// build, for the browser that draws WebArchi's side. Last, it writes what it drew the images from
// (drawn-from.json), which archi-images.test.mjs holds the files to.

import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  allImages,
  facesToReplace,
  hashesOf,
  IMAGES_FOLDER,
  imagesNow,
  makeBuildContext,
  packagedFonts,
  RECORD_FILE,
  replaceImages,
  sourcesNow,
} from './lib/archi-images.mjs';

const folder = mkdtempSync(join(tmpdir(), 'webarchi-archi-images-'));
try {
  const context = join(folder, 'context');
  const drawn = join(folder, 'drawn');
  const expected = allImages();
  // Before the build, which takes minutes: a file that changes meanwhile is not in the images.
  const sources = sourcesNow();
  makeBuildContext(context);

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

  const faces = facesToReplace(join(drawn, 'liberation'));
  const changed = replaceImages(join(drawn, 'images'), IMAGES_FOLDER, expected);
  for (const { from, to } of faces) {
    cpSync(from, to);
  }
  // The faces that it took over are those that the images were drawn in.
  const files = { ...sources.files, ...hashesOf(packagedFonts()) };
  const record = { ...sources, files, images: imagesNow() };
  writeFileSync(RECORD_FILE, `${JSON.stringify(record, null, 2)}\n`);
  for (const image of changed) {
    console.log(`Changed: ${image}`);
  }
  console.log(`${changed.length} images changed in ${IMAGES_FOLDER}`);
  for (const { face } of faces) {
    console.log(`Changed, from the package that the images were drawn in: ${face}`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  rmSync(folder, { recursive: true, force: true });
}
