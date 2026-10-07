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
import { loadInstalledMetamodel } from '../src/metamodel/installed-metamodel.ts';
import { createMetamodelService } from '../src/metamodel/service.ts';
import { fakeHealthyData, type QuadLike } from './fake-healthydata.ts';

const AM = 'https://synarch.nl/ns/archimate#';
const ASSETS: readonly QuadLike[] = profileTriples('empty');

async function appWith(healthyData: HealthyDataClient): Promise<AppInstance> {
  const app = await buildApp({
    config: { logLevel: 'silent', revision: 'test-revision' },
    healthyData,
    metamodel: createMetamodelService(() => loadInstalledMetamodel(healthyData)),
  });
  await app.ready();
  return app;
}

describe('GET /api/metamodel with the installed assets', () => {
  const healthyData = fakeHealthyData(ASSETS);
  let app: AppInstance | undefined;
  const appUnderTest = () => {
    if (app === undefined) {
      throw new Error('The app was not built; see the beforeAll failure.');
    }
    return app;
  };

  beforeAll(async () => {
    app = await appWith(healthyData);
  }, 30_000);

  afterAll(async () => {
    await app?.close();
  });

  it('returns the concept types in Archi’s order with their installed labels', async () => {
    const response = await appUnderTest().inject({ method: 'GET', url: '/api/metamodel' });

    expect(response.statusCode).toBe(200);
    expect(response.headers['server-timing']).toMatch(/^metamodel;dur=/);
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

  it('reads OneDB once and serves later requests from the cache', async () => {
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

describe('GET /api/metamodel without a usable metamodel', () => {
  it('answers 503 MetamodelNotInstalled when the assets are missing', async () => {
    const app = await appWith(fakeHealthyData([]));
    try {
      const response = await app.inject({ method: 'GET', url: '/api/metamodel' });
      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({
        statusCode: 503,
        code: 'MetamodelNotInstalled',
        method: 'GET',
        path: '/api/metamodel',
      });
    } finally {
      await app.close();
    }
  }, 30_000);

  it('answers 503 MetamodelMismatch when a rule names an unknown concept', async () => {
    const unknown = (value: string) =>
      value === `${AM}BusinessRole` ? `${AM}BusinessPerson` : value;
    const quads = ASSETS.map((quad) =>
      quad.predicate.value === `${AM}ruleTarget`
        ? {
            subject: quad.subject,
            predicate: quad.predicate,
            object: { value: unknown(quad.object.value) },
          }
        : quad,
    );
    const app = await appWith(fakeHealthyData(quads));
    try {
      const response = await app.inject({ method: 'GET', url: '/api/metamodel' });
      expect(response.statusCode).toBe(503);
      expect(response.json()).toMatchObject({ code: 'MetamodelMismatch' });
      expect(response.json<{ message: string }>().message).toContain('BusinessPerson');
    } finally {
      await app.close();
    }
  }, 30_000);

  it('answers 503 when HealthyData fails, and tries again on the next request', async () => {
    const working = fakeHealthyData(ASSETS);
    let failing = true;
    const healthyData: HealthyDataClient = {
      ...working,
      triplesWithPredicate: (predicate) =>
        failing
          ? Promise.reject(new HealthyDataError('HealthyData triples answered HTTP 500', 500))
          : working.triplesWithPredicate(predicate),
    };
    const app = await appWith(healthyData);
    try {
      const first = await app.inject({ method: 'GET', url: '/api/metamodel' });
      expect(first.statusCode).toBe(503);
      expect(first.json()).toMatchObject({ code: 'MetamodelUnavailable' });

      failing = false;
      const second = await app.inject({ method: 'GET', url: '/api/metamodel' });
      expect(second.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  }, 30_000);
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
