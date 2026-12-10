// The work of the CSV import into a model (the operation importCsv) is bounded as the reading of an
// uploaded file is (issue #446): its texts are parsed and applied to a copy of the target in the
// reading process, within its budget, while the app-api answers other requests, and a model that
// no dataset holds is refused there, before it reaches the thread of the requests.

import { createModel, RelationshipsMatrix, relationshipsMatrix } from '@webarchi/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { Operation } from '../src/models/operations-contract.ts';
import { IMPORT_MAX_BYTES, operate, operationsApp, type OperationsApp } from './operations-app.ts';

/** The budget of a reading in this test's app: the app-api's is 5 s (`READ_BUDGET_MS`). */
const BUDGET_MS = 1_000;
/**
 * The processor time that the app-api's process may spend on a CSV import whose texts are applied
 * elsewhere: taking in a body of nearly 32 MiB, checking it, its garbage collection, and sending
 * its texts to the reading process. Measured at 410 to 480 ms alone and 480 to 520 ms with eight
 * copies of this test at once on 16 processors, at a load of 15 to 18 (issue #460 asks every time
 * bound to say so). Applied on this thread, and refused there above the capacity, the same texts
 * took 5.7 s of it, so the bound keeps about six times the loaded measurement, not the ten of
 * #460, where the regression still passes it by nearly twice.
 */
const HELD_PROCESSOR_MS = 3_000;

const HEADER = '"ID","Type","Name","Documentation","Specialization"';

/** An elements file of `count` business actors with IDs from `first` on. */
function actors(count: number, first = 0): string {
  const rows = [HEADER];
  for (let index = first; index < first + count; index += 1) {
    rows.push(`"e${String(index)}","BusinessActor","a","",""`);
  }
  return rows.join('\r\n');
}

/** The app whose readings have the budget of {@link BUDGET_MS}. */
let context: OperationsApp | undefined;
/** The app with the app-api's own limits of a reading, for texts that are applied to the end. */
let roomy: OperationsApp | undefined;

function app(of: OperationsApp | undefined = context) {
  if (of === undefined) {
    throw new Error('The app was not built; see the beforeAll failure.');
  }
  return of.app;
}

beforeAll(async () => {
  context = await operationsApp([['m1', createModel('Target')]], {
    readingLimits: { budgetMs: BUDGET_MS },
  });
  roomy = await operationsApp([['m1', createModel('Target')]]);
}, 30_000);

afterAll(async () => {
  await context?.app.close();
  await roomy?.app.close();
});

/** The body of an operation, as JSON, made before a measurement. */
const bodyOf = (operation: Operation) => JSON.stringify({ operation });

function send(body: string, to = app()) {
  return to.inject({
    method: 'POST',
    url: '/api/models/m1/operations',
    headers: { 'content-type': 'application/json' },
    payload: body,
  });
}

describe('the CSV import into a model off the thread of the requests (#446)', () => {
  it(
    'answers other requests while texts at the limit on a request are applied, and refuses them after the budget',
    { timeout: 60_000 },
    async () => {
      const stored = context?.healthyData.stored().length;
      // Nearly 32 MiB of business actors, some 670,000 of them: applied and merged on the thread
      // of the requests, 160,000 of them held every request for 11 s (ADR-0010).
      // A row as the JSON body holds it, its quotes escaped.
      const row = JSON.stringify('"e1000000","BusinessActor","a","",""\r\n').length - 2;
      const count = Math.floor((IMPORT_MAX_BYTES - 1024) / row);
      const body = bodyOf({ type: 'importCsv', elements: actors(count, 1_000_000) });
      expect(body.length).toBeLessThan(IMPORT_MAX_BYTES);
      expect(body.length).toBeGreaterThan(IMPORT_MAX_BYTES - 2 * 1024 * 1024);
      // The reading process started before the measurement, by texts that it refuses.
      const first = await send(bodyOf({ type: 'importCsv', elements: '"x"' }));
      expect(first.statusCode, first.body).toBe(400);

      const started = performance.now();
      const processor = process.cpuUsage();
      let importAnswered: number | undefined;
      const importing = send(body).then((response) => {
        importAnswered = performance.now();
        return response;
      });
      // Another request, sent while the texts are applied.
      await new Promise((resolve) => setTimeout(resolve, 200));
      const health = await app().inject({ method: 'GET', url: '/api/health' });
      // Answered while the texts are still applied: by the order of the answers, not by a clock,
      // which a loaded machine stretches. On the thread of the requests the import held the other
      // request until its end.
      expect(health.statusCode).toBe(200);
      expect(importAnswered).toBeUndefined();

      const response = await importing;
      const { user, system } = process.cpuUsage(processor);
      expect((user + system) / 1000).toBeLessThan(HELD_PROCESSOR_MS);
      expect(response.statusCode, response.body.slice(0, 300)).toBe(503);
      expect(response.json()).toMatchObject({
        code: 'FileReadTimeout',
        message:
          'The file was not read within 1 s, the time that the reading of an uploaded file may take',
      });
      const took = (importAnswered ?? Number.NaN) - started;
      // Refused at the budget; the time around the request also holds taking in the body.
      expect(took).toBeGreaterThanOrEqual(BUDGET_MS - 1);
      expect(took).toBeLessThan(BUDGET_MS + 10_000);
      expect(context?.healthyData.stored()).toHaveLength(stored ?? -1);
    },
  );

  it(
    'refuses texts whose model no dataset holds where it applies them',
    { timeout: 60_000 },
    async () => {
      const stored = roomy?.healthyData.stored().length;
      // 40,000 business actors, six triples each, beside the target's folders: above the 200,000
      // triples of this app's budget, and a body of 1.4 MB.
      const response = await send(
        bodyOf({ type: 'importCsv', elements: actors(40_000) }),
        app(roomy),
      );
      expect(response.statusCode, response.body.slice(0, 300)).toBe(413);
      expect(response.json()).toMatchObject({
        code: 'ModelAboveCapacity',
        message: expect.stringMatching(
          /^The model with the CSV files applied has \d+ triples; a dataset holds at most 200000 in all$/,
        ) as unknown,
      });
      expect(roomy?.healthyData.stored()).toHaveLength(stored ?? -1);
    },
  );

  it(
    'applies the texts with the relationship rules of the installation',
    { timeout: 60_000 },
    async () => {
      // Rules that allow no relationship from a business actor: the importer in the reading process
      // checks the relations with them, not with core's matrix, which allows an association.
      const strict = await operationsApp([['m1', createModel('Target')]], {
        rules: () =>
          Promise.resolve(
            new RelationshipsMatrix(
              { BusinessActor: {} },
              Object.fromEntries(relationshipsMatrix.getRelationKeyMap()),
            ),
          ),
      });
      const relations =
        '"ID","Type","Name","Documentation","Source","Target","Specialization"\r\n' +
        '"r1","AssociationRelationship","","","e0","e1",""';
      try {
        const refused = await operate(strict.app, {
          type: 'importCsv',
          elements: actors(2),
          relations,
        });
        expect(refused.statusCode, refused.body).toBe(400);
        expect(refused.json()).toMatchObject({
          code: 'InvalidFile',
          message: 'Invalid relationship: r1',
          issues: [{ code: 'CsvError', message: 'Invalid relationship: r1' }],
        });
      } finally {
        await strict.app.close();
      }
      const imported = await operate(app(roomy), {
        type: 'importCsv',
        elements: actors(2),
        relations,
      });
      expect(imported.statusCode, imported.body).toBe(200);
    },
  );
});
