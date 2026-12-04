// Generate View for a graph that is too deep for the stack of its layout (#294): what the
// operations route makes of that refusal. A graph of that kind within the contract has 9,000
// objects and 16,000 connections (1,000 selected elements, each related to 8 of a chain of
// 8,000): measured once through this route, it is refused as here, after the 20 s that the store
// of these tests takes for a model of that size. So the layout here answers as the real one does
// for such a graph; layout.test.ts lays a real one out.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { visitModel, type ModelObject } from '@webarchi/core';
import { describe, expect, it, vi } from 'vitest';

import type * as LayoutModule from '../src/models/layout.ts';
import type { OperationErrorResponse } from '../src/models/operations-contract.ts';
import { exists, operate, operationsApp } from './operations-app.ts';

vi.mock('../src/models/layout.ts', async (load) => {
  const actual = await load<typeof LayoutModule>();
  return { ...actual, layeredLayout: () => Promise.reject(new actual.LayoutTooDeep()) };
});

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

/** Archisurance's business actor "Client". */
let client = '';
visitModel(archisurance, (object: ModelObject) => {
  const values = object as unknown as { id?: string; name?: string; eClass: string };
  if (values.eClass === 'BusinessActor' && values.name === 'Client') {
    client = values.id ?? '';
  }
});

describe('Generate View for a graph too deep for its layout', () => {
  it('refuses the view with its size and the advice, and writes nothing (#294)', async () => {
    const { app, healthyData } = await operationsApp([['m1', archisurance]]);
    const stored = healthyData.stored().length;

    for (const dryRun of [true, false]) {
      const response = await operate(
        app,
        {
          type: 'generateView',
          id: 'deep',
          elements: [client],
          viewpoint: '',
          name: 'Generated',
          allConnections: false,
        },
        { dryRun },
      );

      // Before, the failure of the layout by its stack was an error of the app-api: 500.
      expect(response.statusCode).toBe(503);
      const refusal = response.json<OperationErrorResponse>();
      expect(refusal.code).toBe('LayoutTooDeep');
      expect(refusal.message).toMatch(
        /^The view would hold \d+ objects and \d+ connections, and too many of the objects follow one another along the relationships for its layout; generate the view for fewer elements$/,
      );
    }
    expect(await exists(app, { kind: 'view', id: 'deep' })).toBe(false);
    expect(healthyData.stored()).toHaveLength(stored);
  });
});
