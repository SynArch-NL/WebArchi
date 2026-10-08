// The import performance budget of iteration 3, on the generated large model: a frozen,
// deterministic model of the size of a large real Archi repository (10,000 elements, 20,000
// relationships, 400 views, about 63,000 identifiable objects, 10.4 MB of XML).
//
// The budgets are generous: on the development machine the import takes about 0.7 s, writing
// about 0.25 s, and checking about 0.1 s. They catch a regression that grows faster than the
// model (such as a cost per object that depends on the number of objects), not a few per cent.
// See docs/testing.md.

import { createHash } from 'node:crypto';

import { checkModel, compareModels, indexModel, type ArchimateModel } from '@webarchi/core';
import { buildLargeModel } from '@webarchi/core/testing';
import { strToU8 } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';

import { loadArchimateFile, serializeArchimateXml, writeArchimateFile } from '../src/index.ts';

/** Budgets in milliseconds, on a CI runner under the load of the whole test run. */
export const LARGE_MODEL_BUDGET = { import: 5_000, write: 3_000, check: 2_000 } as const;

/** The fingerprint of the frozen large model: SHA-256 of its XML. */
const FINGERPRINT = '5abe0a49a21510a066aa01ac0495d81b4376c944a7da5be55713c549e904ee80';

const TIMEOUT = 60_000;

function timed<T>(run: () => T): { result: T; milliseconds: number } {
  const start = performance.now();
  const result = run();
  return { result, milliseconds: performance.now() - start };
}

let model: ArchimateModel;
let xml: string;

beforeAll(() => {
  model = buildLargeModel();
  xml = serializeArchimateXml(model);
}, TIMEOUT);

describe('the generated large model', () => {
  it('is the frozen model', () => {
    // A change of the generator or of the serialiser changes this; update it deliberately.
    expect(createHash('sha256').update(xml).digest('hex')).toBe(FINGERPRINT);
    expect(xml.length).toBe(10_435_724);
    expect(indexModel(model).byId.size).toBe(62_974);
  });

  it(
    'is imported within the budget, completely and without problems',
    () => {
      const { result, milliseconds } = timed(() => loadArchimateFile(strToU8(xml)));
      expect(milliseconds).toBeLessThan(LARGE_MODEL_BUDGET.import);
      expect(result.warnings).toEqual([]);
      expect(result.modelCheck).toEqual([]);
      expect(compareModels(model, result.model)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    'is written within the budget',
    () => {
      const { result, milliseconds } = timed(() => writeArchimateFile(model));
      expect(milliseconds).toBeLessThan(LARGE_MODEL_BUDGET.write);
      expect(result.length).toBe(10_435_724);
    },
    TIMEOUT,
  );

  it(
    'is checked within the budget',
    () => {
      const { result, milliseconds } = timed(() => checkModel(model));
      expect(milliseconds).toBeLessThan(LARGE_MODEL_BUDGET.check);
      expect(result).toEqual([]);
    },
    TIMEOUT,
  );
});
