// The limit on what an archive unpacks to is on the sum of its entries (issues #294, #323): an
// archive of entries that each stay below the limit, and together pass it, is refused, whatever
// the order of the entries and however they are packed. The entries that the reader skips do not
// count.

import { strToU8, zipSync, type Zippable } from 'fflate';
import { describe, expect, it } from 'vitest';

import { ArchimateParseError, readArchimateFile } from '../src/index.ts';

const MODEL = strToU8(`<?xml version="1.0" encoding="UTF-8"?>
<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="Sum" id="m1" version="5.0.0">
  <folder name="Views" id="f1" type="diagrams"/>
</archimate:model>`);
const IMAGE_BYTES = 400;
const IMAGES = 3;

/** An image of {@link IMAGE_BYTES} bytes that does not compress to nothing. */
function image(seed: number): Uint8Array {
  return Uint8Array.from({ length: IMAGE_BYTES }, (_, index) => (index * 31 + seed * 17) % 251);
}

/** The archive with the model and the images, the model first or last. */
function archive(level: 0 | 9, modelFirst: boolean, extra: Zippable = {}): Uint8Array {
  const images: Zippable = {};
  for (let number = 1; number <= IMAGES; number++) {
    images[`images/${String(number)}.png`] = image(number);
  }
  return zipSync(
    modelFirst
      ? { 'model.xml': MODEL, ...images, ...extra }
      : { ...images, ...extra, 'model.xml': MODEL },
    { level },
  );
}

function codesOf(bytes: Uint8Array, maxUnpackedBytes: number): string[] {
  try {
    readArchimateFile(bytes, { maxUnpackedBytes });
    return [];
  } catch (error) {
    if (error instanceof ArchimateParseError) {
      return error.issues.map((issue) => issue.code);
    }
    throw error;
  }
}

const TOTAL = MODEL.length + IMAGES * IMAGE_BYTES;

describe('the limit on the sum of the entries of an archive (issue #323)', () => {
  for (const level of [0, 9] as const) {
    for (const modelFirst of [true, false]) {
      const kind = `${level === 0 ? 'stored' : 'compressed'} entries, the model ${modelFirst ? 'first' : 'last'}`;

      it(`refuses entries that pass the limit together and not alone (${kind})`, () => {
        const bytes = archive(level, modelFirst);
        // No entry is above the limit, and neither are the model with any one image, the three
        // images together, or the last two entries: only the sum of all of them is.
        const limit = TOTAL - 1;
        expect(MODEL.length).toBeLessThan(limit);
        expect(MODEL.length + 2 * IMAGE_BYTES).toBeLessThan(limit);
        expect(IMAGES * IMAGE_BYTES).toBeLessThan(limit);
        expect(codesOf(bytes, limit)).toEqual(['ArchiveTooLarge']);
        // A limit that only the last entry by itself would stay below.
        expect(codesOf(bytes, IMAGE_BYTES + 1)).toEqual(['ArchiveTooLarge']);
      });

      it(`reads entries that are the limit together (${kind})`, () => {
        const file = readArchimateFile(archive(level, modelFirst), { maxUnpackedBytes: TOTAL });
        expect(file.images.size).toBe(IMAGES);
        expect([...file.images.values()].every((bytes) => bytes.length === IMAGE_BYTES)).toBe(true);
      });
    }
  }

  it('does not count the entries that it does not read', () => {
    // Anything but the model and the images is skipped, and takes nothing of the limit.
    const bytes = archive(0, true, {
      'notes.txt': new Uint8Array(50_000),
      'other/images/x.png': new Uint8Array(50_000),
      'images/': new Uint8Array(0),
    });
    expect(readArchimateFile(bytes, { maxUnpackedBytes: TOTAL }).images.size).toBe(IMAGES);
    expect(codesOf(bytes, TOTAL - 1)).toEqual(['ArchiveTooLarge']);
  });
});
