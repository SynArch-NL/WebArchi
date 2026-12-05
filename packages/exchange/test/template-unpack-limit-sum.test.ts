// The limit on what a template unpacks to is on the sum of its entries (issues #294, #323), as
// the limit of an archive is (`packages/archimate-io/test/unpack-limit-sum.test.ts`): a manifest,
// a model, and thumbnails that each stay below the limit, and together pass it, are refused,
// whatever their order and however they are packed.

import { strToU8, zipSync, type Zippable } from 'fflate';
import { describe, expect, it } from 'vitest';

import { TemplateReadError, readTemplate, thumbnailPath } from '../src/index.ts';

const MANIFEST = strToU8('<manifest type="model"><name>Sum</name></manifest>');
const MODEL = Uint8Array.from({ length: 700 }, (_, index) => (index * 29) % 251);
const THUMBNAIL_BYTES = 400;
const THUMBNAILS = 3;

function thumbnail(seed: number): Uint8Array {
  return Uint8Array.from({ length: THUMBNAIL_BYTES }, (_, index) => (index * 31 + seed * 17) % 251);
}

/** The template with the manifest and the model first or last, and the thumbnails. */
function template(level: 0 | 9, thumbnailsFirst: boolean, extra: Zippable = {}): Uint8Array {
  const thumbnails: Zippable = {};
  for (let number = 1; number <= THUMBNAILS; number++) {
    thumbnails[thumbnailPath(number)] = thumbnail(number);
  }
  const head: Zippable = { 'manifest.xml': MANIFEST, 'model.archimate': MODEL };
  return zipSync(
    thumbnailsFirst ? { ...thumbnails, ...extra, ...head } : { ...head, ...thumbnails, ...extra },
    { level },
  );
}

function codeOf(bytes: Uint8Array, maxUnpackedBytes: number): string | undefined {
  try {
    readTemplate(bytes, { maxUnpackedBytes });
    return undefined;
  } catch (error) {
    if (error instanceof TemplateReadError) {
      return error.code;
    }
    throw error;
  }
}

const TOTAL = MANIFEST.length + MODEL.length + THUMBNAILS * THUMBNAIL_BYTES;

describe('the limit on the sum of the entries of a template (issue #323)', () => {
  for (const level of [0, 9] as const) {
    for (const thumbnailsFirst of [false, true]) {
      const kind = `${level === 0 ? 'stored' : 'compressed'} entries, the thumbnails ${thumbnailsFirst ? 'first' : 'last'}`;

      it(`refuses entries that pass the limit together and not alone (${kind})`, () => {
        const bytes = template(level, thumbnailsFirst);
        const limit = TOTAL - 1;
        // Neither the model, nor the thumbnails together, nor all but one entry pass the limit.
        expect(MODEL.length).toBeLessThan(limit);
        expect(THUMBNAILS * THUMBNAIL_BYTES).toBeLessThan(limit);
        expect(TOTAL - MANIFEST.length).toBeLessThan(limit);
        expect(codeOf(bytes, limit)).toBe('TemplateTooLarge');
        // A limit that only the largest entry by itself would stay below.
        expect(codeOf(bytes, MODEL.length + 1)).toBe('TemplateTooLarge');
      });

      it(`reads entries that are the limit together (${kind})`, () => {
        const read = readTemplate(template(level, thumbnailsFirst), { maxUnpackedBytes: TOTAL });
        expect(read.modelFile.length).toBe(MODEL.length);
        expect([...read.thumbnails.keys()]).toEqual([1, 2, 3]);
      });
    }
  }

  it('does not count the entries that it does not read', () => {
    const bytes = template(0, false, { 'notes.txt': new Uint8Array(50_000) });
    expect(readTemplate(bytes, { maxUnpackedBytes: TOTAL }).thumbnails.size).toBe(THUMBNAILS);
    expect(codeOf(bytes, TOTAL - 1)).toBe('TemplateTooLarge');
  });
});
