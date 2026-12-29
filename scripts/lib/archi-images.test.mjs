// The images that Archi drew of the reference models (issue #389) belong to the models and to the
// pinned source: every view has its image and no image is without its view, and the release that
// draws them is the one of archi-master/, so that a newer Archi comes with both or not at all
// (ADR-0001).

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  archiReleaseOf,
  IMAGES_FOLDER,
  imagesOf,
  pinnedArchiRelease,
  RECIPE_FOLDER,
  REFERENCE_MODELS,
} from './archi-images.mjs';

describe("Archi's images of the reference models", () => {
  it.each(Object.keys(REFERENCE_MODELS))('has one of every view of %s, and no other', (name) => {
    expect(readdirSync(join(IMAGES_FOLDER, name)).sort()).toEqual(imagesOf(name));
  });

  it('has a folder for each reference model, beside the README', () => {
    expect(readdirSync(IMAGES_FOLDER).sort()).toEqual(
      ['README.md', ...Object.keys(REFERENCE_MODELS)].sort(),
    );
  });

  it('is drawn by the release that the pinned source is', () => {
    const release = pinnedArchiRelease();
    expect(archiReleaseOf(readFileSync(join(RECIPE_FOLDER, 'Dockerfile'), 'utf8'))).toBe(release);
    expect(readFileSync(join(IMAGES_FOLDER, 'README.md'), 'utf8')).toContain(`Archi ${release}`);
  });

  it('refuses a recipe without a download, and an unknown model', () => {
    expect(() => archiReleaseOf('FROM ubuntu:24.04')).toThrow('no Linux build');
    expect(() => imagesOf('nothing')).toThrow('No reference model is called nothing');
  });
});
