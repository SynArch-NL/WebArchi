// The exchange format of the generated large model of iteration 3 (10,000 elements, 20,000
// relationships, 400 views of 40 objects; a file of about 19 MB): its export, its validation
// against the XSDs, and its import, with the time each takes.
//
// The budgets are generous, as those of packages/archimate-io: on the development machine the
// export takes about 1 s, the validation about 2.8 s, and the import about 2.2 s. They catch a cost
// per object that grows with the model, not a few per cent. See docs/testing.md.

import { checkModel, type ArchimateModel } from '@webarchi/core';
import { buildLargeModel } from '@webarchi/core/testing';
import { beforeAll, describe, expect, it } from 'vitest';

import { parseExchangeXml, validateExchangeXml, writeExchangeXml } from '../src/index.ts';

/** Budgets in milliseconds, on a CI runner under the load of the whole test run. */
export const LARGE_MODEL_EXCHANGE_BUDGET = { write: 3_000, validate: 10_000, read: 5_000 } as const;

const TIMEOUT = 120_000;

async function timed<T>(run: () => T | Promise<T>): Promise<{ result: T; milliseconds: number }> {
  const start = performance.now();
  const result = await run();
  return { result, milliseconds: performance.now() - start };
}

let model: ArchimateModel;
let xml: string;

beforeAll(() => {
  model = buildLargeModel();
}, TIMEOUT);

describe('the exchange format of the large model', () => {
  it(
    'writes the model within the budget',
    async () => {
      const { result, milliseconds } = await timed(() =>
        writeExchangeXml(model, { organizations: true, language: 'en' }),
      );
      xml = result;
      expect(milliseconds).toBeLessThan(LARGE_MODEL_EXCHANGE_BUDGET.write);
    },
    TIMEOUT,
  );

  it(
    'validates the file within the budget',
    async () => {
      const { result, milliseconds } = await timed(() => validateExchangeXml(xml));
      expect(result).toEqual({ valid: true, issues: [] });
      expect(milliseconds).toBeLessThan(LARGE_MODEL_EXCHANGE_BUDGET.validate);
    },
    TIMEOUT,
  );

  it(
    'reads the file within the budget into a model that passes the checker',
    async () => {
      const { result, milliseconds } = await timed(() => parseExchangeXml(xml));
      expect(milliseconds).toBeLessThan(LARGE_MODEL_EXCHANGE_BUDGET.read);
      expect(checkModel(result)).toEqual([]);
    },
    TIMEOUT,
  );
});
