// The cost of an operation follows the objects it names (issue #359): duplicate, restore, and
// addComponents computed the version of each object by a walk over every triple of the change, and
// placed each object at the end of its list by a walk over the list, so that their time grew with
// the square of their items: 4,000 items took 6 to 11 s, on the thread that serves every request.
// And an edit of a model larger than the default capacity budget allows, whose inverse would carry
// more than an operation takes, is refused as too large. A performance file, run alone
// (docs/testing.md): the times are compared with each other, and the large model takes most of a
// minute to read from HealthyData in memory.

import { createModel, createObject, type ArchimateModel, type ModelObject } from '@webarchi/core';
import { modelToTriples, resourceIri, modelIri } from '@webarchi/model-rdf';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { MAX_OPERATION_ITEMS, type Operation } from '../src/models/operations-contract.ts';
import { storedVersion } from '../src/models/versions.ts';
import { BASE_IRI, operate, operationsApp } from './operations-app.ts';

/** The items of the smaller operation; the larger names four times as many. */
const SMALL = 1000;
const LARGE = 4 * SMALL;
/**
 * The most that four times the items may cost, as a multiple of the cost of the smaller: linear
 * growth makes it about 4, and a little more for sorting and the collector; quadratic made it 16.
 */
const MAX_GROWTH = 8;

/** A model with `LARGE` business actors in the Business folder and an empty view. */
function costModel(): { readonly model: ArchimateModel; readonly business: string } {
  let ids = 0;
  const model = createModel('Cost', { newId: () => `folder-${String(++ids)}` });
  const folder = (type: string) =>
    model.folders.find((each) => each.type === type) as unknown as {
      id: string;
      elements: ModelObject[];
    };
  folder('business').elements = Array.from({ length: LARGE }, (_, index) =>
    createObject('BusinessActor', { id: `e-${String(index)}`, name: `Actor ${String(index)}` }),
  );
  folder('diagrams').elements = [createObject('ArchimateDiagramModel', { id: 'v', name: 'View' })];
  return { model, business: folder('business').id };
}

const range = (count: number) => Array.from({ length: count }, (_, index) => String(index));

/** The operations, each naming `count` items. */
const OPERATIONS: readonly (readonly [string, (count: number, business: string) => Operation])[] = [
  [
    'duplicate',
    (count) => ({
      type: 'duplicate',
      targets: range(count).map((index) => ({
        target: { kind: 'concept', id: `e-${index}` },
        id: `copy-${index}`,
      })),
    }),
  ],
  [
    'restore',
    (count, business) => ({
      type: 'restore',
      targets: range(count).map((index) => ({ kind: 'concept', id: `r-${index}` })),
      objects: range(count).map((index) => ({
        container: { kind: 'folder', id: business },
        object: { eClass: 'BusinessActor', id: `r-${index}`, name: 'Restored' },
      })),
      targetPositions: {},
    }),
  ],
  [
    'addComponents',
    (count) => ({
      type: 'addComponents',
      components: range(count).map((index) => ({
        container: { kind: 'view', id: 'v' },
        object: {
          eClass: 'DiagramModelArchimateObject',
          id: `d-${index}`,
          archimateElement: `e-${index}`,
          bounds: { eClass: 'Bounds', x: Number(index), y: 0, width: 120, height: 55 },
        },
      })),
    }),
  ],
];

let app: AppInstance;
let business: string;

beforeAll(async () => {
  const built = costModel();
  business = built.business;
  ({ app } = await operationsApp([['m1', built.model]]));
}, 60_000);

afterAll(async () => {
  await app.close();
});

/**
 * The time of the app-api's own work for a dry run of the operation, in milliseconds: the total
 * of its `Server-Timing` less the time of its HealthyData calls, whose in-memory stand-in searches
 * its triples one by one. The least of three runs, against the collector and other load.
 */
async function ownTime(operation: Operation): Promise<number> {
  let least = Infinity;
  for (let run = 0; run < 3; run++) {
    const response = await operate(app, operation, { dryRun: true });
    expect(response.statusCode, response.body.slice(0, 300)).toBe(200);
    const timing = String(response.headers['server-timing']);
    const duration = (name: string) =>
      Number(new RegExp(`${name};dur=([0-9.]+)`).exec(timing)?.[1] ?? Number.NaN);
    least = Math.min(least, duration('total') - duration('healthydata'));
  }
  return least;
}

describe('the cost of an operation', { timeout: 120_000 }, () => {
  it.each(OPERATIONS)('grows linearly with the items of %s', async (_name, operation) => {
    // Once before measuring, so that the code is compiled and the model's reads warm.
    await ownTime(operation(SMALL, business));
    const small = await ownTime(operation(SMALL, business));
    const large = await ownTime(operation(LARGE, business));
    expect(large).toBeLessThan(MAX_GROWTH * small);
  });
});

describe('an edit whose inverse would carry more than an operation takes', () => {
  it('is refused as too large, before anything is written', async () => {
    // One element with more properties than an operation takes: 600,000 triples, three times the
    // default capacity budget, as an installation with a raised budget can hold.
    let ids = 0;
    const model = createModel('Large', { newId: () => `folder-${String(++ids)}` });
    const business = model.folders.find((each) => each.type === 'business') as unknown as {
      elements: ModelObject[];
    };
    business.elements = [
      createObject('BusinessActor', {
        id: 'large',
        name: 'Large',
        properties: Array.from({ length: MAX_OPERATION_ITEMS + 1 }, () =>
          createObject('Property', { key: 'k', value: 'v' }),
        ),
      }),
      createObject('BusinessActor', { id: 'small', name: 'Small' }),
    ];
    const triples = modelToTriples(model, { baseIri: BASE_IRI, modelId: 'm1' });
    // The versions as the read models give them, from the triples as HealthyData stores them.
    const versionOf = (id: string) =>
      storedVersion(
        resourceIri(modelIri(BASE_IRI, 'm1'), 'concept', id),
        triples.map((triple) => ({ id: '', ...triple, object: triple.object.value })),
      );
    const large = await operationsApp([], { stored: triples });
    const writes = () => large.healthyData.stored().length;
    const before = writes();
    const remove = (id: string) =>
      operate(large.app, {
        type: 'delete',
        targets: [{ target: { kind: 'concept', id }, expected: versionOf(id) }],
      });

    const refused = await remove('large');

    expect(refused.statusCode, refused.body.slice(0, 300)).toBe(413);
    expect(refused.json()).toMatchObject({
      code: 'RequestTooLarge',
      message:
        'The restore that would undo this edit is larger than an operation may be: A list of ' +
        `the operation holds ${String(MAX_OPERATION_ITEMS + 1)} items; an operation takes at most ` +
        String(MAX_OPERATION_ITEMS),
    });
    expect(writes()).toBe(before);
    // An element whose inverse fits is deleted from the same model.
    expect((await remove('small')).statusCode).toBe(200);
    await large.app.close();
  }, 120_000);
});
