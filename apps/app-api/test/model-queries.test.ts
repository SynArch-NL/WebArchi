// The queries of a stored model that the reader, the editor, and the deletion share (issue #315):
// a large set of objects is searched in chunks at once and answered as one search answers it; the
// descent of a resource; and the permits of a read or an edit, which its calls to Trilibre share
// through whatever is built over the client, without a call that waits for another.

import { createModel, createObject, RDF_CLASSES, RDF_TERMS, type Folder } from '@webarchi/core';
import { memoryHealthyData, type MemoryHealthyData } from '@webarchi/healthydata-client/testing';
import {
  XSD_STRING,
  iri,
  literal,
  metadataIri,
  modelIri,
  propertyIri,
  resourceIri,
  type RdfTriple,
} from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import { createHealthyDataClient, type HealthyDataClient } from '../src/healthydata/client.ts';
import { CALLS_AT_ONCE, withinPermits, withPermits } from '../src/healthydata/permits.ts';
import { ARCHI_ID, predicateOf } from '../src/models/mapping.ts';
import { CHUNK, inModel, iriObject, modelQueries } from '../src/models/model-queries.ts';
import type { Operation } from '../src/models/operations-contract.ts';
import { overlayClient } from '../src/models/overlay.ts';
import { operate, operationsApp, targetKey, versionsOfEveryObject } from './operations-app.ts';

const BASE_IRI = 'https://synarch.nl/id/';
const MODEL = modelIri(BASE_IRI, 'm1');
const LATENCY_MS = 5;

const concept = (id: string) => resourceIri(MODEL, 'concept', id);
const folder = (id: string) => resourceIri(MODEL, 'folder', id);
const ids = (count: number, prefix: string) =>
  Array.from({ length: count }, (_, index) => `${prefix}${String(index)}`);

/** A resource of the model with its Archi ID, in a container. */
const resource = (subject: string, id: string, container: string): RdfTriple[] => [
  { subject, predicate: RDF_TERMS.model, object: iri(MODEL) },
  { subject, predicate: ARCHI_ID, object: literal(id, XSD_STRING) },
  { subject, predicate: RDF_TERMS.container, object: iri(container) },
];

/** A client of Trilibre in memory, and the objects of each pattern of the searches that it made. */
function over(triples: readonly RdfTriple[], latencyMs?: number) {
  const healthyData = memoryHealthyData(triples, latencyMs === undefined ? {} : { latencyMs });
  const client = createHealthyDataClient({
    baseUrl: new URL('http://healthydata.test'),
    timeoutMs: 30_000,
    fetch: healthyData.fetch,
  });
  const searches: number[][] = [];
  const counted: HealthyDataClient = {
    ...client,
    subjectGraphsMatching: (patterns, options) => {
      searches.push(patterns.map((pattern) => pattern.objects.length));
      return client.subjectGraphsMatching(patterns, options);
    },
  };
  return { healthyData, client: counted, queries: modelQueries(counted), searches };
}

const subjectsOf = (graphs: readonly { readonly subject: string }[]) =>
  graphs.map((graph) => graph.subject).sort();

describe('the search by a set of objects', () => {
  it('makes no call for no objects', async () => {
    const { healthyData, queries } = over([]);

    expect(await queries.searchByObjects([inModel(MODEL)], RDF_TERMS.container, [])).toEqual([]);
    expect(await queries.resourcesById(MODEL, [])).toEqual([]);
    expect(await queries.byIds(MODEL, [])).toEqual(new Map());
    expect(await queries.resourcesAt(MODEL, [])).toEqual([]);
    expect(await queries.contentsOf([])).toEqual([]);
    expect(await queries.ownedBy([])).toEqual([]);

    expect(healthyData.calls()).toBe(0);
  });

  it('searches a chunk at a time, all of them at once, and finds what one search finds', async () => {
    const all = ids(2 * CHUNK + 1, 'e-');
    const triples = all.flatMap((id) => resource(concept(id), id, folder('f')));
    const { healthyData, queries, searches } = over(triples, LATENCY_MS);

    const found = await queries.resourcesById(MODEL, all);

    expect(subjectsOf(found)).toEqual(all.map(concept).sort());
    expect(searches).toEqual([
      [1, CHUNK],
      [1, CHUNK],
      [1, 1],
    ]);
    expect(healthyData.maxOpen()).toBe(3);
  });

  it('answers a subject once that the chunks of several of its objects find', async () => {
    // A concept may have several specializations: its graph comes back from the search of each.
    const reference = predicateOf('Profiles.profiles');
    const profiles = ids(CHUNK + 1, 'p-').map((id) => resourceIri(MODEL, 'profile', id));
    const subject = concept('e');
    const { queries, searches } = over([
      ...resource(subject, 'e', folder('f')),
      ...profiles.map((profile) => ({ subject, predicate: reference, object: iri(profile) })),
    ]);

    const found = await queries.searchByObjects([], reference, profiles.map(iriObject));

    expect(searches).toHaveLength(2);
    expect(found.map((graph) => graph.subject)).toEqual([subject]);
  });
});

describe('the resources of a model', () => {
  const property = propertyIri(concept('a'), 0);
  const triples = [
    ...resource(concept('a'), 'a', folder('f')),
    ...resource(concept('b'), 'b', folder('f')),
    { subject: property, predicate: RDF_TERMS.model, object: iri(MODEL) },
    { subject: property, predicate: RDF_TERMS.container, object: iri(concept('a')) },
    { subject: property, predicate: RDF_TERMS.type, object: iri(RDF_CLASSES.Property.iri) },
  ];

  it('are found by their Archi IDs, each asked for once', async () => {
    const { queries, searches } = over(triples);

    const byId = await queries.byIds(MODEL, ['a', 'none', 'a', 'b']);

    expect(searches).toEqual([[1, 3]]);
    expect([...byId].map(([id, graph]) => [id, graph.subject]).sort()).toEqual([
      ['a', concept('a')],
      ['b', concept('b')],
    ]);
  });

  it('are found at their IRIs, and no other IRI is asked for', async () => {
    const { queries, searches } = over(triples);
    const elsewhere = resourceIri(modelIri(BASE_IRI, 'm2'), 'concept', 'a');

    expect(await queries.resourcesAt(MODEL, [elsewhere, property, metadataIri(MODEL)])).toEqual([]);
    expect(searches).toEqual([]);
    expect(subjectsOf(await queries.resourcesAt(MODEL, [concept('b'), elsewhere]))).toEqual([
      concept('b'),
    ]);
    expect(searches).toEqual([[1, 1]]);
  });

  it('are found by what holds them, all of it or of the classes', async () => {
    const { queries } = over(triples);

    expect(subjectsOf(await queries.contentsOf([folder('f')]))).toEqual([
      concept('a'),
      concept('b'),
    ]);
    expect(subjectsOf(await queries.ownedBy([folder('f'), concept('a')]))).toEqual([property]);
  });

  it('are read with everything they contain, a level at a time', async () => {
    const { queries, client, searches } = over(triples);
    const root = { subject: folder('f'), triples: await client.triplesOfSubject(folder('f')) };
    const reached: { level: string[]; searches: number }[] = [];

    const found = await queries.subtreeOf(MODEL, [root], (level) => {
      reached.push({ level: subjectsOf(level), searches: searches.length });
    });

    // The given resource first, then its contents. The property has no Archi ID and ends the
    // descent: nothing is searched in it.
    expect(found[0]).toBe(root);
    expect(subjectsOf(found)).toEqual([folder('f'), concept('a'), concept('b'), property].sort());
    expect(searches).toEqual([[1], [2]]);
    // What a level names is asked for once the search of the next has begun (F5, #248).
    expect(reached).toEqual([
      { level: [folder('f')], searches: 1 },
      { level: [concept('a'), concept('b')], searches: 2 },
      { level: [property], searches: 2 },
    ]);
  });
});

describe('the permits of a read or an edit', () => {
  /** Folders with a concept each, every concept with a property: three levels per folder. */
  const roots = ids(5 * CALLS_AT_ONCE, 'f-');
  const nested = roots.flatMap((id) => {
    const owned = propertyIri(concept(id), 0);
    return [
      ...resource(folder(id), id, MODEL),
      ...resource(concept(id), id, folder(id)),
      { subject: owned, predicate: RDF_TERMS.container, object: iri(concept(id)) },
      { subject: owned, predicate: RDF_TERMS.type, object: iri(RDF_CLASSES.Property.iri) },
    ];
  });

  /** The descent of every folder at once, each of whose calls comes after another has answered. */
  async function descend(client: HealthyDataClient) {
    const queries = modelQueries(client);
    const found = await Promise.all(
      roots.map(async (id) => {
        const triples = await client.triplesOfSubject(folder(id));
        return queries.subtreeOf(MODEL, [{ subject: folder(id), triples }]);
      }),
    );
    return found.map((graphs) => graphs.length);
  }

  const complete = roots.map(() => 3);
  const openWhile = async (
    healthyData: MemoryHealthyData,
    run: () => Promise<number[]>,
  ): Promise<number> => {
    expect(await run()).toEqual(complete);
    return healthyData.maxOpen();
  };

  it('hold the queries to a few calls at a time, also over the overlays of a compound', async () => {
    // Every descent waits for a permit at each of its calls while the others hold them all: a call
    // that held one while it waited for another call would leave them waiting for good.
    const direct = over(nested, LATENCY_MS);
    const client = withinPermits(direct.client);
    expect(await openWhile(direct.healthyData, () => withPermits(() => descend(client)))).toBe(
      CALLS_AT_ONCE,
    );

    // As a paste within a compound reads: an overlay over an overlay over the client.
    const overlaid = over(nested, LATENCY_MS);
    const inner = overlayClient(overlayClient(withinPermits(overlaid.client)).client).client;
    expect(await openWhile(overlaid.healthyData, () => withPermits(() => descend(inner)))).toBe(
      CALLS_AT_ONCE,
    );
  });

  it('are of one read or edit, and none are taken outside one', async () => {
    const { healthyData, client } = over(nested, LATENCY_MS);
    const limited = withinPermits(client);

    await Promise.all([withPermits(() => descend(limited)), withPermits(() => descend(limited))]);
    expect(healthyData.maxOpen()).toBe(2 * CALLS_AT_ONCE);

    await descend(limited);
    expect(healthyData.maxOpen()).toBe(roots.length);
  });

  it('start no call that still waits when the read or the edit has answered', async () => {
    const { healthyData, client } = over(nested, LATENCY_MS);
    const limited = withinPermits(client);
    const refused = new Error('the first object is refused');

    const answer = withPermits(() =>
      Promise.all(
        roots.map(async (id, index) => {
          await limited.triplesOfSubject(folder(id));
          if (index === 0) {
            throw refused;
          }
        }),
      ),
    );

    await expect(answer).rejects.toBe(refused);
    // Long enough for every call that waited to have run, had it been started.
    await new Promise((resolve) => setTimeout(resolve, 20 * LATENCY_MS));
    // The calls that were open, and at most as many that took their permits before the answer.
    expect(healthyData.calls()).toBeLessThanOrEqual(2 * CALLS_AT_ONCE);
  });
});

describe('the searches of an edit', { timeout: 60_000 }, () => {
  it('name no more objects than a chunk holds, however many the operation names', async () => {
    // More relationships between two actors than a chunk holds, each shown by a connection. Their
    // connections were asked for in one search, which Trilibre refuses above its own limit.
    const count = CHUNK + 1;
    const model = createModel('Many');
    const relationships = ids(count, 'r-').map((id) =>
      createObject('AssociationRelationship', { id, source: 'a', target: 'b' }),
    );
    const connections = relationships.map(({ id }) =>
      createObject('DiagramModelArchimateConnection', {
        id: `c-${id}`,
        source: 'fa',
        target: 'fb',
        archimateRelationship: id,
      }),
    );
    const bounds = createObject('Bounds', { x: 0, y: 0, width: 120, height: 55 });
    const figure = (id: string, element: string, sourceConnections: typeof connections) =>
      createObject('DiagramModelArchimateObject', {
        id,
        archimateElement: element,
        bounds,
        sourceConnections,
      });
    const elements: Partial<Record<string, Folder['elements']>> = {
      business: ['a', 'b'].map((id) => createObject('BusinessActor', { id, name: id })),
      relations: relationships,
      diagrams: [
        createObject('ArchimateDiagramModel', {
          id: 'v',
          name: 'V',
          children: [figure('fa', 'a', connections), figure('fb', 'b', [])],
        }),
      ],
    };
    const folders = model.folders.map((each) => ({
      ...each,
      elements: elements[each.type] ?? each.elements,
    }));
    const searched: number[] = [];
    const { app, healthyData } = await operationsApp([['m1', { ...model, folders }]], {
      beforeCall: async (request) => {
        if (request.method === 'POST' && new URL(request.url).pathname.endsWith('/search')) {
          const { patterns } = (await request.clone().json()) as {
            patterns: { objects: unknown[] }[];
          };
          searched.push(...patterns.map((pattern) => pattern.objects.length));
        }
      },
    });
    try {
      const versions = versionsOfEveryObject(healthyData, 'm1');
      const targets = relationships.map(({ id }) => {
        const target = { kind: 'concept' as const, id };
        return { target, expected: versions.get(targetKey(target))?.version ?? '' };
      });
      const operation: Operation = { type: 'invertRelationships', targets };

      const inverted = await operate(app, operation);

      expect(inverted.statusCode, inverted.body.slice(0, 300)).toBe(200);
      const answer = inverted.json<{ versions: { target: { id: string } }[] }>();
      expect(answer.versions.map(({ target }) => target.id).sort()).toEqual(
        relationships.flatMap(({ id }) => [id, `c-${id}`]).sort(),
      );
      expect(Math.max(...searched)).toBe(CHUNK);
    } finally {
      await app.close();
    }
  });
});
