// The work of an operation follows the objects it names (issue #359), counted rather than timed, so
// that a walk which grows with the square of the objects fails however fast the machine is: the
// steps over the places of a list (`ListPlaces`) and over its heap, the triples that the versions
// of a delete visit, the reads of the targets while a view edit finds the versions of its inverse,
// and the triples that the overlay of a compound walks when its later operations read through the
// changes of the earlier ones (issue #425), and the places that a move, a reparent, and a change of
// connection ends visit while they put many objects at the end of one list (issue #426). Four times
// the objects may cost at most six times the work: linear growth makes it about 4, a walk per
// object about 16.

import { createModel, createObject, type ModelObject } from '@webarchi/core';
import { modelIri, modelToTriples, resourceIri } from '@webarchi/model-rdf';
import fc from 'fast-check';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { HealthyDataClient, StoredTriple } from '../src/healthydata/client.ts';
import type {
  Operation,
  RestoreOperation,
  SingleOperation,
} from '../src/models/operations-contract.ts';
import type * as OverlayModule from '../src/models/overlay.ts';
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

/**
 * The overlays that the compounds made, whose reads count the triples they walk, and the subjects
 * whose triples they read from HealthyData.
 */
const overlays = vi.hoisted(() => ({ made: [] as OverlayModule.Overlay[], read: [] as string[] }));

vi.mock('../src/models/overlay.ts', async (importOriginal) => {
  const original = await importOriginal<typeof OverlayModule>();
  return {
    ...original,
    overlayClient: (client: HealthyDataClient) => {
      const overlay = original.overlayClient({
        ...client,
        triplesOfSubject: (subject) => {
          overlays.read.push(subject);
          return client.triplesOfSubject(subject);
        },
      });
      overlays.made.push(overlay);
      return overlay;
    },
  };
});

import { ListPlaces } from '../src/models/editor/list-places.ts';
import { storedVersion } from '../src/models/versions.ts';
import { BASE_IRI, operate, operationsApp, type OperationsApp } from './operations-app.ts';

/** A claim of a place in a list, wanted or at its end, or a release of a place. */
interface Step {
  key: 'a' | 'b';
  wanted?: number;
  release?: number;
}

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

  /**
   * The reads and writes of the places on the heaps while `count` objects go to the end of a list
   * that holds `count`, the end being freed after every third claim, so that the heap also drops
   * places from its top.
   */
  const heapSteps = (count: number) => {
    let steps = 0;
    const isPlace = (key: string | symbol) => typeof key === 'string' && /^\d+$/.test(key);
    const counted: ProxyHandler<number[]> = {
      get: (target, key, receiver) => {
        if (isPlace(key)) {
          steps++;
        }
        const value: unknown = Reflect.get(target, key, receiver);
        return value;
      },
      set: (target, key, value, receiver) => {
        if (isPlace(key)) {
          steps++;
        }
        return Reflect.set(target, key, value, receiver);
      },
    };
    const taken = new Set(Array.from({ length: count }, (_, index) => index));
    const places = new ListPlaces(new Map([['list', taken]]), () => new Proxy([], counted));
    for (let index = 0; index < count; index++) {
      const place = places.claim('list');
      if (index % 3 === 2) {
        places.release('list', place);
      }
    }
    return steps;
  };

  it('finds the end of a list in the logarithm of the list per claim', () => {
    expect(heapSteps(LARGE)).toBeLessThan(MAX_GROWTH * heapSteps(SMALL));
  });

  it('frees a place for a later claim, and puts the end after the highest place that remains', () => {
    const places = new ListPlaces(new Map([['list', new Set([0, 1, 2])]]));
    expect(places.claim('list')).toBe(3);
    places.release('list', 1);
    places.release('list', 3);
    expect(places.claim('list', 1)).toBe(1);
    // The end that the list reached was freed: a later claim goes after the place 2.
    expect(places.claim('list')).toBe(3);
    places.release('list', 3);
    places.release('list', 2);
    expect(places.claim('list')).toBe(2);
  });

  it('gives the places that a walk over the list gave, through any claims and releases', () => {
    // The places as they were found before issue #426: the highest place taken, plus one, by a
    // walk over the list at every claim.
    const oracle = (start: number[], steps: Step[]) => {
      const lists = new Map([
        ['a', new Set(start)],
        ['b', new Set<number>()],
      ]);
      return steps.map((step) => {
        const used = lists.get(step.key) ?? new Set<number>();
        if (step.release !== undefined) {
          used.delete(step.release);
          return undefined;
        }
        const place =
          step.wanted !== undefined && !used.has(step.wanted)
            ? step.wanted
            : Math.max(-1, ...used) + 1;
        used.add(place);
        return place;
      });
    };
    const actual = (start: number[], steps: Step[]) => {
      const places = new ListPlaces(new Map([['a', new Set(start)]]));
      return steps.map((step) => {
        if (step.release !== undefined) {
          places.release(step.key, step.release);
          return undefined;
        }
        return places.claim(step.key, step.wanted);
      });
    };
    const place = fc.integer({ min: 0, max: 12 });
    const step: fc.Arbitrary<Step> = fc.oneof(
      fc.record({ key: fc.constantFrom('a', 'b'), release: place }),
      fc.record({ key: fc.constantFrom('a', 'b'), wanted: place }, { requiredKeys: ['key'] }),
    );
    fc.assert(
      fc.property(
        fc.uniqueArray(place, { maxLength: 8 }),
        fc.array(step, { maxLength: 30 }),
        (start, steps) => {
          expect(actual(start, steps)).toEqual(oracle(start, steps));
        },
      ),
      { numRuns: 2000 },
    );
  });
});

/** The empty folders in the Business folder, one for each later restore of a compound. */
const STEP_FOLDERS = 20;

/**
 * A model with `LARGE` actors shown in a view, and `LARGE` actors in no view, in the Business
 * folder, which also holds the empty folders `steps-0` to `steps-19` and `gathered`. Each shown
 * actor has an association to the actor `hub`, whose connection in the view ends at the first of
 * its two figures, `hub-1` and `hub-2`; the view also holds the empty group `g`.
 */
function workModel() {
  let ids = 0;
  const model = createModel('Work', { newId: () => `folder-${String(++ids)}` });
  const folder = (type: string) =>
    model.folders.find((each) => each.type === type) as unknown as {
      elements: ModelObject[];
      folders: ModelObject[];
    };
  const actors = (prefix: string) =>
    Array.from({ length: LARGE }, (_, index) =>
      createObject('BusinessActor', { id: `${prefix}-${String(index)}`, name: 'Actor' }),
    );
  folder('business').elements = [
    ...actors('shown'),
    ...actors('alone'),
    createObject('BusinessActor', { id: 'hub', name: 'Hub' }),
  ];
  folder('business').folders = [
    ...Array.from({ length: STEP_FOLDERS }, (_, index) =>
      createObject('Folder', { id: `steps-${String(index)}`, name: 'Steps', type: 'user' }),
    ),
    createObject('Folder', { id: 'gathered', name: 'Gathered', type: 'user' }),
  ];
  folder('relations').elements = Array.from({ length: LARGE }, (_, index) =>
    createObject('AssociationRelationship', {
      id: `r-${String(index)}`,
      source: `shown-${String(index)}`,
      target: 'hub',
    }),
  );
  const hubFigure = (id: string, x: number) =>
    createObject('DiagramModelArchimateObject', {
      id,
      archimateElement: 'hub',
      bounds: createObject('Bounds', { x, y: 400, width: 120, height: 55 }),
    });
  folder('diagrams').elements = [
    createObject('ArchimateDiagramModel', {
      id: 'v',
      name: 'View',
      children: [
        ...Array.from({ length: LARGE }, (_, index) =>
          createObject('DiagramModelArchimateObject', {
            id: `d-${String(index)}`,
            archimateElement: `shown-${String(index)}`,
            bounds: createObject('Bounds', { x: 10 * index, y: 0, width: 120, height: 55 }),
            sourceConnections: [
              createObject('DiagramModelArchimateConnection', {
                id: `c-${String(index)}`,
                archimateRelationship: `r-${String(index)}`,
                source: `d-${String(index)}`,
                target: 'hub-1',
              }),
            ],
          }),
        ),
        hubFigure('hub-1', 0),
        hubFigure('hub-2', 200),
        createObject('DiagramModelGroup', {
          id: 'g',
          name: 'Group',
          bounds: createObject('Bounds', { x: 0, y: 600, width: 400, height: 400 }),
        }),
      ],
    }),
  ];
  return model;
}

let work: OperationsApp;
let triples: ReturnType<typeof modelToTriples>;
/** The ID of the Business folder. */
let business: string;

beforeAll(async () => {
  const model = workModel();
  business = model.folders.find((each) => each.type === 'business')?.id ?? '';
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

describe('the reads of a compound through the changes of its earlier operations', () => {
  /** The operations of a compound for which the larger names four times as many. */
  const STEPS = 5;

  /** A restore of `count` actors into a folder. */
  const restore = (prefix: string, count: number, folder: string): RestoreOperation => ({
    type: 'restore',
    targets: range(count).map((index) => ({ kind: 'concept', id: `${prefix}-${index}` })),
    objects: range(count).map((index) => ({
      container: { kind: 'folder', id: folder },
      object: { eClass: 'BusinessActor', id: `${prefix}-${index}`, name: 'Restored' },
    })),
    targetPositions: {},
  });

  /** The triples that the overlays walked in a dry run of a compound; its reads in `overlays.read`. */
  async function dryRun(operations: SingleOperation[]): Promise<number> {
    overlays.made = [];
    overlays.read = [];
    const response = await operate(work.app, { type: 'compound', operations }, { dryRun: true });
    expect(response.statusCode, response.body.slice(0, 300)).toBe(200);
    expect(overlays.made.length).toBeGreaterThan(0);
    return overlays.made.reduce((sum, overlay) => sum + overlay.visited(), 0);
  }

  /**
   * The triples that the overlays walked in a dry run of a compound that restores `count` actors
   * into the Business folder and then `steps` actors one by one, each into a folder of its own,
   * all of which read after the large restore. Each later restore reads every object of its
   * folder, and through the overlay that read returns the objects that earlier restores put there
   * (#435): with a folder each, no read returns an object of another operation, so what the
   * overlays walk is their own work, which stays linear in both.
   */
  const pendingVisited = (count: number, steps: number) =>
    dryRun([
      restore('restored', count, business),
      ...range(steps).map((step) => restore(`step-${step}`, 1, `steps-${step}`)),
    ]);

  /** The reads of subjects from HealthyData whose IRI starts with that of a resource. */
  const readsOf = (kind: 'component' | 'concept' | 'view', prefix: string) => {
    const start = resourceIri(modelIri(BASE_IRI, 'm1'), kind, prefix);
    return overlays.read.filter((subject) => subject.startsWith(start));
  };

  it(
    'visit what they read, not every change of the operations before them',
    { timeout: 120_000 },
    async () => {
      expect(4 * STEPS).toBeLessThanOrEqual(STEP_FOLDERS);
      const small = await pendingVisited(SMALL, STEPS);
      expect(small).toBeGreaterThan(0);
      expect(await pendingVisited(LARGE, STEPS)).toBeLessThan(MAX_GROWTH * small);
      expect(await pendingVisited(SMALL, 4 * STEPS)).toBeLessThan(MAX_GROWTH * small);
      expect(await pendingVisited(LARGE, 4 * STEPS)).toBeLessThan(MAX_GROWTH * small);
    },
  );

  it('read none of the resources that a restore before them created from Trilibre', async () => {
    await pendingVisited(SMALL, STEPS);
    expect(overlays.read.length).toBeGreaterThan(0);
    expect(readsOf('concept', 'restored-')).toEqual([]);
  });

  it('read none of the components that an addComponents or a generateView before them created', async () => {
    const later = restore('later', 1, 'steps-0');
    await dryRun([
      {
        type: 'addComponents',
        components: range(SMALL).map((index) => ({
          container: { kind: 'view', id: 'v' },
          object: {
            eClass: 'DiagramModelArchimateObject',
            id: `added-${index}`,
            archimateElement: `alone-${index}`,
            bounds: { x: 10 * Number(index), y: 100, width: 120, height: 55 },
          },
        })),
      },
      later,
    ]);
    expect(overlays.read.length).toBeGreaterThan(0);
    expect(readsOf('component', 'added-')).toEqual([]);

    await dryRun([
      {
        type: 'generateView',
        id: 'generated',
        elements: range(SMALL).map((index) => `alone-${index}`),
        viewpoint: '',
        name: 'Generated',
        allConnections: false,
      },
      later,
    ]);
    expect(overlays.read.length).toBeGreaterThan(0);
    // The objects of a generated view take new Archi IDs, so they are told by their kind: the
    // restore after it reads no component, of that view or of the view `v`.
    expect([...readsOf('view', 'generated'), ...readsOf('component', '')]).toEqual([]);
  });
});

/**
 * The places that walks over sets visit while `run` runs: a move that finds the end of its list by
 * a walk over the places taken in it visits them once per object (issue #426).
 */
async function setVisits(run: () => Promise<void>): Promise<number> {
  const prototype = Set.prototype as { [Symbol.iterator]: () => SetIterator<unknown> };
  const original = prototype[Symbol.iterator];
  let visits = 0;
  prototype[Symbol.iterator] = function* counted(this: Set<unknown>): SetIterator<unknown> {
    for (const value of original.call(this)) {
      visits++;
      yield value;
    }
  };
  try {
    await run();
  } finally {
    prototype[Symbol.iterator] = original;
  }
  return visits;
}

describe('the places of many objects moved into one list (issue #426)', { timeout: 60_000 }, () => {
  const versionOf = (kind: 'concept', id: string) => {
    const stored = triples.map((triple) => ({ id: '', ...triple, object: triple.object.value }));
    return storedVersion(resourceIri(modelIri(BASE_IRI, 'm1'), kind, id), stored);
  };

  /** The places visited in a dry run of `operation`, whose answer is checked. */
  const visitsOf = (operation: Operation) =>
    setVisits(async () => {
      const response = await operate(work.app, operation, { dryRun: true });
      expect(response.statusCode, response.body.slice(0, 300)).toBe(200);
    });

  it('a move of actors into one folder walks its places once', async () => {
    const move = (count: number): Operation => ({
      type: 'move',
      moves: range(count).map((index) => ({
        target: { kind: 'concept', id: `alone-${index}` },
        expected: versionOf('concept', `alone-${index}`),
        folder: 'gathered',
      })),
    });
    const small = await visitsOf(move(SMALL));
    expect(small).toBeGreaterThan(0);
    expect(await visitsOf(move(LARGE))).toBeLessThan(MAX_GROWTH * small);
  });

  it('a reparent of diagram objects into one group walks its places once', async () => {
    const view = (await work.app.inject({ url: '/api/models/m1/views/v' })).json<ViewContent>();
    const reparent = (count: number): Operation => ({
      type: 'reparentComponents',
      moves: range(count).map((index) => ({
        target: { kind: 'component', id: `d-${index}` },
        expected: view.versions[`d-${index}`] ?? '',
        container: { kind: 'component', id: 'g' },
        bounds: { x: 10, y: 10, width: 120, height: 55 },
      })),
    });
    const small = await visitsOf(reparent(SMALL));
    expect(small).toBeGreaterThan(0);
    expect(await visitsOf(reparent(LARGE))).toBeLessThan(MAX_GROWTH * small);
  });

  it('a change of the target of connections to one figure walks its places once', async () => {
    const view = (await work.app.inject({ url: '/api/models/m1/views/v' })).json<ViewContent>();
    const reconnect = (count: number): Operation => ({
      type: 'setConnectionEnds',
      relationships: [],
      connections: range(count).map((index) => ({
        target: { kind: 'component', id: `c-${index}` },
        expected: view.versions[`c-${index}`] ?? '',
        ends: { source: `d-${index}`, target: 'hub-2' },
        bendpoints: [],
      })),
    });
    const small = await visitsOf(reconnect(SMALL));
    expect(small).toBeGreaterThan(0);
    expect(await visitsOf(reconnect(LARGE))).toBeLessThan(MAX_GROWTH * small);
  });
});
