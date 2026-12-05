// A restore puts what a restored object contains back at its stored places (found by the property
// test of the operations): a delete that takes a connection out of a diagram object leaves a gap
// in its list; when a later delete takes that diagram object, its restore must keep the gap, so
// that the restore of the first delete finds the connection's place free.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { RDF_TERMS, visitModel, type ModelObject } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type { Operation, OperationResult } from '../src/models/operations-contract.ts';
import type { MemoryHealthyData } from '@webarchi/healthydata-client/testing';
import { operate, operationsApp, versionOf } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

interface Values {
  readonly id?: string;
  readonly archimateElement?: string;
  readonly target?: string;
  readonly sourceConnections?: readonly Values[];
}

/**
 * A diagram object with two or more connections, the first of which ends at the object of
 * another element: deleting that element takes the first connection out of the list.
 */
const found = (() => {
  const elementOf = new Map<string, string>();
  visitModel(archisurance, (object: ModelObject) => {
    const values = object as unknown as Values;
    if (values.id !== undefined && values.archimateElement !== undefined) {
      elementOf.set(values.id, values.archimateElement);
    }
  });
  let result: { readonly holder: string; readonly other: string } | undefined;
  visitModel(archisurance, (object: ModelObject) => {
    const values = object as unknown as Values;
    const [first, second] = values.sourceConnections ?? [];
    const holder = values.archimateElement;
    const other = first?.target === undefined ? undefined : elementOf.get(first.target);
    if (
      result === undefined &&
      second !== undefined &&
      holder !== undefined &&
      other !== undefined &&
      other !== holder
    ) {
      result = { holder, other };
    }
  });
  if (result === undefined) {
    throw new Error('Archisurance has no diagram object with two connections to other elements');
  }
  return result;
})();

const LAST_CHANGE: readonly string[] = [
  RDF_TERMS.lastChangedBy,
  RDF_TERMS.lastChangedAt,
  RDF_TERMS.lastOperation,
];

function stateOf(healthyData: MemoryHealthyData): string[] {
  return healthyData
    .stored()
    .filter(({ triple }) => !LAST_CHANGE.includes(triple.predicate))
    .map(({ triple }) => JSON.stringify([triple.subject, triple.predicate, triple.object]))
    .sort();
}

async function remove(app: AppInstance, id: string): Promise<Operation> {
  const target = { kind: 'concept', id } as const;
  const response = await operate(app, {
    type: 'delete',
    targets: [{ target, expected: await versionOf(app, target) }],
  });
  expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
  return response.json<OperationResult>().inverse;
}

describe('restoring at the stored places', { timeout: 20_000 }, () => {
  it('undoes two deletes in reverse order back to the same places', async () => {
    const { app, healthyData } = await operationsApp([['m1', archisurance]]);
    const before = stateOf(healthyData);
    const first = await remove(app, found.other);
    const second = await remove(app, found.holder);
    for (const inverse of [second, first]) {
      const response = await operate(app, inverse);
      expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
    }
    const after = stateOf(healthyData);
    expect({
      added: after.filter((item) => !before.includes(item)),
      lost: before.filter((item) => !after.includes(item)),
    }).toEqual({ added: [], lost: [] });
  });
});
