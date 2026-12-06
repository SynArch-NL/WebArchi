// The work of an operation follows the objects it names (issue #359), counted rather than timed, so
// that a walk which grows with the square of the objects fails however fast the machine is: the
// steps over the places of a list (`ListPlaces`), the triples that the versions of a delete visit,
// the reads of the targets while a view edit finds the versions of its inverse, and the triples
// that the overlay of a compound walks when its later operations read through the changes of the
// earlier ones (issue #425). Four times the objects may cost at most six times the work: linear
// growth makes it about 4, a walk per object about 16.

import { createModel, createObject, type ModelObject } from '@webarchi/core';
import { modelIri, modelToTriples, resourceIri } from '@webarchi/model-rdf';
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

/** The empty folders in the Business folder, one for each later restore of a compound. */
const STEP_FOLDERS = 20;

/**
 * A model with `LARGE` actors shown in a view, and `LARGE` actors in no view, in the Business
 * folder, which also holds the empty folders `steps-0` to `steps-19`.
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
  folder('business').elements = [...actors('shown'), ...actors('alone')];
  folder('business').folders = Array.from({ length: STEP_FOLDERS }, (_, index) =>
    createObject('Folder', { id: `steps-${String(index)}`, name: 'Steps', type: 'user' }),
  );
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

  it('read none of the resources that a restore before them created from HealthyData', async () => {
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
