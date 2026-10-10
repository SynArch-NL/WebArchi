import { describe, expect, it } from 'vitest';

import { compareSnapshots, contractOf } from './healthydata-openapi.mjs';

describe('contractOf', () => {
  it('drops prose but keeps properties that carry a prose name, and orders keys', () => {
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
              description: { type: 'string' },
            },
            required: ['summary'],
          },
        },
      },
      info: { title: 'HealthyData OneDB Core API', description: 'Generieke kern-API.' },
    };

    const contract = contractOf(document);

    expect(contract).toEqual({
      components: {
        schemas: {
          Item: {
            properties: { description: { type: 'string' }, summary: { type: 'string' } },
            required: ['summary'],
            type: 'object',
          },
        },
      },
      info: { title: 'HealthyData OneDB Core API' },
      paths: {
        '/triples': {
          get: {
            operationId: 'TriplesController_findTriples',
            parameters: [{ in: 'query', name: 'limit' }],
          },
        },
      },
    });
    expect(Object.keys(contract)).toEqual(['components', 'info', 'paths']);
  });
});

describe('compareSnapshots', () => {
  const snapshot = (paths, schemas) => JSON.stringify({ components: { schemas }, paths });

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
