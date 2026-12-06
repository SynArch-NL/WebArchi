// The work of an operation follows the objects it names (issue #359), counted rather than timed, so
// that a walk which grows with the square of the objects fails however fast the machine is: the
// steps over the places of a list (`ListPlaces`), the triples that the versions of a delete visit,
// and the reads of the targets while a view edit finds the versions of its inverse. Four times the
// objects may cost at most six times the work: linear growth makes it about 4, a walk per object
// about 16.

import { createModel, createObject, type ModelObject } from '@webarchi/core';
import { modelIri, modelToTriples, resourceIri } from '@webarchi/model-rdf';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { StoredTriple } from '../src/healthydata/client.ts';
import type { Operation } from '../src/models/operations-contract.ts';
import type * as Versions from '../src/models/versions.ts';
import type { ViewContent } from '../src/models/read-contract.ts';

/** The triples that the versions of stored triples visited. */
const visited = vi.hoisted(() => ({ triples: 0 }));

vi.mock('../src/models/versions.ts', async (importOriginal) => {
  const original = await importOriginal<typeof Versions>();
  return {
    ...original,
    storedVersion: (owner: string, triples: Iterable<StoredTriple>) => {
      const all = [...triples];
      visited.triples += all.length;
      return original.storedVersion(owner, all);
    },
    storedVersions: (owners: Iterable<string>, triples: Iterable<StoredTriple>) => {
      const all = [...triples];
      visited.triples += all.length;
      return original.storedVersions(owners, all);
    },
  };
});

import { ListPlaces } from '../src/models/operations.ts';
import { storedVersion } from '../src/models/versions.ts';
import { BASE_IRI, operate, operationsApp, type OperationsApp } from './operations-app.ts';

/** The objects of the smaller operation; the larger names four times as many. */
const SMALL = 250;
const LARGE = 4 * SMALL;
/** The most that four times the objects may cost, as a multiple of the cost of the smaller. */
const MAX_GROWTH = 6;

/** A set that counts the places that a walk over it visits. */
class CountedSet extends Set<number> {
  visits = 0;

  override *[Symbol.iterator](): SetIterator<number> {
    for (const place of super.values()) {
      this.visits++;
      yield place;
    }
  }
}

describe('the places of a list (ListPlaces)', () => {
  /** The places visited while `count` objects go to the end of a list that holds `count`. */
  const visits = (count: number) => {
    const taken = new CountedSet(Array.from({ length: count }, (_, index) => index));
    const places = new ListPlaces(new Map([['list', taken]]));
    for (let index = 0; index < count; index++) {
      expect(places.claim('list')).toBe(count + index);
    }
    return taken.visits;
  };

  it('walks a list once, however many objects go to its end', () => {
    expect(visits(SMALL)).toBe(SMALL);
    expect(visits(LARGE)).toBeLessThan(MAX_GROWTH * visits(SMALL));
  });
});

/** A model with `LARGE` actors shown in a view, and `LARGE` actors in no view. */
function workModel() {
  let ids = 0;
  const model = createModel('Work', { newId: () => `folder-${String(++ids)}` });
  const folder = (type: string) =>
    model.folders.find((each) => each.type === type) as unknown as { elements: ModelObject[] };
  const actors = (prefix: string) =>
    Array.from({ length: LARGE }, (_, index) =>
      createObject('BusinessActor', { id: `${prefix}-${String(index)}`, name: 'Actor' }),
    );
  folder('business').elements = [...actors('shown'), ...actors('alone')];
  folder('diagrams').elements = [
    createObject('ArchimateDiagramModel', {
      id: 'v',
      name: 'View',
      children: Array.from({ length: LARGE }, (_, index) =>
        createObject('DiagramModelArchimateObject', {
          id: `d-${String(index)}`,
          archimateElement: `shown-${String(index)}`,
          bounds: createObject('Bounds', { x: 10 * index, y: 0, width: 120, height: 55 }),
        }),
      ),
    }),
  ];
  return model;
}

let work: OperationsApp;
let triples: ReturnType<typeof modelToTriples>;

beforeAll(async () => {
  const model = workModel();
  triples = modelToTriples(model, { baseIri: BASE_IRI, modelId: 'm1' });
  work = await operationsApp([['m1', model]]);
}, 60_000);

afterAll(async () => {
  await work.app.close();
});

const range = (count: number) => Array.from({ length: count }, (_, index) => String(index));

describe('the versions of a delete', { timeout: 60_000 }, () => {
  /** The triples that the versions visit in a dry run of the delete of `count` actors. */
  async function triplesVisited(count: number): Promise<number> {
    const stored = triples.map((triple) => ({ id: '', ...triple, object: triple.object.value }));
    const versionOf = (id: string) =>
      storedVersion(resourceIri(modelIri(BASE_IRI, 'm1'), 'concept', id), stored);
    const operation: Operation = {
      type: 'delete',
      targets: range(count).map((index) => ({
        target: { kind: 'concept', id: `alone-${index}` },
        expected: versionOf(`alone-${index}`),
      })),
    };
    visited.triples = 0;
    const response = await operate(work.app, operation, { dryRun: true });
    expect(response.statusCode, response.body.slice(0, 300)).toBe(200);
    return visited.triples;
  }

  it('visit the deleted triples once, however many targets it names', async () => {
    const small = await triplesVisited(SMALL);
    expect(small).toBeGreaterThan(0);
    expect(await triplesVisited(LARGE)).toBeLessThan(MAX_GROWTH * small);
  });
});

describe("the versions of a view edit's inverse", { timeout: 60_000 }, () => {
  /** The reads of the targets' kinds in a dry run of a setBounds of `count` objects. */
  async function targetReads(count: number): Promise<number> {
    const view = (await work.app.inject({ url: '/api/models/m1/views/v' })).json<ViewContent>();
    let reads = 0;
    // A target that counts the reads of its kind, which every comparison of two targets reads.
    const counted = (id: string) => ({
      get kind() {
        reads++;
        return 'component' as const;
      },
      id,
    });
    const operation: Operation = {
      type: 'setBounds',
      changes: range(count).map((index) => ({
        target: counted(`d-${index}`),
        expected: view.versions[`d-${index}`] ?? '',
        bounds: { x: 10 * Number(index), y: 100, width: 120, height: 55 },
      })),
    };
    const result = await work.editor.apply(
      'm1',
      { operation, dryRun: true },
      { mayCopyFrom: () => Promise.resolve(true) },
    );
    expect(result.inverse.type).toBe('setBounds');
    return reads;
  }

  it('are found by target, without a walk over the versions for each', async () => {
    const small = await targetReads(SMALL);
    expect(small).toBeGreaterThan(0);
    expect(await targetReads(LARGE)).toBeLessThan(MAX_GROWTH * small);
  });
});
