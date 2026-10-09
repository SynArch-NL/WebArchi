// The mapping of the generated large model of iteration 3 (about 63,000 identifiable objects):
// the round trip through triples, its triple count, and the time it takes. The model is far above
// HealthyData's default limit of 250,000 triples; storing it is measured in workset 10.
//
// The budgets are generous, as those of packages/archimate-io: on the development machine the
// mapping takes about 0.25 s and reading back about 0.5 s. They catch a cost per object that grows
// with the model, not a few per cent. See docs/testing.md.

import { compareModels, type ArchimateModel } from '@webarchi/core';
import { buildLargeModel } from '@webarchi/core/testing';
import { beforeAll, describe, expect, it } from 'vitest';

import { modelIri, modelToTriples, triplesToModel, type RdfTriple } from '../src/index.ts';

/** Budgets in milliseconds, on a CI runner under the load of the whole test run. */
export const LARGE_MODEL_MAPPING_BUDGET = { toTriples: 2_000, fromTriples: 3_000 } as const;

const TIMEOUT = 60_000;
const BASE_IRI = 'https://synarch.nl/id/';

function timed<T>(run: () => T): { result: T; milliseconds: number } {
  const start = performance.now();
  const result = run();
  return { result, milliseconds: performance.now() - start };
}

let model: ArchimateModel;
let triples: RdfTriple[];

beforeAll(() => {
  model = buildLargeModel();
}, TIMEOUT);

describe('the mapping of the large model', () => {
  it(
    'maps the model to triples within the budget',
    () => {
      const { result, milliseconds } = timed(() =>
        modelToTriples(model, { baseIri: BASE_IRI, modelId: 'large' }),
      );
      triples = result;
      expect(milliseconds).toBeLessThan(LARGE_MODEL_MAPPING_BUDGET.toTriples);
      // ADR-0007 estimated about 593,000; a change of the mapping changes this deliberately.
      expect(triples.length).toBe(LARGE_MODEL_TRIPLES);
    },
    TIMEOUT,
  );

  it(
    'reads the model back within the budget, completely',
    () => {
      const { result, milliseconds } = timed(() =>
        triplesToModel(triples, modelIri(BASE_IRI, 'large')),
      );
      expect(milliseconds).toBeLessThan(LARGE_MODEL_MAPPING_BUDGET.fromTriples);
      expect(compareModels(model, result.model)).toEqual([]);
    },
    TIMEOUT,
  );
});

/** The triples of the frozen large model under the mapping of ADR-0007. */
const LARGE_MODEL_TRIPLES = 593_472;
