// Duplicating elements and views (ADR-0014), as Archi's DuplicateCommandHandler does (mirrors
// DuplicateCommandHandlerTests): copies named with " (copy)" at the end of the folder of their
// originals, new IDs, an element without relationships, and a view with its components and
// connections copied and connected to each other, its components keeping their concepts.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { visitModel, type ArchimateModel, type ModelObject } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { copyObject, derivedId } from '../src/models/duplicate.ts';
import type {
  ConceptTarget,
  Operation,
  OperationErrorResponse,
  OperationResult,
} from '../src/models/operations-contract.ts';
import type {
  ConceptDetails,
  ConceptViewsResponse,
  FolderResponse,
  ViewContent,
} from '../src/models/read-contract.ts';
import { exists, operate, operationsApp, routeOf, versionOf } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
const model = {
  ...archisurance,
  profiles: [
    { eClass: 'Profile', id: 'p-customer', name: 'Customer', conceptType: 'BusinessActor' },
  ],
} as unknown as ArchimateModel;

const topFolder = (type: string) =>
  (archisurance.folders.find((folder) => folder.type === type) as { id: string } | undefined)?.id ??
  '';

/** The first view of Archisurance with connections. */
const viewWithConnections = (() => {
  const views: { id: string; connections: number }[] = [];
  visitModel(archisurance, (object: ModelObject) => {
    if (object.eClass === 'ArchimateDiagramModel') {
      let connections = 0;
      const count = (value: unknown) => {
        if (Array.isArray(value)) {
          value.forEach(count);
        } else if (typeof value === 'object' && value !== null) {
          const item = value as { eClass?: string };
          if (item.eClass === 'DiagramModelArchimateConnection') {
            connections++;
          }
          Object.values(value).forEach(count);
        }
      };
      count(object);
      views.push({ id: (object as unknown as { id: string }).id, connections });
    }
  });
  return views.find((view) => view.connections > 0)?.id ?? '';
})();

async function apply(app: AppInstance, operation: Operation): Promise<OperationResult> {
  const response = await operate(app, operation);
  expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
  return response.json<OperationResult>();
}

async function actorIn(app: AppInstance, folder: string, name: string): Promise<ConceptTarget> {
  const [created] = (
    await apply(app, { type: 'createElement', folder, elementType: 'BusinessActor', name })
  ).versions;
  return { kind: 'concept', id: created?.target.kind === 'concept' ? created.target.id : '' };
}

async function concept(app: AppInstance, id: string): Promise<ConceptDetails> {
  return (await app.inject({ url: `/api/models/m1/concepts/${id}` })).json<ConceptDetails>();
}

/** Every object of a view with an ID, in document order, with the IDs that it refers to. */
function shape(view: unknown): { id: string; eClass: string; refers: string[] }[] {
  const result: { id: string; eClass: string; refers: string[] }[] = [];
  const walk = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (typeof value !== 'object' || value === null) {
      return;
    }
    const item = value as Record<string, unknown>;
    if (typeof item.id === 'string' && typeof item.eClass === 'string') {
      result.push({
        id: item.id,
        eClass: item.eClass,
        refers: ['source', 'target', 'archimateElement', 'archimateRelationship', 'referencedModel']
          .map((name) => item[name])
          .filter((ref): ref is string => typeof ref === 'string'),
      });
    }
    Object.values(item).forEach(walk);
  };
  walk(view);
  return result;
}

describe('duplicating', { timeout: 30_000 }, () => {
  it('duplicates elements to the end of their folder, without relationships', async () => {
    const { app, healthyData } = await operationsApp([['m1', model]]);
    const folder = (
      await apply(app, { type: 'createFolder', parent: topFolder('business'), name: 'Actors' })
    ).versions[0]?.target;
    const folderId = folder?.kind === 'folder' ? folder.id : '';
    const one = await actorIn(app, folderId, 'Actor 1');
    const two = await actorIn(app, folderId, 'Actor 2');
    await apply(app, {
      type: 'setDocumentation',
      target: one,
      documentation: 'Doc 1',
      expected: await versionOf(app, one),
    });
    await apply(app, {
      type: 'addProperty',
      target: one,
      key: 'key',
      value: 'value',
      expected: await versionOf(app, one),
    });
    await apply(app, {
      type: 'setSpecialization',
      target: one,
      profile: 'p-customer',
      expected: await versionOf(app, one),
    });
    await apply(app, {
      type: 'createRelationship',
      relationshipType: 'AssociationRelationship',
      source: one.id,
      target: two.id,
    });

    const result = await apply(app, {
      type: 'duplicate',
      targets: [{ target: one }, { target: two }],
    });

    const items = (
      await app.inject({ url: routeOf({ kind: 'folder', id: folderId }) })
    ).json<FolderResponse>().items;
    expect(items).toHaveLength(4);
    const [copyOne, copyTwo] = result.versions.map(({ target }) =>
      target.kind === 'concept' ? target.id : '',
    );
    expect(copyOne).not.toBe(one.id);
    expect(await concept(app, copyOne ?? '')).toMatchObject({
      name: 'Actor 1 (copy)',
      documentation: 'Doc 1',
      properties: [{ key: 'key', value: 'value' }],
      specializations: [{ id: 'p-customer' }],
      folderId,
    });
    expect((await concept(app, copyTwo ?? '')).name).toBe('Actor 2 (copy)');
    // At the end of the folder, in the order of the selection.
    const positionOf = (id: string) =>
      healthyData
        .stored()
        .find(
          ({ triple }) =>
            triple.subject.endsWith(`/concept/${id}`) && triple.predicate.endsWith('#position'),
        )?.triple.object.value;
    expect([positionOf(copyOne ?? ''), positionOf(copyTwo ?? '')]).toEqual(['2', '3']);
    for (const id of [copyOne, copyTwo]) {
      const relations = (
        await app.inject({ url: `/api/models/m1/concepts/${id ?? ''}/relations` })
      ).json<{ items: unknown[] }>();
      expect(relations.items).toEqual([]);
    }
    expect(result.lastChange?.operation).toBe('duplicate');
  });

  it('duplicates a view with new IDs, its connections between the copies', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const original = { kind: 'view', id: viewWithConnections } as const;
    const result = await apply(app, {
      type: 'duplicate',
      targets: [{ target: original, id: 'id-copy-of-view' }],
    });
    expect(result.versions[0]?.target).toEqual({ kind: 'view', id: 'id-copy-of-view' });

    const read = async (id: string) =>
      (await app.inject({ url: `/api/models/m1/views/${id}` })).json<ViewContent>();
    const [before, after] = await Promise.all([read(original.id), read('id-copy-of-view')]);
    const name = (before.view as { name?: string }).name ?? '';
    expect(after.view).toMatchObject({ name: `${name} (copy)` });
    const originals = shape(before.view);
    const copies = shape(after.view);
    expect(copies).toHaveLength(originals.length);
    const ids = new Set(originals.map(({ id }) => id));
    // The view has connections between its components, so references within the copy are tested.
    expect(
      originals.filter(({ refers }) => refers.some((ref) => ids.has(ref))).length,
    ).toBeGreaterThan(1);
    originals.forEach((item, index) => {
      const copy = copies[index];
      expect(copy?.eClass).toBe(item.eClass);
      // A new ID for every object; references within the view follow the copies, references to
      // concepts and other views stay.
      expect(copy?.id).toBe(
        index === 0 ? 'id-copy-of-view' : derivedId('id-copy-of-view', item.id),
      );
      expect(copy?.refers).toEqual(
        item.refers.map((ref) => (ids.has(ref) ? derivedId('id-copy-of-view', ref) : ref)),
      );
    });
    expect(after.concepts.map(({ id }) => id).sort()).toEqual(
      before.concepts.map(({ id }) => id).sort(),
    );
  });

  it('counts the copy among the views of its concepts', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const view = { kind: 'view', id: viewWithConnections } as const;
    const content = (
      await app.inject({ url: `/api/models/m1/views/${view.id}` })
    ).json<ViewContent>();
    const [first] = content.concepts;
    const viewsOf = async () =>
      (
        await app.inject({ url: `/api/models/m1/concepts/${first?.id ?? ''}/views` })
      ).json<ConceptViewsResponse>().items.length;
    const before = await viewsOf();
    await apply(app, { type: 'duplicate', targets: [{ target: view }] });
    expect(await viewsOf()).toBe(before + 1);
  });

  it("undoes a duplicate with its inverse, and a redo with the client's ID copies again", async () => {
    const { app } = await operationsApp([['m1', model]]);
    const operation: Operation = {
      type: 'duplicate',
      targets: [{ target: { kind: 'view', id: viewWithConnections }, id: 'id-copy' }],
    };
    const first = await apply(app, operation);
    await apply(app, first.inverse);
    expect(await exists(app, { kind: 'view', id: 'id-copy' })).toBe(false);
    const again = await apply(app, operation);
    expect(again.versions).toEqual(first.versions);
    const taken = await operate(app, operation);
    expect(taken.statusCode).toBe(409);
    expect(taken.json<OperationErrorResponse>().code).toBe('ObjectExists');
  });

  it('answers 400 NotApplicable for a relationship, and 404 for a missing object', async () => {
    const { app } = await operationsApp([['m1', model]]);
    let relationship = '';
    visitModel(archisurance, (object) => {
      if (relationship === '' && object.eClass === 'ServingRelationship') {
        relationship = (object as unknown as { id: string }).id;
      }
    });
    const refused = await operate(app, {
      type: 'duplicate',
      targets: [{ target: { kind: 'concept', id: relationship } }],
    });
    expect(refused.statusCode).toBe(400);
    expect(refused.json<OperationErrorResponse>().code).toBe('NotApplicable');
    const missing = await operate(app, {
      type: 'duplicate',
      targets: [{ target: { kind: 'view', id: 'id-missing' } }],
    });
    expect(missing.statusCode).toBe(404);
  });

  it('keeps the model exportable, with the copy of a view', async () => {
    const { app } = await operationsApp([['m1', model]]);
    await apply(app, {
      type: 'duplicate',
      targets: [{ target: { kind: 'view', id: viewWithConnections }, id: 'id-exported-copy' }],
    });
    const exported = await app.inject({ url: '/api/models/m1/export' });
    expect(exported.statusCode).toBe(200);
    const saved = loadArchimateFile(new Uint8Array(exported.rawPayload)).model;
    let copies = 0;
    visitModel(saved, (object) => {
      if ((object as { id?: string }).id === 'id-exported-copy') {
        copies++;
      }
    });
    expect(copies).toBe(1);
  });
});

describe('copyObject', () => {
  it('connects a copied connection to a copied connection (AddsConnectionsToConnections)', () => {
    const view = {
      eClass: 'ArchimateDiagramModel',
      id: 'v',
      name: 'View',
      children: [
        {
          eClass: 'DiagramModelArchimateObject',
          id: 'o1',
          archimateElement: 'e1',
          sourceConnections: [
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'c1',
              source: 'o1',
              target: 'o2',
              archimateRelationship: 'r1',
            },
          ],
        },
        { eClass: 'DiagramModelArchimateObject', id: 'o2', archimateElement: 'e2' },
        {
          eClass: 'DiagramModelArchimateObject',
          id: 'o3',
          archimateElement: 'e3',
          sourceConnections: [
            {
              eClass: 'DiagramModelArchimateConnection',
              id: 'c2',
              source: 'o3',
              target: 'c1',
              archimateRelationship: 'r2',
            },
          ],
        },
      ],
    } as unknown as ModelObject;
    const copy = copyObject(view, 'copy') as unknown as {
      id: string;
      name: string;
      children: {
        id: string;
        archimateElement: string;
        sourceConnections?: { id: string; source: string; target: string }[];
      }[];
    };
    const id = (original: string) => derivedId('copy', original);
    expect(copy.id).toBe('copy');
    expect(copy.name).toBe('View (copy)');
    expect(copy.children.map((child) => child.archimateElement)).toEqual(['e1', 'e2', 'e3']);
    expect(copy.children[0]?.sourceConnections?.[0]).toMatchObject({
      id: id('c1'),
      source: id('o1'),
      target: id('o2'),
    });
    expect(copy.children[2]?.sourceConnections?.[0]).toMatchObject({
      source: id('o3'),
      target: id('c1'),
    });
    // The original stays as it was.
    expect((view as unknown as { name: string }).name).toBe('View');
  });

  it('names a copy of an object without a name " (copy)", as Archi does', () => {
    const copy = copyObject({ eClass: 'BusinessActor', id: 'a' } as ModelObject, 'b');
    expect(copy).toMatchObject({ id: 'b', name: ' (copy)' });
  });
});
