// The refusals that the editing package knows are the operations route's own codes
// (performance plan, phase B): every code of the operations contract but `StorageUnavailable`,
// which may follow a stored commit, says that the edit was not made, whatever its status.

import { PASSING_CODES, PASSING_ONCE_CODES, REFUSAL_CODES } from '@webarchi/editing';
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

  // A new code with 503 is placed on purpose: it passes, and an undo refused with it stays in the
  // history (#487), or it does not.
  it('let pass the codes with 503 that may succeed when sent again, and only those', () => {
    const unavailable = Object.entries(OPERATION_ERROR_STATUS)
      .filter(([, status]) => status === 503)
      .map(([code]) => code)
      .sort();
    const notPassing = ['FileReadOutOfMemory', 'LayoutOutOfMemory', 'LayoutTooDeep'];
    expect(unavailable).toEqual([...PASSING_CODES, ...notPassing, 'StorageUnavailable'].sort());
  });

  // A timeout may meet the same request every time, so it keeps an undo for one more try only.
  it('let the timeouts with 503 pass once, and only those', () => {
    const timeouts = Object.entries(OPERATION_ERROR_STATUS)
      .filter(([code, status]) => status === 503 && code.endsWith('Timeout'))
      .map(([code]) => code)
      .sort();
    expect([...PASSING_ONCE_CODES].sort()).toEqual(timeouts);
  });
});
