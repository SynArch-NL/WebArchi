// The reads that ask HealthyData at once for what they need of it together (performance plan F4,
// F5, and F8; #248). HealthyData in memory answers the calls of one round trip together, once the app
// starts no more of them, so what counts is which call waits for which, and not how long the machine
// takes (#710).

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { topFolder, type Folder } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { Grant } from '../src/access/grant-triples.ts';
import { ModelCatalogError, type ModelCatalog } from '../src/models/catalog.ts';
import type { ModelImporter } from '../src/models/import.ts';
import { registerModelRoutes } from '../src/routes/models.ts';
import { BASE_IRI, operationsApp, versionOf } from './operations-app.ts';
import { fastifySignedInAs } from './route-alone.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = () => loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
const LAYERED_VIEW = '4056';
// The "Goal and Principle View": three groups with three goals each.
const GOALS_VIEW = '16fe3cf9';
const GOAL = '859942c2';
const SECOND_GOAL = 'da42643d';
const SECOND_GROUP = '9c7d3573';

/**
 * How many turns of the event loop without a new call tell that the app waits for answers. What the app does
 * between an answer and its next call takes a few turns, and no time of its own.
 */
const QUIET_TURNS = 50;
const nextTurn = () =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

/** The app over Archisurance, whose Trilibre counts the calls and round trips of a run. */
async function appCountingRoundTrips() {
  let calls = 0;
  let roundTrips = 0;
  /** What answers the calls of the round trip that gathers, if one does. */
  let gathering: Promise<void> | undefined;
  const answerTogether = async () => {
    let seen: number;
    do {
      seen = calls;
      for (let turn = 0; turn < QUIET_TURNS; turn += 1) {
        await nextTurn();
      }
    } while (calls > seen);
    gathering = undefined;
    roundTrips += 1;
  };
  const built = await operationsApp([['m1', archisurance()]], {
    beforeCall: () => {
      calls += 1;
      gathering ??= answerTogether();
      return gathering;
    },
  });
  const roundTripsOf = async (run: () => Promise<void>) => {
    calls = 0;
    roundTrips = 0;
    await run();
    return { calls, roundTrips };
  };
  return { ...built, roundTripsOf };
}

describe('the reads that ask Trilibre at once (#248)', { timeout: 60_000 }, () => {
  it('reads a view with what it refers to beside its descent (F5)', async () => {
    const { app, roundTripsOf } = await appCountingRoundTrips();
    const read = (view: string) =>
      roundTripsOf(async () => {
        expect((await app.inject({ url: `/api/models/m1/views/${view}` })).statusCode).toBe(200);
      });
    // Once first, so that the model's first read is not counted.
    await read(LAYERED_VIEW);
    // Before F5: 10 calls in 8 round trips, and 8 in 6. What a level refers to is now read
    // beside the next level's search, one search per level that refers to something new.
    expect({ layered: await read(LAYERED_VIEW), goals: await read(GOALS_VIEW) }).toEqual({
      layered: { calls: 12, roundTrips: 7 },
      goals: { calls: 8, roundTrips: 5 },
    });
  });

  it('moves an object into another group, and into the figure of an element (F4)', async () => {
    const { app, roundTripsOf } = await appCountingRoundTrips();
    const move = async (container: string) => {
      const expected = await versionOf(app, { kind: 'component', id: GOAL });
      return roundTripsOf(async () => {
        const response = await app.inject({
          method: 'POST',
          url: '/api/models/m1/operations',
          payload: {
            operation: {
              type: 'reparentComponents',
              moves: [
                {
                  target: { kind: 'component', id: GOAL },
                  expected,
                  container: { kind: 'component', id: container },
                  bounds: { x: 10, y: 10, width: 120, height: 55 },
                },
              ],
            },
          },
        });
        expect(response.statusCode, response.body).toBe(200);
      });
    };
    // Before F4: 10 calls in 8 round trips, and 12 in 10. The destination's chain, the places
    // taken in it, and the element it shows are read beside the object, and the view once. A move
    // to a deeper place, into the figure of an element, also reads the folder of the view and what
    // the object holds, at once, for the depth that it leaves them at (#360): 2 calls in 1 round
    // trip more.
    expect({ intoGroup: await move(SECOND_GROUP), intoElement: await move(SECOND_GOAL) }).toEqual({
      intoGroup: { calls: 9, roundTrips: 4 },
      intoElement: { calls: 13, roundTrips: 6 },
    });
  });

  it('checks the depth of many objects that move a level deeper together (#360)', async () => {
    const { app, roundTripsOf } = await appCountingRoundTrips();
    // The elements of the folders of Business, one level below them each, into a new folder in
    // Actors, one level deeper.
    const actors = 'fa63373b';
    const business: Folder | undefined = topFolder(archisurance(), 'business');
    const elements = (business?.folders ?? []).flatMap((folder) =>
      folder.elements.map(({ id }) => id),
    );
    expect(elements.length).toBeGreaterThan(50);
    const created = await app.inject({
      method: 'POST',
      url: '/api/models/m1/operations',
      payload: { operation: { type: 'createFolder', parent: actors, id: 'deeper' } },
    });
    expect(created.statusCode, created.body).toBe(200);
    const move = async (ids: readonly string[]) => {
      const moves = await Promise.all(
        ids.map(async (id) => ({
          target: { kind: 'concept', id },
          expected: await versionOf(app, { kind: 'concept', id }),
          folder: 'deeper',
        })),
      );
      return roundTripsOf(async () => {
        const response = await app.inject({
          method: 'POST',
          url: '/api/models/m1/operations?dryRun=true',
          payload: { operation: { type: 'move', moves } },
        });
        expect(response.statusCode, response.body).toBe(200);
      });
    };
    // The check reads what the elements hold in one search for all of them, and the folders of
    // the chains as the move read them, once. When it read them object by object, the move of all
    // made 293 calls in 99 round trips; the move without a check made 11 calls in 9 round trips,
    // and 220 in 26, as it read the folders of each chain apart.
    expect({ one: await move(elements.slice(0, 1)), all: await move(elements) }).toEqual({
      one: { calls: 11, roundTrips: 9 },
      all: { calls: 212, roundTrips: 25 },
    });
  });

  /** The route of the list of models, over a catalog and grants that the test gives. */
  function modelList(list: () => Promise<unknown[]>, grantsOfUser: () => Promise<Grant[]>) {
    const app = fastifySignedInAs(`${BASE_IRI}user/u`);
    registerModelRoutes(app, {
      catalog: { list } as unknown as ModelCatalog,
      grants: { grantsOfUser },
      importer: {} as ModelImporter,
      templates: { newModel: () => Promise.reject(new Error('not used')) },
      importMaxBytes: 1,
    });
    return app;
  }

  it('reads the models and the grants at once (F8)', async () => {
    // Each answers once both are asked; asked one after the other, the first would wait for a
    // second that never comes.
    let asked = 0;
    let bothAsked: () => void = () => undefined;
    const both = new Promise<void>((resolve) => {
      bothAsked = resolve;
    });
    // How each read was answered: once both were asked, or alone after 2 s. Told by what answered
    // it, not by a clock around the request, which a loaded machine stretches (issue #460).
    const answered: string[] = [];
    const ask = async () => {
      asked += 1;
      if (asked === 2) {
        bothAsked();
      }
      answered.push(
        await Promise.race([
          both.then(() => 'together'),
          new Promise<string>((resolve) =>
            setTimeout(() => {
              resolve('alone');
            }, 2_000),
          ),
        ]),
      );
    };
    const app = modelList(
      async () => {
        await ask();
        return [];
      },
      async () => {
        await ask();
        return [];
      },
    );
    const response = await app.inject({ url: '/api/models' });
    expect(response.statusCode).toBe(200);
    expect(answered).toEqual(['together', 'together']);
  });

  it('reports a failure of the models at once, without waiting for the grants (F8)', async () => {
    // The grants never answer: the failure of the models does not wait for them. A failure that
    // waited would never be answered, which the timeout of the test catches; a clock around the
    // request adds nothing but the speed of the machine (issue #460).
    const app = modelList(
      () => Promise.reject(new ModelCatalogError('StorageUnavailable', 'The models are not read')),
      () => new Promise<Grant[]>(() => undefined),
    );
    const response = await app.inject({ url: '/api/models' });
    expect(response.statusCode).toBe(503);
    expect(response.json<{ code: string }>().code).toBe('StorageUnavailable');
  });

  it('reports a failure of the models before one of the grants (F8)', async () => {
    const app = modelList(
      () => Promise.reject(new ModelCatalogError('StorageUnavailable', 'The models are not read')),
      () => Promise.reject(new Error('The grants are not read')),
    );
    const response = await app.inject({ url: '/api/models' });
    expect(response.statusCode).toBe(503);
    expect(response.json<{ code: string }>().code).toBe('StorageUnavailable');
  });
});
