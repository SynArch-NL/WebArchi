import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  ELEMENT_TYPES,
  MATRIX_RELATIONSHIP_CONCEPT,
  RELATIONSHIP_TYPES,
  VIEWPOINTS,
  relationshipsMatrix,
  type ConceptType,
} from '@webarchi/core';
import { profileTriples } from '@webarchi/semantic-install';

import type { AppInstance } from '../src/app-instance.ts';
import { buildApp } from '../src/app.ts';
import { HealthyDataError, type HealthyDataClient } from '../src/healthydata/client.ts';
import { MetamodelError, loadInstalledMetamodel } from '../src/metamodel/installed-metamodel.ts';
import { createMetamodelService, type MetamodelService } from '../src/metamodel/service.ts';
import { createModelReader } from '../src/models/reader.ts';
import { memoryClient, type QuadLike } from './memory-client.ts';
import { UNUSED_EDITOR, UNUSED_TEMPLATES, UNUSED_IMPORTER } from './unused-editor.ts';

const AM = 'https://synarch.nl/ns/archimate#';
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const ASSETS: readonly QuadLike[] = profileTriples('empty');

/** The assets without the triples that match, plus extra triples. */
function variant(
  remove: (quad: QuadLike) => boolean,
  extra: readonly [string, string, string][] = [],
): QuadLike[] {
  return [
    ...ASSETS.filter((quad) => !remove(quad)),
    // An object that is an IRI here starts with `https://`; any other is a string.
    ...extra.map(([subject, predicate, object]) => ({
      subject: { value: subject },
      predicate: { value: predicate },
      object: { termType: object.startsWith('https://') ? 'NamedNode' : 'Literal', value: object },
    })),
  ];
}

// One Fastify instance per file (docs/testing.md); each test puts its own metamodel service
// behind it.
let service: MetamodelService = createMetamodelService(() =>
  Promise.reject(new Error('no service for this test')),
);
let app: AppInstance | undefined;

function appUnderTest(): AppInstance {
  if (app === undefined) {
    throw new Error('The app was not built; see the beforeAll failure.');
  }
  return app;
}

function useHealthyData(healthyData: HealthyDataClient): MetamodelService {
  service = createMetamodelService(() => loadInstalledMetamodel(healthyData));
  return service;
}

beforeAll(async () => {
  app = await buildApp({
    config: { logLevel: 'silent', revision: 'test-revision', importMaxBytes: 1024 * 1024 },
    models: UNUSED_IMPORTER,
    catalog: {
      list: () => Promise.reject(new Error('unused')),
      exportFile: () => Promise.reject(new Error('unused')),
      validate: () => Promise.reject(new Error('unused')),
      readModel: () => Promise.reject(new Error('unused')),
    },
    healthyData: memoryClient(),
    reader: createModelReader({ client: memoryClient(), baseIri: 'https://synarch.nl/id/' }),
    editor: UNUSED_EDITOR,
    templates: UNUSED_TEMPLATES,
    metamodel: {
      get: () => service.get(),
      current: () => service.current(),
      status: () => service.status(),
      start: () => {
        service.start();
      },
      stop: () => {
        service.stop();
      },
    },
  });
  await app.ready();
}, 30_000);

afterAll(async () => {
  await app?.close();
});

describe('GET /api/metamodel with the installed assets', () => {
  const healthyData = memoryClient(ASSETS);

  it('returns the concept types in Archi’s order with their installed labels', async () => {
    useHealthyData(healthyData);
    await service.get();
    const response = await appUnderTest().inject({ method: 'GET', url: '/api/metamodel' });

    expect(response.statusCode).toBe(200);
    const body = response.json<{
      conceptTypes: { id: string; iri: string; label: string; kind: string; category?: string }[];
      elementCategories: { id: string }[];
      source: { iri: string | null; versionInfo: string | null };
    }>();
    expect(body.conceptTypes.map((type) => type.id)).toEqual([
      ...ELEMENT_TYPES,
      ...RELATIONSHIP_TYPES,
    ]);
    expect(body.conceptTypes[0]).toEqual({
      id: 'Resource',
      iri: `${AM}Resource`,
      label: 'Resource',
      kind: 'element',
      category: 'strategy',
    });
    expect(body.conceptTypes.find((type) => type.id === 'ServingRelationship')).toEqual({
      id: 'ServingRelationship',
      iri: `${AM}ServingRelationship`,
      label: 'Serving relation',
      kind: 'relationship',
      relationshipKey: 'v',
    });
    expect(body.elementCategories.map((category) => category.id)).toContain('connector');
    expect(body.source.iri).toMatch(/^https:\/\/github\.com\/archimatetool\/archi\/tree\//);
    expect(body.source.versionInfo).toBe('relationships.xml 3.2, viewpoints.xml 3.0');
  });

  it('returns the relationship rules of the matrix', async () => {
    useHealthyData(healthyData);
    await service.get();
    const response = await appUnderTest().inject({ method: 'GET', url: '/api/metamodel' });
    const rules = response.json<{ relationshipRules: Record<string, Record<string, string>> }>()
      .relationshipRules;

    expect(rules.BusinessActor?.BusinessRole).toBe('fiotv');
    const concepts: string[] = [...ELEMENT_TYPES, MATRIX_RELATIONSHIP_CONCEPT];
    const mismatches = concepts.flatMap((source) =>
      concepts.filter((target) => {
        const generated = relationshipsMatrix.getRelationKeys(
          representative(source),
          representative(target),
        );
        return (rules[source]?.[target] ?? '') !== generated;
      }),
    );
    expect(mismatches).toEqual([]);
  });

  it('returns the viewpoints sorted by label and the value lists', async () => {
    useHealthyData(healthyData);
    await service.get();
    const response = await appUnderTest().inject({ method: 'GET', url: '/api/metamodel' });
    const body = response.json<{
      viewpoints: { id: string; label: string; allowedConceptTypes: string[] }[];
      accessTypes: { id: string; notation: string }[];
      junctionTypes: { id: string; notation: string }[];
    }>();

    expect(body.viewpoints).toHaveLength(VIEWPOINTS.length);
    const labels = body.viewpoints.map((viewpoint) => viewpoint.label);
    expect(labels).toEqual([...labels].sort());
    const organization = body.viewpoints.find((viewpoint) => viewpoint.id === 'organization');
    expect(organization?.allowedConceptTypes).toEqual([
      'BusinessActor',
      'BusinessRole',
      'BusinessCollaboration',
      'BusinessInterface',
      'Location',
    ]);
    expect(body.accessTypes.map(({ id, notation }) => `${id}=${notation}`)).toEqual([
      'write=0',
      'read=1',
      'unspecified=2',
      'readWrite=3',
    ]);
    expect(body.junctionTypes.map(({ id, notation }) => `${id}=${notation}`)).toEqual([
      'and=',
      'or=or',
    ]);
  });

  it('serves the loaded metamodel without reading OneDB again', async () => {
    useHealthyData(healthyData);
    await service.get();
    const before = healthyData.reads();
    await appUnderTest().inject({ method: 'GET', url: '/api/metamodel' });
    await appUnderTest().inject({ method: 'GET', url: '/api/metamodel' });
    expect(healthyData.reads()).toBe(before);
  });

  it('publishes the route in the OpenAPI contract', async () => {
    const response = await appUnderTest().inject({
      method: 'GET',
      url: '/api/docs/openapi.json',
    });
    expect(Object.keys(response.json<{ paths: object }>().paths)).toContain('/api/metamodel');
  });
});

describe('GET /api/metamodel without a loaded metamodel', () => {
  it('answers 503 MetamodelLoading and never loads it itself', async () => {
    const healthyData = memoryClient(ASSETS);
    useHealthyData(healthyData);

    const response = await appUnderTest().inject({ method: 'GET', url: '/api/metamodel' });
    expect(response.statusCode).toBe(503);
    expect(response.headers['retry-after']).toBe('5');
    expect(response.json()).toMatchObject({
      statusCode: 503,
      code: 'MetamodelLoading',
      method: 'GET',
      path: '/api/metamodel',
    });
    expect(healthyData.reads()).toBe(0);
  });

  it('answers 503 MetamodelNotInstalled when the assets are missing', async () => {
    await expect(useHealthyData(memoryClient([])).get()).rejects.toThrow();
    const response = await appUnderTest().inject({ method: 'GET', url: '/api/metamodel' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ code: 'MetamodelNotInstalled' });
  });

  it('answers 503 MetamodelMismatch when the installed metamodel does not fit', async () => {
    const quads = variant(
      () => false,
      [
        [`${AM}RelationshipRule-BusinessActor-BusinessPerson`, RDF_TYPE, `${AM}RelationshipRule`],
        [
          `${AM}RelationshipRule-BusinessActor-BusinessPerson`,
          `${AM}ruleSource`,
          `${AM}BusinessActor`,
        ],
        [
          `${AM}RelationshipRule-BusinessActor-BusinessPerson`,
          `${AM}ruleTarget`,
          `${AM}BusinessPerson`,
        ],
        [`${AM}RelationshipRule-BusinessActor-BusinessPerson`, `${AM}relationshipKeys`, 'o'],
      ],
    );
    await expect(useHealthyData(memoryClient(quads)).get()).rejects.toThrow();
    const response = await appUnderTest().inject({ method: 'GET', url: '/api/metamodel' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ code: 'MetamodelMismatch' });
  });

  it('answers 503 MetamodelUnavailable after a HealthyData error, and 200 after a later load', async () => {
    const working = memoryClient(ASSETS);
    let failing = true;
    const healthyData: HealthyDataClient = {
      ...working,
      subjectGraphsOfType: (type) =>
        failing
          ? Promise.reject(new HealthyDataError('HealthyData answered HTTP 500', { status: 500 }))
          : working.subjectGraphsOfType(type),
    };
    const loader = useHealthyData(healthyData);
    await expect(loader.get()).rejects.toThrow('HTTP 500');

    const first = await appUnderTest().inject({ method: 'GET', url: '/api/metamodel' });
    expect(first.statusCode).toBe(503);
    expect(first.json()).toMatchObject({ code: 'MetamodelUnavailable' });

    failing = false;
    await loader.get();
    const second = await appUnderTest().inject({ method: 'GET', url: '/api/metamodel' });
    expect(second.statusCode).toBe(200);
  });
});

/** Expects the load to fail with MetamodelMismatch and a message that contains `text`. */
async function expectMismatch(loading: Promise<unknown>, text: string): Promise<void> {
  const error: unknown = await loading.then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(MetamodelError);
  expect(error).toMatchObject({ code: 'MetamodelMismatch' });
  expect(error instanceof Error ? error.message : '').toContain(text);
}

describe('loadInstalledMetamodel rejects a metamodel that does not fit', () => {
  const load = (quads: readonly QuadLike[]) => loadInstalledMetamodel(memoryClient(quads));
  const rule = `${AM}RelationshipRule-BusinessActor-BusinessRole`;
  const second = `${AM}RelationshipRule-BusinessActor-BusinessRole-2`;

  it('without a concept class', async () => {
    await expectMismatch(
      load(variant((quad) => quad.subject.value === `${AM}Node`)),
      'concept class https://synarch.nl/ns/archimate#Node is missing',
    );
  });

  it('without the key letter of a relationship class', async () => {
    await expectMismatch(
      load(
        variant(
          (quad) =>
            quad.subject.value === `${AM}ServingRelationship` &&
            quad.predicate.value === `${AM}relationshipKey`,
        ),
      ),
      'has no key letter',
    );
  });

  it('with two key letters for one relationship class', async () => {
    await expectMismatch(
      load(variant(() => false, [[`${AM}ServingRelationship`, `${AM}relationshipKey`, 'x']])),
      'more than one key letter',
    );
  });

  it('with two rules for the same pair', async () => {
    await expectMismatch(
      load(
        variant(
          () => false,
          [
            [second, RDF_TYPE, `${AM}RelationshipRule`],
            [second, `${AM}ruleSource`, `${AM}BusinessActor`],
            [second, `${AM}ruleTarget`, `${AM}BusinessRole`],
            [second, `${AM}relationshipKeys`, 'o'],
          ],
        ),
      ),
      'two rules for BusinessActor -> BusinessRole',
    );
  });

  it('with a rule without its keys', async () => {
    await expectMismatch(
      load(
        variant(
          (quad) => quad.subject.value === rule && quad.predicate.value === `${AM}relationshipKeys`,
        ),
      ),
      `keys of ${rule}`,
    );
  });

  it('with a value missing from a value list', async () => {
    await expectMismatch(
      load(variant((quad) => quad.subject.value === `${AM}AccessType-read`)),
      'AccessTypes has 3 values, expected 4',
    );
  });

  it('with a viewpoint that allows an unknown concept', async () => {
    await expectMismatch(
      load(
        variant(
          () => false,
          [[`${AM}Viewpoint-organization`, `${AM}allowedConcept`, `${AM}Person`]],
        ),
      ),
      'allows unknown concept',
    );
  });

  it('with a key letter on an unknown relationship class', async () => {
    await expectMismatch(
      load(variant(() => false, [[`${AM}FriendshipRelationship`, `${AM}relationshipKey`, 'y']])),
      'unknown relationship class',
    );
  });
});

/** A concept type for a matrix concept; any relationship type stands for `Relationship`. */
function representative(concept: string): ConceptType {
  if (concept === MATRIX_RELATIONSHIP_CONCEPT) {
    return 'AssociationRelationship';
  }
  const type = ELEMENT_TYPES.find((item) => item === concept);
  if (type === undefined) {
    throw new Error(`Unknown element type ${concept}`);
  }
  return type;
}
