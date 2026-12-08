// The number of triples per reference model under the mapping of ADR-0007. A change of the mapping
// changes these counts; update them deliberately, with the estimate in the ADR.

import { describe, expect, it } from 'vitest';

import { modelToTriples, modelTripleCount } from '../src/index.ts';
import { REFERENCE_FILES, loadReferenceModel } from './reference-models.ts';

const EXPECTED_TRIPLES: Readonly<Record<string, number>> = {
  Archisurance: 7_082,
  compatibility_test1: 66,
  testCopySnapshot: 307,
  testDeleteHandler: 404,
  testFindReplace: 250,
  testmodel1: 207,
  model_zipped: 122,
  importer: 245,
  'edge-cases (saved by Archi)': 413,
  'legacy-names (saved by Archi)': 155,
  'text-escaping (saved by Archi)': 67,
  'archimate2 (saved by Archi)': 255,
  'version-4.4 (saved by Archi)': 171,
  'kitchen sink': 3_891,
};

describe('triple counts', () => {
  it.each(REFERENCE_FILES)('%s', (name, url) => {
    const file = loadReferenceModel(url);
    const triples = modelToTriples(file.model, {
      baseIri: 'https://synarch.nl/id/',
      modelId: 'm1',
      images: file.usedImages,
    });
    expect(triples.length).toBe(EXPECTED_TRIPLES[name]);
    // The count of the reading of an upload, without the triples (issue #358).
    expect(modelTripleCount(file.model, file.usedImages)).toBe(EXPECTED_TRIPLES[name]);
  });
});
