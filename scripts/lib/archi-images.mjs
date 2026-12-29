// What the images that Archi draws of the reference models are made from (issue #389): the models,
// the views each has, the recipe that draws them, and the release of Archi it takes, which is the
// release of the pinned source (ADR-0001). `scripts/make-archi-images.mjs` draws them, and
// `archi-images.test.mjs` holds the stored images to the models and the recipe to the source.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadArchimateFile } from '../../packages/archimate-io/src/index.ts';
import { indexModel, isSubtypeOf } from '../../packages/core/src/index.ts';
import { REPO_ROOT } from './healthydata.mjs';

/** The images, a folder per model with `<view ID>.png`, and their README. */
export const IMAGES_FOLDER = join(REPO_ROOT, 'tests/gui/fixtures/archi-images');
/** The Dockerfile of the recipe, with what it copies of its own. */
export const RECIPE_FOLDER = join(REPO_ROOT, 'scripts/archi-images');
/** The font that stands in for Segoe UI. */
export const FONT_FOLDER = join(REPO_ROOT, 'tests/gui/fixtures/fonts/selawik');

/**
 * The reference models, by the name of their folder of images.
 * @type {Readonly<Record<string, string>>}
 */
export const REFERENCE_MODELS = Object.freeze({
  archisurance: 'packages/semantic-install/assets/generated/Archisurance.archimate',
  'kitchen-sink': 'packages/archimate-io/test/fixtures/kitchen-sink/kitchen-sink.saved.archimate',
  'fan-router': 'packages/notation/test/fixtures/fan-router.archimate',
  formatting: 'packages/notation/test/fixtures/formatting/formatting.archimate',
});

/**
 * The names of the images that a reference model has: one for every view of it, sorted.
 * @param {string} name a key of `REFERENCE_MODELS`
 */
export function imagesOf(name) {
  const file = REFERENCE_MODELS[name];
  if (file === undefined) {
    throw new Error(`No reference model is called ${name}`);
  }
  const { model } = loadArchimateFile(readFileSync(join(REPO_ROOT, file)));
  return [...indexModel(model).byId.values()]
    .filter((object) => isSubtypeOf(object.eClass, 'DiagramModel'))
    .map((view) => `${view.id}.png`)
    .sort();
}

/**
 * The release of Archi that the recipe downloads, from the address in its Dockerfile.
 * @param {string} dockerfile its text
 */
export function archiReleaseOf(dockerfile) {
  const [, release] = /\/Archi-Linux64-(\d+\.\d+\.\d+)\.tgz/.exec(dockerfile) ?? [];
  if (release === undefined) {
    throw new Error('The Dockerfile downloads no Linux build of Archi');
  }
  return release;
}

/** The release of Archi that the pinned source is, from the manifest of its editor plug-in. */
export function pinnedArchiRelease() {
  const manifest = 'archi-master/com.archimatetool.editor/META-INF/MANIFEST.MF';
  const [, release] =
    /^Bundle-Version: (\d+\.\d+\.\d+)/m.exec(readFileSync(join(REPO_ROOT, manifest), 'utf8')) ?? [];
  if (release === undefined) {
    throw new Error(`${manifest} names no version`);
  }
  return release;
}
