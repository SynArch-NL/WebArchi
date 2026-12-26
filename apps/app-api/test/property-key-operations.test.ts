// The keys of a model's user properties, as Archi's Properties Manager lists and changes them
// (iteration 15, workset 5; UserPropertiesManagerDialog with its RenamePropertyKeyCommand and
// DeletePropertyKeyCommand): the read of the keys with their usage, changePropertyKeys across the
// model, and its inverse setPropertyLists, which sets the earlier lists back.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { createObject, visitModel, type ArchimateModel, type ModelObject } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  Operation,
  OperationErrorResponse,
  OperationResult,
  Target,
} from '../src/models/operations-contract.ts';
import type { ConceptDetails, PropertyKeyUsageResponse } from '../src/models/read-contract.ts';
import { operate, operationsApp, versionOf, withChildOfView } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

function allOf(className: string): string[] {
  const found: string[] = [];
  visitModel(archisurance, (object: ModelObject) => {
    if (object.eClass === className) {
      found.push((object as unknown as { id: string }).id);
    }
  });
  return found;
}

const [ACTOR = '', OTHER = ''] = allOf('BusinessActor');
const VIEW = '16fe3cf9';
const NOTE = 'note-with-properties';
const property = (key: string, value: string) => createObject('Property', { key, value });

/** Archisurance with properties on the model, two actors, a view, and a note in it. */
function testModel(): ArchimateModel {
  const model = structuredClone(
    withChildOfView(
      archisurance,
      VIEW,
      createObject('DiagramModelNote', {
        id: NOTE,
        content: 'A note',
        properties: [property('owner', 'note'), property('status', 'draft')],
        bounds: createObject('Bounds', { x: 600, y: 12, width: 185, height: 80 }),
      }),
    ),
  ) as unknown as Record<string, unknown> & ArchimateModel;
  (model as unknown as { properties: unknown[] }).properties = [property('owner', 'model')];
  (model as unknown as { metadata: unknown }).metadata = createObject('Metadata', {
    entries: [property('owner', 'metadata')],
  });
  visitModel(model, (object) => {
    const { id } = object as { id?: string };
    if (id === ACTOR) {
      (object as unknown as { properties: unknown[] }).properties = [
        property('owner', 'a'),
        property('Owner', 'b'),
        property('status', 'final'),
        property('owner', 'c'),
      ];
    }
    if (id === OTHER) {
      (object as unknown as { properties: unknown[] }).properties = [property('', 'blank')];
    }
  });
  return model;
}

async function app(): Promise<AppInstance> {
  return (await operationsApp([['m1', testModel()]], { grantedButGone: ['none'] })).app;
}

async function usage(instance: AppInstance): Promise<[string, number][]> {
  const response = await instance.inject({ url: '/api/models/m1/property-key-usage' });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<PropertyKeyUsageResponse>().items.map(({ key, count }) => [key, count]);
}

async function propertiesOf(instance: AppInstance, id: string): Promise<[string, string][]> {
  const details = (
    await instance.inject({ url: `/api/models/m1/concepts/${id}` })
  ).json<ConceptDetails>();
  return details.properties.map(({ key, value }) => [key, value]);
}

async function ok(instance: AppInstance, operation: Operation): Promise<OperationResult> {
  const response = await operate(instance, operation);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<OperationResult>();
}

const concept = (id: string): Target => ({ kind: 'concept', id });

describe('the property keys with their usage', { timeout: 30_000 }, () => {
  it('counts every user property under its exact key, the empty key too, without the metadata', async () => {
    const instance = await app();
    expect(await usage(instance)).toEqual([
      ['', 1],
      ['Owner', 1],
      ['owner', 4],
      ['status', 2],
    ]);
    expect((await instance.inject({ url: '/api/models/none/property-key-usage' })).statusCode).toBe(
      404,
    );
  });
});

describe('changePropertyKeys', { timeout: 30_000 }, () => {
  it('renames a key in every object, and its inverse sets the earlier lists back', async () => {
    const instance = await app();
    const before = {
      actor: await versionOf(instance, concept(ACTOR)),
      model: await versionOf(instance, { kind: 'model' }),
    };
    const result = await ok(instance, {
      type: 'changePropertyKeys',
      renames: [{ key: 'owner', newKey: 'responsible' }],
      deletes: [],
    });
    expect(result.lastChange?.operation).toBe('changePropertyKeys');
    expect(result.versions.map(({ target }) => target)).toEqual(
      expect.arrayContaining([{ kind: 'model' }, concept(ACTOR), { kind: 'component', id: NOTE }]),
    );
    expect(result.versions).toHaveLength(3);
    expect(await propertiesOf(instance, ACTOR)).toEqual([
      ['responsible', 'a'],
      ['Owner', 'b'],
      ['status', 'final'],
      ['responsible', 'c'],
    ]);
    expect(await usage(instance)).toEqual([
      ['', 1],
      ['Owner', 1],
      ['responsible', 4],
      ['status', 2],
    ]);
    // The metadata entry keeps its key.
    const metadata = (await instance.inject({ url: '/api/models/m1' })).json<{
      metadata: { key: string }[];
    }>().metadata;
    expect(metadata.map(({ key }) => key)).toEqual(['owner']);

    expect(result.inverse.type).toBe('setPropertyLists');
    await ok(instance, result.inverse);
    expect(await versionOf(instance, concept(ACTOR))).toBe(before.actor);
    expect(await versionOf(instance, { kind: 'model' })).toBe(before.model);
    expect((await usage(instance)).find(([key]) => key === 'owner')).toEqual(['owner', 4]);
  });

  it('deletes keys, renames the empty key, swaps two keys, and merges a key into another', async () => {
    const instance = await app();
    await ok(instance, {
      type: 'changePropertyKeys',
      renames: [
        { key: 'owner', newKey: 'status' },
        { key: 'status', newKey: 'owner' },
        { key: '', newKey: 'named' },
        { key: 'Owner', newKey: 'owner' },
      ],
      deletes: [],
    });
    expect(await propertiesOf(instance, ACTOR)).toEqual([
      ['status', 'a'],
      ['owner', 'b'],
      ['owner', 'final'],
      ['status', 'c'],
    ]);
    expect(await propertiesOf(instance, OTHER)).toEqual([['named', 'blank']]);
    const deleted = await ok(instance, {
      type: 'changePropertyKeys',
      renames: [],
      deletes: ['owner'],
    });
    expect(await propertiesOf(instance, ACTOR)).toEqual([
      ['status', 'a'],
      ['status', 'c'],
    ]);
    await ok(instance, deleted.inverse);
    expect(await propertiesOf(instance, ACTOR)).toEqual([
      ['status', 'a'],
      ['owner', 'b'],
      ['owner', 'final'],
      ['status', 'c'],
    ]);
  });

  it('changes nothing for keys that no property has, and refuses a key changed twice', async () => {
    const instance = await app();
    const none = await ok(instance, {
      type: 'changePropertyKeys',
      renames: [{ key: 'absent', newKey: 'other' }],
      deletes: ['missing'],
    });
    expect(none.changed).toBe(false);
    const response = await operate(instance, {
      type: 'changePropertyKeys',
      renames: [{ key: 'owner', newKey: 'x' }],
      deletes: ['owner'],
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<OperationErrorResponse>().code).toBe('NotApplicable');
    const invalid = await operate(instance, {
      type: 'changePropertyKeys',
      renames: [{ key: 'owner', newKey: 'a\u0001' }],
      deletes: [],
    });
    expect(invalid.json<OperationErrorResponse>().code).toBe('InvalidText');
  });
});

describe('setPropertyLists', { timeout: 30_000 }, () => {
  it('refuses a list of an object that changed since, and changes nothing then', async () => {
    const instance = await app();
    const result = await ok(instance, {
      type: 'changePropertyKeys',
      renames: [{ key: 'status', newKey: 'state' }],
      deletes: [],
    });
    // Someone renames the actor meanwhile: the undo conflicts and changes nothing.
    await ok(instance, {
      type: 'rename',
      target: concept(ACTOR),
      name: 'Renamed',
      expected: await versionOf(instance, concept(ACTOR)),
    });
    const conflict = await operate(instance, result.inverse);
    expect(conflict.statusCode).toBe(409);
    const body = conflict.json<OperationErrorResponse>();
    expect(body.code).toBe('ConflictingChange');
    expect(body.conflicts?.map(({ target }) => target)).toEqual([concept(ACTOR)]);
    expect((await propertiesOf(instance, ACTOR)).map(([key]) => key)).toContain('state');
  });

  it('refuses a component that takes its properties from its concept', async () => {
    const instance = await app();
    let objectId = '';
    visitModel(testModel(), (object) => {
      if (objectId === '' && object.eClass === 'DiagramModelArchimateObject') {
        objectId = (object as unknown as { id: string }).id;
      }
    });
    const target: Target = { kind: 'component', id: objectId };
    const response = await operate(instance, {
      type: 'setPropertyLists',
      lists: [{ target, properties: [], expected: await versionOf(instance, target) }],
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<OperationErrorResponse>().code).toBe('NotApplicable');
  });

  it('refuses a target whose kind is not that of the object with its ID', async () => {
    const instance = await app();
    for (const kind of ['folder', 'view', 'component'] as const) {
      const response = await operate(instance, {
        type: 'setPropertyLists',
        lists: [{ target: { kind, id: ACTOR }, properties: [], expected: 'any' }],
      });
      expect(response.statusCode, kind).toBe(404);
      expect(response.json<OperationErrorResponse>().code, kind).toBe('ObjectNotFound');
    }
  });
});
