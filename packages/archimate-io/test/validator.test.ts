// Archi's ValidatorTests (archi-master/tests/com.archimatetool.hammer.tests/src/com/archimatetool/
// hammer/validation/ValidatorTests.java): the validator on Archisurance. It is here rather than in
// packages/core because it reads the model file. The checks themselves are tested with Archi's
// checker tests in packages/core/test/validator.test.ts.

import {
  VALIDATION_CHECKS,
  issueCategories,
  validateModel,
  validationTargets,
  type ValidationCheck,
} from '@webarchi/core';
import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';

import { loadArchimateFile } from '../src/index.ts';
import { readArchiTestModel } from './archi-test-models.ts';

const { model } = loadArchimateFile(strToU8(readArchiTestModel('archisurance')));

describe('the validator on Archisurance (ValidatorTests)', () => {
  it('finds issues, in categories (testValidate)', () => {
    const categories = issueCategories(validateModel(model));
    expect(categories.length).toBeGreaterThan(0);
    expect(categories.every((category) => category.issues.length > 0)).toBe(true);
  });

  it('collects 120 elements, 176 relationships, and 17 views', () => {
    const targets = validationTargets(model);
    expect(targets.elements).toHaveLength(120);
    expect(targets.relationships).toHaveLength(176);
    expect(targets.views).toHaveLength(17);
  });

  it('finds the issues of every check', () => {
    // Frozen counts, for the comparison with Archi 5.5's Validator (iteration 16, workset 7).
    const counts = Object.fromEntries(VALIDATION_CHECKS.map((check) => [check, 0])) as Record<
      ValidationCheck,
      number
    >;
    for (const issue of validateModel(model)) {
      counts[issue.check]++;
    }
    expect(counts).toEqual({
      invalidRelations: 0,
      unusedElements: 0,
      unusedRelations: 0,
      emptyViews: 0,
      viewpoint: 0,
      nesting: 64,
      duplicateElements: 8,
      junctions: 0,
    });
    const duplicates = validateModel(model, { checks: ['duplicateElements'] });
    expect(duplicates.map((issue) => issue.object.label)).toEqual([
      'phone',
      'phone',
      'LAN',
      'LAN',
      'Unix Server',
      'Unix Server',
      'Firewall',
      'Firewall',
    ]);
  });
});
