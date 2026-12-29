// The images that Archi drew of the reference models (issue #389) belong to the models and to the
// pinned source: every view has its image and no image is without its view; the models, the recipe,
// and the fonts are those that the images were drawn from, and the images those that were drawn; and
// the release that drew them is the one of archi-master/, so that a newer Archi comes with both or
// not at all (ADR-0001).

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  archiReleaseOf,
  buildFiles,
  IMAGES_FOLDER,
  imagesNow,
  imagesOf,
  makeBuildContext,
  packagedFonts,
  pinnedArchiRelease,
  RECORD_FILE,
  REFERENCE_MODELS,
  replaceImages,
  replacePackagedFonts,
  sourcesNow,
} from './archi-images.mjs';
import { REPO_ROOT } from './healthydata.mjs';

/** @type {import('./archi-images.mjs').DrawnFrom} */
const record = JSON.parse(readFileSync(RECORD_FILE, 'utf8'));
const DRAW_AGAIN = 'draw the images again (pnpm make:archi-images) and look at what changed';

describe("Archi's images of the reference models", () => {
  it.each(Object.keys(REFERENCE_MODELS))('has one of every view of %s, and no other', (name) => {
    expect(readdirSync(join(IMAGES_FOLDER, name)).sort()).toEqual(imagesOf(name));
  });

  it('has a folder for each reference model, beside the README and the record', () => {
    expect(readdirSync(IMAGES_FOLDER).sort()).toEqual(
      ['README.md', 'drawn-from.json', ...Object.keys(REFERENCE_MODELS)].sort(),
    );
  });

  it('is drawn from the models, the recipe, and the fonts as they are', () => {
    const { archi, files } = sourcesNow();
    // Every font that the browser of the comparison gets (tests/gui/compare/fonts.conf).
    const folder = 'tests/gui/fixtures/fonts';
    const fonts = readdirSync(join(REPO_ROOT, folder)).flatMap((family) =>
      readdirSync(join(REPO_ROOT, folder, family)).map((file) => `${folder}/${family}/${file}`),
    );
    expect(Object.keys(files)).toEqual(expect.arrayContaining(fonts));
    expect(record.files, DRAW_AGAIN).toEqual(files);
    expect(record.archi, DRAW_AGAIN).toBe(archi);
  });

  it('holds the images that were drawn, each in its place', () => {
    expect(record.images, DRAW_AGAIN).toEqual(imagesNow());
  });

  it('is drawn by the release that the pinned source is', () => {
    const release = pinnedArchiRelease();
    expect(record.archi, DRAW_AGAIN).toBe(release);
    const readme = readFileSync(join(IMAGES_FOLDER, 'README.md'), 'utf8');
    const named = [...readme.matchAll(/\bArchi (\d+(?:\.\d+)+)/g)].map(([, version]) => version);
    expect(new Set(named)).toEqual(new Set([release]));
  });

  it('refuses a recipe without a download, and an unknown model', () => {
    expect(() => archiReleaseOf('FROM ubuntu:24.04')).toThrow('no Linux build');
    expect(() => imagesOf('nothing')).toThrow('No reference model is called nothing');
  });
});

describe('drawing the images again', () => {
  /** @type {string} */
  let folder;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'webarchi-archi-images-test-'));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  /**
   * Writes files with a text each, by their path in the folder of this test.
   * @param {Record<string, string>} files
   */
  const write = (files) => {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(join(folder, file, '..'), { recursive: true });
      writeFileSync(join(folder, file), text);
    }
  };
  /** What the stored folder holds, by path. */
  const stored = () =>
    Object.fromEntries(
      readdirSync(join(folder, 'stored'), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name))
        .map((file) => [file.slice(join(folder, 'stored').length + 1), readFileSync(file, 'utf8')]),
    );
  /** @param {Record<string, string[]>} expected */
  const replace = (expected) =>
    replaceImages(join(folder, 'drawn'), join(folder, 'stored'), expected);

  it('replaces the images, makes the folder of a new model, and names what changed', () => {
    write({
      ...{ 'stored/README.md': 'text', 'stored/old/a.png': 'a', 'stored/old/b.png': 'b' },
      ...{ 'stored/old/gone.png': 'x' },
      ...{ 'drawn/old/a.png': 'a', 'drawn/old/b.png': 'B', 'drawn/new/c.png': 'c' },
    });
    expect(replace({ old: ['a.png', 'b.png'], new: ['c.png'] })).toEqual([
      'old/b.png',
      'new/c.png',
    ]);
    expect(stored()).toEqual({
      ...{ 'README.md': 'text', 'old/a.png': 'a', 'old/b.png': 'B', 'new/c.png': 'c' },
    });
  });

  it('changes no folder when a model lacks an image, has one too many, or has none', () => {
    write({ 'stored/first/a.png': 'a', 'drawn/first/a.png': 'A', 'drawn/last/b.png': 'b' });
    const before = stored();
    expect(() => replace({ first: ['a.png'], last: ['b.png', 'c.png'] })).toThrow(
      'Archi drew b.png of last, and its views are b.png, c.png',
    );
    expect(() => replace({ first: ['a.png'], last: [] })).toThrow('Archi drew b.png of last');
    expect(() => replace({ first: ['a.png'], other: ['b.png'] })).toThrow(
      'Archi drew nothing of other, and its views are b.png',
    );
    expect(stored()).toEqual(before);
  });

  it('takes over the faces that the images were drawn in, and names what changed', () => {
    write({
      ...{ 'stored/LICENSE.txt': 'text', 'stored/a.ttf': 'a', 'stored/b.ttf': 'b' },
      ...{ 'package/a.ttf': 'a', 'package/b.ttf': 'B', 'package/c.ttf': 'c' },
    });
    const take = () => replacePackagedFonts(join(folder, 'package'), join(folder, 'stored'));
    expect(take()).toEqual(['b.ttf']);
    expect(stored()).toEqual({ 'LICENSE.txt': 'text', 'a.ttf': 'a', 'b.ttf': 'B' });
    write({ 'stored/a.ttf': 'older', 'stored/d.ttf': 'd' });
    expect(take).toThrow('The package of the build has no d.ttf');
    expect(stored()['a.ttf']).toBe('older');
  });

  it('gives the build the files that the record names, but the fonts that it takes from a package', () => {
    makeBuildContext(folder);
    const places = readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1));
    expect(places.sort()).toEqual(Object.keys(buildFiles()).sort());
    expect([...Object.values(buildFiles()), ...packagedFonts()].sort()).toEqual(
      Object.keys(record.files).sort(),
    );
  });
});
