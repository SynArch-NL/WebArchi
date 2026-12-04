// The HealthyData calls of one edit share one set of permits (#294): an operation over many
// objects reads each of them, and starts those reads together, so without the permits as many
// calls would be open at HealthyData as the operation names objects. HealthyData in memory counts
// the calls that are open at the same time.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { describe, expect, it } from 'vitest';

import { CALLS_AT_ONCE } from '../src/healthydata/permits.ts';
import type { Operation } from '../src/models/operations-contract.ts';
import { operationsApp } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = () => loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
/** The Layered View of Archisurance: 65 objects and connections. */
const LAYERED = '4056';
const LATENCY_MS = 5;

interface ViewAnswer {
  readonly versions: Readonly<Record<string, string>>;
}

/** The app over Archisurance, every call of whose HealthyData takes a moment, so that calls overlap. */
async function slowApp() {
  const built = await operationsApp([['m1', archisurance()]], { latencyMs: LATENCY_MS });
  const view = await built.app.inject({ url: `/api/models/m1/views/${LAYERED}` });
  const { versions } = view.json<ViewAnswer>();
  const dryRun = (operation: Operation) =>
    built.app.inject({
      method: 'POST',
      url: '/api/models/m1/operations',
      payload: { operation, dryRun: true },
    });
  return { ...built, versions, dryRun };
}

describe('the HealthyData calls of one edit (#294)', { timeout: 60_000 }, () => {
  it('reads the objects of an operation a few at a time', async () => {
    const { app, healthyData, versions, dryRun } = await slowApp();
    try {
      const targets = Object.entries(versions).map(([id, expected]) => ({
        target: { kind: 'component' as const, id },
        expected,
      }));
      expect(targets.length).toBeGreaterThan(5 * CALLS_AT_ONCE);
      const before = healthyData.calls();

      const deleted = await dryRun({ type: 'delete', targets });

      expect(deleted.statusCode, deleted.body.slice(0, 300)).toBe(200);
      // More calls than permits, so the permits were what held them.
      expect(healthyData.calls() - before).toBeGreaterThan(CALLS_AT_ONCE);
      // Before, the reads of every target started at once: as many calls open as targets.
      expect(healthyData.maxOpen()).toBeLessThanOrEqual(CALLS_AT_ONCE);

      // A compound builds its operations through an overlay of the same reads.
      const compound = await dryRun({
        type: 'compound',
        operations: [{ type: 'delete', targets }],
      });
      expect(compound.statusCode, compound.body.slice(0, 300)).toBe(200);
      expect(healthyData.maxOpen()).toBeLessThanOrEqual(CALLS_AT_ONCE);
    } finally {
      await app.close();
    }
  });

  it('starts no read of an edit that has been refused', async () => {
    const { app, healthyData, versions, dryRun } = await slowApp();
    try {
      // The first move names an object that the model does not have; the others wait behind it.
      const moves = [
        { target: { kind: 'concept' as const, id: 'no-such-element' }, expected: 'none' },
        ...Object.keys(versions).map((id) => ({
          target: { kind: 'concept' as const, id: `no-such-element-${id}` },
          expected: 'none',
        })),
      ].map((move) => ({ ...move, folder: 'no-such-folder' }));
      const before = healthyData.calls();

      const refused = await dryRun({ type: 'move', moves });

      expect(refused.statusCode, refused.body.slice(0, 300)).toBe(404);
      const answered = healthyData.calls() - before;
      // Long enough for every read that waited to have run, had it been started.
      await new Promise((resolve) => setTimeout(resolve, 20 * LATENCY_MS));
      expect(healthyData.calls() - before).toBe(answered);
      expect(healthyData.maxOpen()).toBeLessThanOrEqual(CALLS_AT_ONCE);
    } finally {
      await app.close();
    }
  });
});
