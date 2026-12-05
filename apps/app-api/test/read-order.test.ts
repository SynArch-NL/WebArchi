// The order of what the reads answer (#324). HealthyData's contract promises no order of the
// subjects and triples that it reads, so every list with a place is put in the order of its
// positions after the read. HealthyData in memory answers newest first, the reverse of the order in
// which a model is written; a read that leaves its sort out answers these lists backwards here.
// Every expected list below is in the model's order and in neither the order of names nor of IDs.

import { createModel, createObject, type ArchimateModel, type Folder } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { operate, operationsApp, versionOf } from './operations-app.ts';

const property = (key: string, value: string) => createObject('Property', { key, value });

/**
 * A model whose lists are in an order that no sort gives by itself:
 *
 *   Business
 *     labelled (user folder)   properties m, a, z; two label expressions, "First" with the
 *                              actor's first property of key `kind` before "Second"
 *       actor                  properties kind=b, kind=a, note=c
 *   Views
 *     view                     properties m, a, z; children object-m, object-a, object-z, each
 *                              showing the actor, and connections line-m, line-a, line-z from
 *                              object-m to object-a, which lists them as a, z, m
 *   Specializations            profile-m "Mike", profile-a "Alpha", profile-z "Zulu"
 */
function orderedModel(): ArchimateModel {
  let next = 0;
  const model = createModel('Order', { newId: () => `made-${String(next++)}` });
  const actor = createObject('BusinessActor', {
    id: 'actor',
    name: 'Actor',
    properties: [property('kind', 'b'), property('kind', 'a'), property('note', 'c')],
  });
  const labelled = createObject('Folder', {
    id: 'labelled',
    name: 'Labelled',
    type: 'user',
    elements: [actor],
    properties: [property('m', '1'), property('a', '2'), property('z', '3')],
    features: [
      createObject('Feature', { name: 'labelExpression', value: 'First ${property:kind}' }),
      createObject('Feature', { name: 'labelExpression', value: 'Second ${name}' }),
    ],
  });
  const bounds = (x: number) => createObject('Bounds', { x, y: 10, width: 120, height: 55 });
  const shown = (id: string, x: number) =>
    createObject('DiagramModelArchimateObject', {
      id,
      archimateElement: 'actor',
      bounds: bounds(x),
      ...(id === 'object-a' ? { targetConnections: ['line-a', 'line-z', 'line-m'] } : {}),
      ...(id === 'object-m'
        ? {
            sourceConnections: ['line-m', 'line-a', 'line-z'].map((line) =>
              createObject('DiagramModelConnection', {
                id: line,
                source: 'object-m',
                target: 'object-a',
              }),
            ),
          }
        : {}),
    });
  const view = createObject('ArchimateDiagramModel', {
    id: 'view',
    name: 'View',
    properties: [property('m', '1'), property('a', '2'), property('z', '3')],
    children: [shown('object-m', 10), shown('object-a', 200), shown('object-z', 400)],
  });
  const contents: Readonly<Record<string, Pick<Folder, 'elements' | 'folders'>>> = {
    business: { folders: [labelled], elements: [] },
    diagrams: { folders: [], elements: [view] },
  };
  return {
    ...model,
    id: 'order',
    properties: [property('m', '1'), property('a', '2'), property('z', '3')],
    profiles: (
      [
        ['profile-m', 'Mike'],
        ['profile-a', 'Alpha'],
        ['profile-z', 'Zulu'],
      ] as const
    ).map(([id, name]) => createObject('Profile', { id, name, conceptType: 'BusinessActor' })),
    folders: model.folders.map((folder) => ({
      ...folder,
      id: `folder-${folder.type}`,
      ...(contents[folder.type] ?? {}),
    })),
  };
}

async function read<T>(app: AppInstance, url: string): Promise<T> {
  const response = await app.inject({ url });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<T>();
}

interface Properties {
  properties: { key: string; value: string }[];
}
const keys = (body: Properties) => body.properties.map(({ key, value }) => `${key}=${value}`);

describe(
  'the reads answer what has a place in the order of its positions',
  { timeout: 30_000 },
  () => {
    it('the properties of a concept, a folder, a view, and the model', async () => {
      const { app } = await operationsApp([['m1', orderedModel()]]);
      expect(keys(await read<Properties>(app, '/api/models/m1/concepts/actor'))).toEqual([
        'kind=b',
        'kind=a',
        'note=c',
      ]);
      for (const url of ['/api/models/m1/tree/labelled', '/api/models/m1']) {
        expect(keys(await read<Properties>(app, url)), url).toEqual(['m=1', 'a=2', 'z=3']);
      }
      const { view } = await read<{ view: Properties }>(app, '/api/models/m1/views/view');
      expect(keys(view)).toEqual(['m=1', 'a=2', 'z=3']);
    });

    it('the specializations of the model', async () => {
      const { app } = await operationsApp([['m1', orderedModel()]]);
      const { items } = await read<{ items: { id: string }[] }>(app, '/api/models/m1/profiles');
      expect(items.map(({ id }) => id)).toEqual(['profile-m', 'profile-a', 'profile-z']);
    });

    it('the label expression of a folder, the first of its features by that name', async () => {
      const { app } = await operationsApp([['m1', orderedModel()]]);
      const { items } = await read<{ items: { id: string; text: string }[] }>(
        app,
        '/api/models/m1/tree/labelled',
      );
      // The first property with the key, as Archi's renderer takes it: b, not a.
      expect(items.find(({ id }) => id === 'actor')?.text).toBe('First b');
    });

    it('the first property with a key, which a search on the values of that key decides on', async () => {
      const { app } = await operationsApp([['m1', orderedModel()]]);
      const found = async (text: string) =>
        (
          await read<{ matches: { id: string }[] }>(
            app,
            `/api/models/m1/search?text=${text}&in=properties&propertyKeys=kind`,
          )
        ).matches.map(({ id }) => id);
      // Archi decides on the first property with a chosen key: b, not a.
      expect(await found('b')).toEqual(['actor']);
      expect(await found('a')).toEqual([]);
    });

    it('the properties that a change of keys writes again, and an edit by index', async () => {
      const { app } = await operationsApp([['m1', orderedModel()]]);
      const renamed = await operate(app, {
        type: 'changePropertyKeys',
        renames: [{ key: 'note', newKey: 'remark' }],
        deletes: [],
      });
      expect(renamed.statusCode, renamed.body).toBe(200);
      expect(keys(await read<Properties>(app, '/api/models/m1/concepts/actor'))).toEqual([
        'kind=b',
        'kind=a',
        'remark=c',
      ]);
      const target = { kind: 'concept', id: 'actor' } as const;
      const response = await operate(app, {
        type: 'setProperty',
        target,
        index: 0,
        key: 'kind',
        value: 'changed',
        expected: await versionOf(app, target),
      });
      expect(response.statusCode, response.body).toBe(200);
      expect(keys(await read<Properties>(app, '/api/models/m1/concepts/actor'))).toEqual([
        'kind=changed',
        'kind=a',
        'remark=c',
      ]);
    });

    it('the children and connections of a view, the connections that end at an object, and its export', async () => {
      const { app } = await operationsApp([['m1', orderedModel()]]);
      const { view } = await read<{
        view: {
          children: {
            id: string;
            sourceConnections?: { id: string }[];
            targetConnections?: string[];
          }[];
        };
      }>(app, '/api/models/m1/views/view');
      expect(view.children.map(({ id }) => id)).toEqual(['object-m', 'object-a', 'object-z']);
      expect(view.children[0]?.sourceConnections?.map(({ id }) => id)).toEqual([
        'line-m',
        'line-a',
        'line-z',
      ]);
      expect(view.children[1]?.targetConnections).toEqual(['line-a', 'line-z', 'line-m']);
      const exported = await app.inject({ url: '/api/models/m1/export?format=archimate' });
      expect(exported.statusCode).toBe(200);
      const ids = [...exported.body.matchAll(/id="((?:object|line|profile)-[maz])"/g)].map(
        (match) => match[1],
      );
      expect(ids).toEqual([
        'object-m',
        'line-m',
        'line-a',
        'line-z',
        'object-a',
        'object-z',
        'profile-m',
        'profile-a',
        'profile-z',
      ]);
    });
  },
);
