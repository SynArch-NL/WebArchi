// The refusals that the editing package knows are the operations route's own codes
// (performance plan, phase B): every code of the operations contract but `StorageUnavailable`,
// which may follow a stored commit, says that the edit was not made, whatever its status.

import { REFUSAL_CODES } from '@webarchi/editing';
import { describe, expect, it } from 'vitest';

import { OPERATION_ERROR_STATUS } from '../src/routes/operations.ts';

describe('the refusals of the editing package', () => {
  it('name every code of the operations route but StorageUnavailable', () => {
    const codes = Object.keys(OPERATION_ERROR_STATUS);
    const missing = codes.filter(
      (code) => code !== 'StorageUnavailable' && !REFUSAL_CODES.has(code),
    );
    expect(missing).toEqual([]);
    expect(REFUSAL_CODES.has('StorageUnavailable')).toBe(false);
  });
});
