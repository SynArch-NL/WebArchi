// What the images that Archi draws of the reference models are made from (issue #389): the models,
// the views each has, the recipe that draws them, and the release of Archi it takes, which is the
// release of the pinned source (ADR-0001). `scripts/make-archi-images.mjs` draws them and records
// what it drew them from beside them (`RECORD_FILE`): the release, and a SHA-256 of every file that
// the build got, of the fonts that it took from elsewhere and the repository has too, and of every
// image. `archi-images.test.mjs` compares that with the files as they are, so a changed model,
// recipe, or font without new images fails, and so does an image that is not the one that was drawn.

import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { loadArchimateFile } from '../../packages/archimate-io/src/index.ts';
import { indexModel, isSubtypeOf } from '../../packages/core/src/index.ts';
import { REPO_ROOT } from './healthydata.mjs';

/** The images, a folder per model with `<view ID>.png`, their README, and what they came from. */
export const IMAGES_FOLDER = join(REPO_ROOT, 'tests/gui/fixtures/archi-images');
/** What the images were drawn from: a `DrawnFrom`, written by the command and never by hand. */
export const RECORD_FILE = join(IMAGES_FOLDER, 'drawn-from.json');
/** The Dockerfile of the recipe, with what it copies of its own. */
const RECIPE_FOLDER = 'scripts/archi-images';
/** The font that stands in for Segoe UI. */
const FONT_FOLDER = 'tests/gui/fixtures/fonts/selawik';
/**
 * The faces that stand in for Arial and Times New Roman. The build does not get these files: it draws
 * in those of Ubuntu's package, and the command takes them over from there (`facesToReplace`).
 * They are for the browser that draws WebArchi's side (#388).
 */
const PACKAGED_FONT_FOLDER = 'tests/gui/fixtures/fonts/liberation';

/**
 * @typedef {object} DrawnFrom
 * @property {string} archi the release of Archi that drew the images
 * @property {Record<string, string>} files the SHA-256 of every file of the build, and of the fonts
 *   that it took from a package, by its path in the repository
 * @property {Record<string, string>} images the SHA-256 of every image, by `<model>/<view ID>.png`
 */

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
 * The names of the images of every reference model, by the name of its folder.
 * @returns {Record<string, string[]>}
 */
export function allImages() {
  return Object.fromEntries(Object.keys(REFERENCE_MODELS).map((name) => [name, imagesOf(name)]));
}

/** @param {string} folder a folder of the repository */
const filesOf = (folder) => readdirSync(join(REPO_ROOT, folder)).sort();

/**
 * The files that the build gets, by their path in the build context, each with its path in the
 * repository: the recipe, the font, and the models. The build gets nothing else, so what is not
 * here cannot change an image.
 * @returns {Record<string, string>}
 */
export function buildFiles() {
  return Object.fromEntries([
    ...filesOf(RECIPE_FOLDER).map((file) => [file, `${RECIPE_FOLDER}/${file}`]),
    ...filesOf(FONT_FOLDER).map((file) => [`fonts/${file}`, `${FONT_FOLDER}/${file}`]),
    ...Object.entries(REFERENCE_MODELS).map(([name, file]) => [`models/${name}.archimate`, file]),
  ]);
}

/** @param {string} file */
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

/**
 * The SHA-256 of files of the repository, by their path in it.
 * @param {readonly string[]} files
 * @returns {Record<string, string>}
 */
export const hashesOf = (files) =>
  Object.fromEntries(files.map((file) => [file, sha256(join(REPO_ROOT, file))]));

/** The files of the fonts that the build takes from a package, by their path in the repository. */
export const packagedFonts = () =>
  filesOf(PACKAGED_FONT_FOLDER).map((file) => `${PACKAGED_FONT_FOLDER}/${file}`);

/**
 * The release of Archi that draws the images, and the files that they are drawn from, as they are now.
 * The hashes are the same on every system: `.gitattributes` gives a text file LF everywhere, as Git
 * stores it.
 * @returns {Pick<DrawnFrom, 'archi' | 'files'>}
 */
export function sourcesNow() {
  return {
    archi: archiReleaseOf(readFileSync(join(REPO_ROOT, RECIPE_FOLDER, 'Dockerfile'), 'utf8')),
    files: hashesOf([...Object.values(buildFiles()), ...packagedFonts()]),
  };
}

/**
 * The stored images as they are now.
 * @returns {DrawnFrom['images']}
 */
export function imagesNow() {
  return Object.fromEntries(
    Object.entries(allImages())
      .flatMap(([name, images]) => images.map((image) => `${name}/${image}`))
      .map((file) => [file, sha256(join(IMAGES_FOLDER, file))]),
  );
}

/**
 * Puts the images that were drawn in the place of the stored ones, and names those that changed. A
 * model without a folder gets one. It looks at everything first: when a model has no images, lacks
 * one, or has one too many, it changes no folder.
 * @param {string} drawn the folder with what was drawn, a folder per model
 * @param {string} stored the folder with the stored images, a folder per model
 * @param {Record<string, string[]>} expected the images that each model has
 * @returns {string[]} the images that are new or not the same, `<model>/<image>`
 */
export function replaceImages(drawn, stored, expected) {
  /** @param {string} folder */
  const filesOf = (folder) => (existsSync(folder) ? readdirSync(folder).sort() : []);
  for (const [name, images] of Object.entries(expected)) {
    const found = filesOf(join(drawn, name)).join(', ');
    if (found !== images.join(', ')) {
      throw new Error(
        `Archi drew ${found === '' ? 'nothing' : found} of ${name}, and its views are ${images.join(', ')}`,
      );
    }
  }
  const files = Object.entries(expected).flatMap(([name, images]) =>
    images.map((image) => `${name}/${image}`),
  );
  const changed = files.filter((file) => {
    const before = join(stored, file);
    return !existsSync(before) || !readFileSync(before).equals(readFileSync(join(drawn, file)));
  });
  for (const name of Object.keys(expected)) {
    const folder = join(stored, name);
    rmSync(folder, { recursive: true, force: true });
    cpSync(join(drawn, name), folder, { recursive: true });
  }
  return changed;
}

/**
 * The faces of the package that the images were drawn in that are not the same as the repository's, in
 * which the browser draws. It fails when the package lacks one that the repository has, so ask it
 * before anything is replaced.
 * @param {string} drawnIn the folder with the faces of the package
 * @param {string} stored the folder with the faces that the repository has of it
 * @returns {{ face: string, from: string, to: string }[]} each with its file in the package and in the
 *   repository
 */
export function facesToReplace(drawnIn, stored = join(REPO_ROOT, PACKAGED_FONT_FOLDER)) {
  const faces = readdirSync(stored).filter((file) => file.endsWith('.ttf'));
  const lacking = faces.filter((face) => !existsSync(join(drawnIn, face)));
  if (lacking.length > 0) {
    throw new Error(`The package of the build has no ${lacking.join(', ')}`);
  }
  return faces
    .map((face) => ({ face, from: join(drawnIn, face), to: join(stored, face) }))
    .filter(({ from, to }) => !readFileSync(from).equals(readFileSync(to)));
}

/**
 * Makes the build context: a copy of every file that the build gets, at its place.
 * @param {string} folder
 */
export function makeBuildContext(folder) {
  for (const [place, file] of Object.entries(buildFiles())) {
    mkdirSync(dirname(join(folder, place)), { recursive: true });
    cpSync(join(REPO_ROOT, file), join(folder, place));
  }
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
