import { describe, expect, it } from 'vitest';

import { compareSnapshots, contractOf } from './healthydata-openapi.mjs';

describe('contractOf', () => {
  it('drops prose, the title, and the version but keeps properties with such a name, and orders keys', () => {
    const document = {
      paths: {
        '/triples': {
          get: {
            summary: 'Query generic OneDB triples',
            description: 'Filtert triples generiek.',
            operationId: 'TriplesController_findTriples',
            parameters: [{ name: 'limit', in: 'query', description: 'Maximaal 100.', example: 10 }],
          },
        },
      },
      components: {
        schemas: {
          Item: {
            type: 'object',
            description: 'Een item.',
            properties: {
              summary: { type: 'string', description: 'Samenvatting.' },
              title: { type: 'string' },
              version: { type: 'string' },
              description: { type: 'string' },
            },
            required: ['summary'],
          },
        },
      },
      info: {
        title: 'Trilibre API',
        description: 'Generieke kern-API.',
        version: '0.1.0',
        contact: {},
      },
    };

    const contract = contractOf(document);

    expect(contract).toEqual({
      components: {
        schemas: {
          Item: {
            properties: {
              description: { type: 'string' },
              summary: { type: 'string' },
              title: { type: 'string' },
              version: { type: 'string' },
            },
            required: ['summary'],
            type: 'object',
          },
        },
      },
      info: { contact: {} },
      paths: {
        '/triples': {
          get: {
            operationId: 'TriplesController_findTriples',
            parameters: [{ in: 'query', name: 'limit' }],
          },
        },
      },
    });
    expect(Object.keys(/** @type {object} */ (contract))).toEqual(['components', 'info', 'paths']);
  });

  it("drops the document's and the operations' tags but keeps a schema property named tags", () => {
    const document = {
      tags: [{ name: 'Health' }],
      paths: {
        '/health': {
          parameters: [{ name: 'tags', in: 'query' }],
          get: { operationId: 'HealthController_health', tags: ['Health'] },
          post: { operationId: 'HealthController_check', tags: [] },
        },
      },
      components: {
        schemas: {
          Item: {
            type: 'object',
            properties: { tags: { type: 'array', items: { type: 'string' } } },
            required: ['tags'],
          },
        },
      },
    };

    expect(contractOf(document)).toEqual({
      components: {
        schemas: {
          Item: {
            properties: { tags: { items: { type: 'string' }, type: 'array' } },
            required: ['tags'],
            type: 'object',
          },
        },
      },
      paths: {
        '/health': {
          get: { operationId: 'HealthController_health' },
          parameters: [{ in: 'query', name: 'tags' }],
          post: { operationId: 'HealthController_check' },
        },
      },
    });
  });

  it('is the same for two versions of Trilibre that differ in nothing else', () => {
    const document = (/** @type {string} */ version) => ({
      info: { title: 'Trilibre API', version, contact: {} },
      paths: { '/health': { get: { operationId: 'HealthController_health' } } },
    });
    expect(contractOf(document('1.0.0'))).toEqual(contractOf(document('0.1.0')));
  });

  it('leaves a document without paths, and a path item that is no object, as they are', () => {
    expect(contractOf({ tags: [], info: { contact: {} } })).toEqual({ info: { contact: {} } });
    expect(contractOf({ paths: { '/a': null, '/b': 'x' } })).toEqual({
      paths: { '/a': null, '/b': 'x' },
    });
    expect(contractOf(null)).toBeNull();
  });
});

describe('compareSnapshots', () => {
  const snapshot = (/** @type {object} */ paths, /** @type {object} */ schemas) =>
    JSON.stringify({ components: { schemas }, paths });

  it('names the paths and schemas that were added, removed, or changed', () => {
    const before = snapshot({ '/a': { get: {} }, '/b': { get: {} } }, { A: { type: 'object' } });
    const after = snapshot(
      { '/a': { get: { deprecated: true } }, '/c': { get: {} } },
      { A: { type: 'object' }, B: { type: 'string' } },
    );

    expect(compareSnapshots(before, after)).toEqual({
      equal: false,
      added: ['path /c', 'schema B'],
      removed: ['path /b'],
      changed: ['path /a'],
    });
    expect(compareSnapshots(before, before)).toEqual({
      equal: true,
      added: [],
      removed: [],
      changed: [],
    });
  });
});
