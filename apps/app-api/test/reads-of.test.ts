// The table of what an edit can have changed (performance plan, phase C) decides every operation
// type of the operations contract, and names no type the contract does not have: a new operation
// gets its decision here, or the editing package reads everything for it.

import { READS_OF } from '@webarchi/editing';
import { describe, expect, it } from 'vitest';

import { SingleOperation } from '../src/models/operations-contract.ts';

const typesOfContract = (): string[] =>
  SingleOperation.anyOf.map((schema) => {
    const type = (schema as { properties?: { type?: { const?: unknown } } }).properties?.type
      ?.const;
    if (typeof type !== 'string') {
      throw new Error('An operation of the contract has no type');
    }
    return type;
  });

describe('the table of what an edit can have changed', () => {
  it('decides every operation type of the contract', () => {
    const undecided = typesOfContract().filter((type) => !(type in READS_OF));
    expect(undecided).toEqual([]);
  });

  it('names no operation type the contract does not have', () => {
    const types = new Set(typesOfContract());
    const unknown = Object.keys(READS_OF).filter((type) => !types.has(type));
    expect(unknown).toEqual([]);
  });
});
