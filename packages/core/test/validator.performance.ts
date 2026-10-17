// The validator's budget of iteration 16, on the generated large model (10,000 elements, 20,000
// relationships, 400 views, about 63,000 identifiable objects): all eight checks within 2 s.
//
// The app-api validates a model that it read whole, as the export does; the read of a model at
// the capacity budget takes about 4.4 s, so the checks must stay well within the hard limit of
// 10 s of a read. The budget is generous and catches a check whose cost grows faster than the
// model, such as Archi's comparison of every pair of elements for duplicates. See docs/testing.md.

import { beforeAll, describe, expect, it } from 'vitest';

import { validateModel, type ArchimateModel } from '../src/index.ts';
import { buildLargeModel } from '../testing/index.ts';

/** Budget in milliseconds, on a CI runner under the load of the whole test run. */
export const VALIDATION_BUDGET = 2_000;

let model: ArchimateModel;

beforeAll(() => {
  model = buildLargeModel();
}, 60_000);

describe('the validator on the generated large model', () => {
  it('runs all checks within the budget', () => {
    const start = performance.now();
    const issues = validateModel(model);
    const milliseconds = performance.now() - start;
    expect(milliseconds).toBeLessThan(VALIDATION_BUDGET);
    expect(issues.length).toBeGreaterThan(0);
  });
});
