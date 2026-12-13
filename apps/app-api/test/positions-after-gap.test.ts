// The place of a new object in a list that has a gap (issue #325). A list keeps the gaps that
// deletes and moves leave, so a new place is the highest place plus one. Computed as the number of
// places taken, it is a place that another object has as soon as the list has a gap: the model
// then no longer reads (a duplicate position). With every list at the places 0, 1, 2 and the
// middle one deleted, the next place is 3; the number of places taken is 2, which is taken.

import { createObject, visitModel, type ArchimateModel } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  CopySnapshot,
  Operation,
  OperationResult,
  RestoreOperation,
  ObjectTarget,
} from '../src/models/operations-contract.ts';
import { operate, operationsApp, versionOf } from './operations-app.ts';
import { placeOf, rulesModel, targetPlaceOf, topFolderId } from './rules-model.ts';

const concept = (id: string): ObjectTarget => ({ kind: 'concept', id });
const folder = (id: string): ObjectTarget => ({ kind: 'folder', id });
const view = (id: string): ObjectTarget => ({ kind: 'view', id });
const component = (id: string) => ({ kind: 'component' as const, id });
const BUSINESS = topFolderId('business');
const DIAGRAMS = topFolderId('diagrams');

const setUp = () => operationsApp([['m1', rulesModel()]]);

async function apply(app: AppInstance, operation: Operation): Promise<OperationResult> {
  const response = await operate(app, operation);
  expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
  return response.json<OperationResult>();
}

/** Deletes an object, and so leaves a gap at its place. */
const remove = async (app: AppInstance, target: ObjectTarget) =>
  apply(app, { type: 'delete', targets: [{ target, expected: await versionOf(app, target) }] });

/** The whole model still reads: no two objects of a list have the same place. */
async function expectReadable(app: AppInstance) {
  const response = await app.inject({ url: '/api/models/m1/export' });
  expect(response.statusCode, response.body.slice(0, 300)).toBe(200);
}

describe('the place of a new object in a list with a gap', { timeout: 30_000 }, () => {
  it('starts from lists at the places 0, 1, and 2', async () => {
    const { app, healthyData } = await setUp();
    for (const ids of [
      ['actor-0', 'actor-1', 'actor-2'],
      ['role-0', 'role-1', 'role-2'],
      ['view-0', 'view-1', 'view-2'],
      ['profile-0', 'profile-1', 'profile-2'],
      ['in-group-0', 'in-group-1', 'in-group-2'],
      ['line-0', 'line-1', 'line-2'],
    ]) {
      expect(ids.map((id) => placeOf(healthyData, id))).toEqual([0, 1, 2]);
    }
    // The elements of the business folder go on after the actors; its folders have their own list.
    expect(['process', 'object'].map((id) => placeOf(healthyData, id))).toEqual([3, 4]);
    expect(
      ['sub', 'folder-0', 'folder-1', 'folder-2'].map((id) => placeOf(healthyData, id)),
    ).toEqual([0, 1, 2, 3]);
    expect(
      ['line-0', 'line-1', 'line-2', 'other-line'].map((id) => targetPlaceOf(healthyData, id)),
    ).toEqual([0, 1, 2, 3]);
    await expectReadable(app);
  });

  it('creates an element after the highest place of its folder', async () => {
    const { app, healthyData } = await setUp();
    await remove(app, concept('role-1'));
    await apply(app, {
      type: 'createElement',
      folder: 'sub',
      elementType: 'BusinessRole',
      id: 'new',
    });
    expect(['role-0', 'role-2', 'new'].map((id) => placeOf(healthyData, id))).toEqual([0, 2, 3]);
    await expectReadable(app);
  });

  it('creates a folder and a view after the highest place of their lists', async () => {
    const { app, healthyData } = await setUp();
    await remove(app, folder('folder-0'));
    await apply(app, { type: 'createFolder', parent: BUSINESS, id: 'new-folder' });
    expect(
      ['sub', 'folder-1', 'folder-2', 'new-folder'].map((id) => placeOf(healthyData, id)),
    ).toEqual([0, 2, 3, 4]);
    await remove(app, view('view-1'));
    await apply(app, {
      type: 'createView',
      folder: DIAGRAMS,
      viewType: 'ArchimateDiagramModel',
      id: 'new-view',
    });
    expect(['view-0', 'view-2', 'new-view'].map((id) => placeOf(healthyData, id))).toEqual([
      0, 2, 3,
    ]);
    await expectReadable(app);
  });

  it('creates a specialization after the highest place of the model', async () => {
    const { app, healthyData } = await setUp();
    const versions = await app.inject({ url: '/api/models/m1/versions?ids=profile-1' });
    const expected = versions.json<{ items: { version: string }[] }>().items[0]?.version ?? '';
    await apply(app, {
      type: 'deleteProfile',
      target: { kind: 'profile', id: 'profile-1' },
      expected,
    });
    await apply(app, {
      type: 'createProfile',
      id: 'new-profile',
      name: 'New',
      conceptType: 'BusinessActor',
    });
    expect(['profile-0', 'profile-2', 'new-profile'].map((id) => placeOf(healthyData, id))).toEqual(
      [0, 2, 3],
    );
    await expectReadable(app);
  });

  it('duplicates an element to the place after the highest one of its folder', async () => {
    const { app, healthyData } = await setUp();
    await remove(app, concept('role-1'));
    await apply(app, {
      type: 'duplicate',
      targets: [{ target: { kind: 'concept', id: 'role-0' }, id: 'copy' }],
    });
    expect(['role-0', 'role-2', 'copy'].map((id) => placeOf(healthyData, id))).toEqual([0, 2, 3]);
    await expectReadable(app);
  });

  it('moves an element to the place after the highest one of its new folder', async () => {
    const { app, healthyData } = await setUp();
    await remove(app, concept('role-1'));
    await apply(app, {
      type: 'move',
      moves: [
        {
          target: concept('actor-0'),
          expected: await versionOf(app, concept('actor-0')),
          folder: 'sub',
        },
      ],
    });
    expect(['role-0', 'role-2', 'actor-0'].map((id) => placeOf(healthyData, id))).toEqual([
      0, 2, 3,
    ]);
    await expectReadable(app);
  });

  it('restores an object whose place is taken after the highest place of its container', async () => {
    const { app, healthyData } = await setUp();
    const deleted = await remove(app, concept('role-1'));
    const restore = deleted.inverse as RestoreOperation;
    expect(restore).toMatchObject({
      type: 'restore',
      objects: [{ container: { kind: 'folder', id: 'sub' }, position: 1 }],
    });
    // As when another object took the place meanwhile: the place of role-2.
    await apply(app, {
      ...restore,
      objects: restore.objects.map((object) => ({ ...object, position: 2 })),
    });
    expect(['role-0', 'role-1', 'role-2'].map((id) => placeOf(healthyData, id))).toEqual([0, 3, 2]);
    await expectReadable(app);
  });

  it('restores a connection without a place at its target after the highest place there', async () => {
    const { app, healthyData } = await setUp();
    await remove(app, component('line-1'));
    const deleted = await remove(app, component('other-line'));
    const restore = deleted.inverse as RestoreOperation;
    expect(restore).toMatchObject({ type: 'restore', targetPositions: { 'other-line': 3 } });
    // The places 0 and 2 are taken at the hub: without a place of its own, the next one is 3.
    await apply(app, { ...restore, targetPositions: {} });
    expect(['line-0', 'line-2', 'other-line'].map((id) => targetPlaceOf(healthyData, id))).toEqual([
      0, 2, 3,
    ]);
    await expectReadable(app);
  });

  it('moves a diagram object into a container after the highest place among its children', async () => {
    const { app, healthyData } = await setUp();
    await remove(app, component('in-group-1'));
    await apply(app, {
      type: 'reparentComponents',
      moves: [
        {
          target: component('note'),
          expected: await versionOf(app, component('note')),
          container: component('group'),
          bounds: { x: 10, y: 60, width: 120, height: 55 },
        },
      ],
    });
    expect(['in-group-0', 'in-group-2', 'note'].map((id) => placeOf(healthyData, id))).toEqual([
      0, 2, 3,
    ]);
    await expectReadable(app);
  });

  it('gives a connection that takes another source the place after the highest one there, and keeps its place at its target', async () => {
    const { app, healthyData } = await setUp();
    await remove(app, component('line-1'));
    // To the source of line-0 and line-2 (the places 0 and 2), still ending at the hub.
    await apply(app, {
      type: 'setConnectionEnds',
      relationships: [],
      connections: [
        {
          target: component('other-line'),
          expected: await versionOf(app, component('other-line')),
          ends: { source: 'source', target: 'hub' },
          bendpoints: [],
        },
      ],
    });
    expect(['line-0', 'line-2', 'other-line'].map((id) => placeOf(healthyData, id))).toEqual([
      0, 2, 3,
    ]);
    expect(['line-0', 'line-2', 'other-line'].map((id) => targetPlaceOf(healthyData, id))).toEqual([
      0, 2, 3,
    ]);
    await expectReadable(app);
  });

  it('gives a connection that takes a new target the place after the highest one there', async () => {
    const { app, healthyData } = await setUp();
    const retarget = async (target: string) =>
      apply(app, {
        type: 'setConnectionEnds',
        relationships: [],
        connections: [
          {
            target: component('line-0'),
            expected: await versionOf(app, component('line-0')),
            ends: { source: 'source', target },
            bendpoints: [],
          },
        ],
      });
    // Away from the hub, which leaves the places 1, 2, 3 there: a gap at the start.
    await retarget('note');
    expect(targetPlaceOf(healthyData, 'line-0')).toBe(0);
    // Back to the hub as a new target: three places are taken, and 3 is one of them.
    await retarget('hub');
    expect(
      ['line-1', 'line-2', 'other-line', 'line-0'].map((id) => targetPlaceOf(healthyData, id)),
    ).toEqual([1, 2, 3, 4]);
    // It kept its source, and so its place there.
    expect(['line-0', 'line-1', 'line-2'].map((id) => placeOf(healthyData, id))).toEqual([0, 1, 2]);
    await expectReadable(app);
  });

  it('moves an element to a given place that is free, and after the highest place when it is taken', async () => {
    const { app, healthyData } = await setUp();
    await remove(app, concept('role-1'));
    const moveTo = async (id: string, position: number) =>
      apply(app, {
        type: 'move',
        moves: [
          {
            target: concept(id),
            expected: await versionOf(app, concept(id)),
            folder: 'sub',
            position,
          },
        ],
      });
    // The place that the delete left free is taken as given, as the undo of a move asks.
    await moveTo('actor-0', 1);
    expect(placeOf(healthyData, 'actor-0')).toBe(1);
    // The place of role-2, as when another object took the place meanwhile.
    await moveTo('actor-1', 2);
    expect(
      ['role-0', 'actor-0', 'role-2', 'actor-1'].map((id) => placeOf(healthyData, id)),
    ).toEqual([0, 1, 2, 3]);
    await expectReadable(app);
  });

  it('moves a diagram object into a container to a given place that is free, and after the highest place when it is taken', async () => {
    const { app, healthyData } = await setUp();
    await remove(app, component('in-group-1'));
    const into = async (id: string, position: number) =>
      apply(app, {
        type: 'reparentComponents',
        moves: [
          {
            target: component(id),
            expected: await versionOf(app, component(id)),
            container: component('group'),
            bounds: { x: 10, y: 60, width: 120, height: 55 },
            position,
          },
        ],
      });
    await into('note', 1);
    expect(placeOf(healthyData, 'note')).toBe(1);
    // The place of in-group-2.
    await into('hub', 2);
    expect(
      ['in-group-0', 'note', 'in-group-2', 'hub'].map((id) => placeOf(healthyData, id)),
    ).toEqual([0, 1, 2, 3]);
    await expectReadable(app);
  });

  it('gives a specialization that a paste brings the place after the highest one of the model', async () => {
    // A second model whose actor-0 has a specialization that the first model lacks.
    const source = rulesModel();
    const other: ArchimateModel = {
      ...source,
      profiles: [
        createObject('Profile', { id: 'brought', name: 'Brought', conceptType: 'BusinessActor' }),
      ],
    };
    visitModel(other, (object) => {
      if ((object as { id?: string }).id === 'actor-0') {
        (object as unknown as { profiles: string[] }).profiles = ['brought'];
      }
    });
    const { app, healthyData } = await operationsApp([
      ['m1', rulesModel()],
      ['m2', other],
    ]);
    const versions = await app.inject({ url: '/api/models/m1/versions?ids=profile-1' });
    await apply(app, {
      type: 'deleteProfile',
      target: { kind: 'profile', id: 'profile-1' },
      expected: versions.json<{ items: { version: string }[] }>().items[0]?.version ?? '',
    });
    const copied = await app.inject({
      method: 'POST',
      url: '/api/models/m2/views/view-0/snapshot',
      payload: { components: ['in-group-0'] },
    });
    expect(copied.statusCode, copied.body).toBe(200);
    const snapshot = copied.json<CopySnapshot>();
    expect(snapshot.profiles.map((profile) => profile.id)).toEqual(['brought']);
    await apply(app, { type: 'paste', view: 'view-2', snapshot, offset: { x: 10, y: 10 } });
    const profiles = (await app.inject({ url: '/api/models/m1' })).json<{
      profiles: { id: string; name: string }[];
    }>().profiles;
    const brought = profiles.find((profile) => profile.name === 'Brought')?.id ?? '';
    expect(profiles.map((profile) => profile.id).sort()).toEqual(
      ['profile-0', 'profile-2', brought].sort(),
    );
    // The places 0 and 2 are taken: the next one is 3, where the number of places taken is 2.
    expect(['profile-0', 'profile-2', brought].map((id) => placeOf(healthyData, id))).toEqual([
      0, 2, 3,
    ]);
    await expectReadable(app);
  });
});

// A reparent within its own container frees the object's place first, as before issue #426: an
// object that held the highest place and goes to the end of its container comes after the places
// that remain, not after the end that the list reached before its release.
describe(
  'the places of a reparent that keeps objects in their container',
  { timeout: 120_000 },
  () => {
    const CHILDREN = ['in-group-0', 'in-group-1', 'in-group-2'];
    const BOUNDS = { x: 10, y: 60, width: 120, height: 55 };

    interface Move {
      id: string;
      position?: number;
    }

    /** The places as they were found before issue #426, by a walk over the group's places per move. */
    const oracle = (moves: Move[]): Map<string, number> => {
      const places = new Map(CHILDREN.map((id, index) => [id, index]));
      const used = new Set(places.values());
      for (const move of moves) {
        const own = places.get(move.id);
        if (own !== undefined) {
          used.delete(own);
        }
        const place =
          move.position !== undefined && !used.has(move.position)
            ? move.position
            : Math.max(-1, ...used) + 1;
        used.add(place);
        places.set(move.id, place);
      }
      return places;
    };

    const reparent = async (app: AppInstance, moves: Move[]) =>
      apply(app, {
        type: 'reparentComponents',
        moves: await Promise.all(
          moves.map(async (move) => ({
            target: component(move.id),
            expected: await versionOf(app, component(move.id)),
            container: component('group'),
            bounds: BOUNDS,
            ...(move.position === undefined ? {} : { position: move.position }),
          })),
        ),
      });

    const expectPlaces = async (moves: Move[]) => {
      const { app, healthyData } = await setUp();
      await reparent(app, moves);
      const expected = oracle(moves);
      const ids = [...expected.keys()];
      expect(ids.map((id) => [id, placeOf(healthyData, id)])).toEqual(
        ids.map((id) => [id, expected.get(id)]),
      );
      await expectReadable(app);
    };

    it('puts an object that held the highest place after the places that remain', async () => {
      const moves = [
        { id: 'in-group-0', position: 0 },
        { id: 'in-group-2' },
        { id: 'note', position: 2 },
      ];
      expect([...oracle(moves)]).toEqual([
        ['in-group-0', 0],
        ['in-group-1', 1],
        ['in-group-2', 2],
        ['note', 3],
      ]);
      await expectPlaces(moves);
    });

    it('gives the places of a walk per move for several releases, the release of the end, and given places', async () => {
      for (const moves of [
        // The end that the first move reached is the place that the second frees.
        [{ id: 'in-group-1', position: 1 }, { id: 'in-group-2' }],
        // Two releases, each of the highest place at the time.
        [{ id: 'in-group-0', position: 0 }, { id: 'in-group-2' }, { id: 'in-group-1' }],
        // A given place that is taken after the release of the highest place, and an object from
        // outside the container after it.
        [{ id: 'in-group-0', position: 0 }, { id: 'in-group-2', position: 1 }, { id: 'hub' }],
        // A given place beyond the end, then releases below it.
        [{ id: 'note', position: 5 }, { id: 'in-group-2', position: 4 }, { id: 'in-group-1' }],
      ]) {
        await expectPlaces(moves);
      }
    });
  },
);
