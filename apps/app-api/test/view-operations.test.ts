// The view operations (iteration 11, workset 3): adding diagram objects and connections to a view,
// moving and resizing them, moving them into another container, changing their order, and deleting
// them from the view, each with its inverse, as Archi's diagram commands do (AddDiagramObjectCommand,
// AddDiagramModelReferenceCommand, SetConstraintObjectCommand, the layout policy's AddObjectCommand,
// ObjectPositionAction, DiagramCommandFactory, DeleteContainerAction).

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { createObject, visitModel, type ModelObject } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  Operation,
  OperationErrorResponse,
  OperationResult,
  Target,
} from '../src/models/operations-contract.ts';
import type { ViewContent } from '../src/models/read-contract.ts';
import { operate, operationsApp, versionOf, withChildOfView } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

// The "Goal and Principle View" of Archisurance: three groups with three goals each, to which a
// note with a plain connection to the first goal is added. "Archimate View" holds view references.
const VIEW = '16fe3cf9';
const GROUP = 'ecc8b6ec';
const GOAL = '859942c2';
const GOAL_ELEMENT = 'f5674126';
const SECOND_GOAL = 'da42643d';
const SECOND_GOAL_ELEMENT = '3938617c';
const THIRD_GOAL = '84fa8477';
const SECOND_GROUP = '9c7d3573';
const OTHER_VIEW = '3641';
const REFERENCE_IN_OTHER_VIEW = '3657';
const NOTE = 'note-1';
const CONNECTION = 'conn-1';

function firstOf(className: string): string {
  let found = '';
  visitModel(archisurance, (object: ModelObject) => {
    if (found === '' && object.eClass === className) {
      found = (object as unknown as { id: string }).id;
    }
  });
  return found;
}
const ACTOR = firstOf('BusinessActor');

const model = withChildOfView(
  archisurance,
  VIEW,
  createObject('DiagramModelNote', {
    id: NOTE,
    content: 'A note',
    bounds: createObject('Bounds', { x: 600, y: 12, width: 185, height: 80 }),
    sourceConnections: [
      createObject('DiagramModelConnection', { id: CONNECTION, source: NOTE, target: GOAL }),
    ],
  }),
);

const component = (id: string) => ({ kind: 'component' as const, id });
const inView = { kind: 'view', id: VIEW } as const;
const inside = (id: string) => ({ kind: 'component', id }) as const;
const bounds = (x: number, y: number, width = 120, height = 55) => ({ x, y, width, height });

type Json = Record<string, unknown>;

async function readView(app: AppInstance, viewId = VIEW): Promise<ViewContent> {
  const response = await app.inject({ url: `/api/models/m1/views/${viewId}` });
  expect(response.statusCode).toBe(200);
  return response.json<ViewContent>();
}

/** The component with the ID, anywhere in the view, with its container. */
function componentIn(
  view: ViewContent,
  id: string,
): { readonly object: Json; readonly container: Json } | undefined {
  let found: { object: Json; container: Json } | undefined;
  const visit = (object: Json) => {
    for (const name of ['children', 'sourceConnections']) {
      for (const child of (object[name] as Json[] | undefined) ?? []) {
        if (child.id === id) {
          found = { object: child, container: object };
        }
        visit(child);
      }
    }
  };
  visit(view.view);
  return found;
}

const childIds = (container: Json | undefined): string[] =>
  ((container?.children as Json[] | undefined) ?? []).map((child) => child.id as string);

const boundsIn = (object: Json | undefined) => {
  const stored = (object?.bounds as Partial<ReturnType<typeof bounds>> | undefined) ?? {};
  return bounds(stored.x ?? 0, stored.y ?? 0, stored.width ?? -1, stored.height ?? -1);
};

async function apply(app: AppInstance, operation: Operation): Promise<OperationResult> {
  const response = await operate(app, operation);
  expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
  return response.json<OperationResult>();
}

async function refused(app: AppInstance, operation: Operation, code: string, status = 400) {
  const response = await operate(app, operation);
  expect(response.json<OperationErrorResponse>().code, JSON.stringify(response.json())).toBe(code);
  expect(response.statusCode).toBe(status);
  return response.json<OperationErrorResponse>();
}

const expectedOf = async (app: AppInstance, targets: readonly Target[]) =>
  Promise.all(targets.map((target) => versionOf(app, target)));

describe('addComponents', { timeout: 30_000 }, () => {
  it('adds an object for an element, a group with a note in it, and a view reference, and its inverse deletes them', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const before = await readView(app);
    const added = await apply(app, {
      type: 'addComponents',
      components: [
        {
          container: inView,
          object: {
            eClass: 'DiagramModelArchimateObject',
            id: 'add-object',
            archimateElement: ACTOR,
            bounds: bounds(500, 500),
          },
        },
        {
          container: inView,
          object: {
            eClass: 'DiagramModelGroup',
            id: 'add-group',
            name: 'New group',
            bounds: bounds(600, 300, 400, 140),
          },
        },
        {
          container: inside('add-group'),
          object: {
            eClass: 'DiagramModelNote',
            id: 'add-note',
            content: 'Inside',
            bounds: bounds(12, 24, 185, 80),
          },
        },
        {
          container: inView,
          object: {
            eClass: 'DiagramModelReference',
            id: 'add-reference',
            referencedModel: OTHER_VIEW,
            bounds: bounds(500, 600, -1, -1),
          },
        },
      ],
    });
    expect(added.versions.map(({ target }) => target)).toEqual(
      ['add-object', 'add-group', 'add-note', 'add-reference'].map(component),
    );
    expect(added.lastChange?.operation).toBe('addComponents');
    const after = await readView(app);
    expect(after.version).toBe(before.version);
    expect(childIds(after.view)).toEqual([
      ...childIds(before.view),
      'add-object',
      'add-group',
      'add-reference',
    ]);
    expect(componentIn(after, 'add-object')?.object).toMatchObject({
      archimateElement: ACTOR,
      bounds: bounds(500, 500),
    });
    expect(componentIn(after, 'add-note')?.container.id).toBe('add-group');
    expect(after.concepts.some((concept) => concept.id === ACTOR)).toBe(true);
    expect(after.views.some((view) => view.id === OTHER_VIEW)).toBe(true);
    for (const id of ['add-object', 'add-group', 'add-note', 'add-reference']) {
      expect(after.versions[id], id).toBe(
        added.versions.find((v) => 'id' in v.target && v.target.id === id)?.version,
      );
    }

    expect(added.inverse.type).toBe('delete');
    const deleted = await apply(app, added.inverse);
    const gone = await readView(app);
    expect(childIds(gone.view)).toEqual(childIds(before.view));
    expect(componentIn(gone, 'add-note')).toBeUndefined();
    // The element and the view that the components showed stay.
    expect((await app.inject({ url: `/api/models/m1/concepts/${ACTOR}` })).statusCode).toBe(200);
    expect((await app.inject({ url: `/api/models/m1/views/${OTHER_VIEW}` })).statusCode).toBe(200);
    // And a redo (the inverse of the delete) brings the components back at their places.
    await apply(app, deleted.inverse);
    expect(childIds((await readView(app)).view)).toEqual(childIds(after.view));
  });

  it('adds a connection for a relationship between two shown objects, and not elsewhere', async () => {
    const { app } = await operationsApp([['m1', model]]);
    await apply(app, {
      type: 'createRelationship',
      relationshipType: 'AssociationRelationship',
      source: GOAL_ELEMENT,
      target: SECOND_GOAL_ELEMENT,
      id: 'rel-1',
    });
    const connection = (id: string, source: string, target: string) => ({
      container: inside(source),
      object: {
        eClass: 'DiagramModelArchimateConnection',
        id,
        archimateRelationship: 'rel-1',
        source,
        target,
      },
    });
    // The relationship's ends are not the concepts of these objects.
    await refused(
      app,
      { type: 'addComponents', components: [connection('bad-conn', GOAL, THIRD_GOAL)] },
      'InvalidRelationship',
    );
    // A connection to a component of another view.
    await refused(
      app,
      {
        type: 'addComponents',
        components: [
          {
            container: inside(GOAL),
            object: {
              eClass: 'DiagramModelConnection',
              id: 'bad-conn',
              source: GOAL,
              target: REFERENCE_IN_OTHER_VIEW,
            },
          },
        ],
      },
      'WrongContainer',
    );
    // A connection whose container is not its source.
    await refused(
      app,
      {
        type: 'addComponents',
        components: [{ ...connection('bad-conn', GOAL, SECOND_GOAL), container: inView }],
      },
      'InvalidObject',
    );

    const added = await apply(app, {
      type: 'addComponents',
      components: [connection('add-conn', GOAL, SECOND_GOAL)],
    });
    const view = await readView(app);
    const found = componentIn(view, 'add-conn');
    expect(found?.container.id).toBe(GOAL);
    expect(found?.object).toMatchObject({ archimateRelationship: 'rel-1', target: SECOND_GOAL });
    expect(view.versions['add-conn']).toBe(added.versions[0]?.version);
    await apply(app, added.inverse);
    expect(componentIn(await readView(app), 'add-conn')).toBeUndefined();
  });

  it('refuses what the view cannot take', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const object = (id: string, values: Json = {}) => ({
      container: inView,
      object: {
        eClass: 'DiagramModelArchimateObject',
        id,
        archimateElement: ACTOR,
        bounds: bounds(0, 0),
        ...values,
      },
    });
    const cases: readonly [Operation, string, number][] = [
      [{ type: 'addComponents', components: [object(GROUP)] }, 'ObjectExists', 409],
      [
        { type: 'addComponents', components: [object('new', { archimateElement: 'nope' })] },
        'ObjectNotFound',
        404,
      ],
      [
        { type: 'addComponents', components: [{ ...object('new'), container: inside(NOTE) }] },
        'WrongContainer',
        400,
      ],
      [
        {
          type: 'addComponents',
          components: [{ ...object('new'), container: { kind: 'component', id: 'nope' } }],
        },
        'ObjectNotFound',
        404,
      ],
      [
        {
          type: 'addComponents',
          components: [object('new', { children: [{ eClass: 'DiagramModelNote', id: 'n' }] })],
        },
        'InvalidObject',
        400,
      ],
      [
        {
          type: 'addComponents',
          components: [
            {
              container: inView,
              object: { eClass: 'DiagramModelReference', id: 'new', referencedModel: VIEW },
            },
          ],
        },
        'InvalidObject',
        400,
      ],
      [
        {
          type: 'addComponents',
          components: [{ container: inView, object: { eClass: 'BusinessActor', id: 'new' } }],
        },
        'InvalidObject',
        400,
      ],
      [{ type: 'addComponents', components: [object('new'), object('new')] }, 'InvalidObject', 400],
      // A restored object with a contained object without its class is refused, as an undo
      // from a faulty client may send it.
      [
        {
          type: 'restore',
          targets: [{ kind: 'component', id: 'new' }],
          objects: [
            {
              container: inView,
              object: {
                eClass: 'DiagramModelNote',
                id: 'new',
                bounds: { eClass: 'Bounds', x: 10, y: 10, width: 185, height: 80 },
                features: [{ name: 'legend', value: 'display=15' }],
              },
            },
          ],
          targetPositions: {},
        },
        'InvalidObject',
        400,
      ],
      // A contained object without its class, such as a feature, is refused, not a failure.
      [
        {
          type: 'addComponents',
          components: [object('new', { features: [{ name: 'legend', value: 'display=15' }] })],
        },
        'InvalidObject',
        400,
      ],
    ];
    for (const [operation, code, status] of cases) {
      await refused(app, operation, code, status);
    }
    expect(componentIn(await readView(app), 'new')).toBeUndefined();
  });
});

describe('setBounds', { timeout: 30_000 }, () => {
  it('moves and resizes objects in one edit, and its inverse sets them back', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const before = await readView(app);
    const [goalVersion, groupVersion] = await expectedOf(app, [
      component(GOAL),
      component(SECOND_GROUP),
    ]);
    const changed = await apply(app, {
      type: 'setBounds',
      changes: [
        { target: component(GOAL), expected: goalVersion ?? '', bounds: bounds(30, 80, 160, 60) },
        {
          target: component(SECOND_GROUP),
          expected: groupVersion ?? '',
          bounds: bounds(40, 240, 400, 200),
        },
      ],
    });
    const after = await readView(app);
    expect(boundsIn(componentIn(after, GOAL)?.object)).toEqual(bounds(30, 80, 160, 60));
    expect(boundsIn(componentIn(after, SECOND_GROUP)?.object)).toEqual(bounds(40, 240, 400, 200));
    // The objects nested in the moved group keep their relative bounds, and their versions.
    const nested = childIds(componentIn(before, SECOND_GROUP)?.object);
    for (const id of nested) {
      expect(after.versions[id], id).toBe(before.versions[id]);
    }
    expect(after.version).toBe(before.version);
    expect(changed.inverse).toEqual({
      type: 'setBounds',
      changes: [
        {
          target: component(GOAL),
          expected: changed.versions[0]?.version,
          bounds: bounds(24, 72, 140, 55),
        },
        {
          target: component(SECOND_GROUP),
          expected: changed.versions[1]?.version,
          bounds: bounds(36, 228, 400, 196),
        },
      ],
      restore: true,
    });
    await apply(app, changed.inverse);
    const back = await readView(app);
    expect(back.versions[GOAL]).toBe(goalVersion);
    expect(back.versions[SECOND_GROUP]).toBe(groupVersion);
  });

  it('refuses a negative place in an object, a size of 0, a connection, and an outdated version', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const [goalVersion, connectionVersion] = await expectedOf(app, [
      component(GOAL),
      component(CONNECTION),
    ]);
    const change = (
      target: ReturnType<typeof component>,
      expected: string,
      box: ReturnType<typeof bounds>,
    ): Operation => ({ type: 'setBounds', changes: [{ target, expected, bounds: box }] });
    await refused(app, change(component(GOAL), goalVersion ?? '', bounds(-5, 72)), 'InvalidObject');
    await refused(
      app,
      change(component(GOAL), goalVersion ?? '', bounds(24, 72, 0, 55)),
      'InvalidObject',
    );
    await refused(
      app,
      change(component(CONNECTION), connectionVersion ?? '', bounds(0, 0)),
      'NotApplicable',
    );
    const stale = await refused(
      app,
      change(component(GOAL), 'outdated', bounds(24, 72)),
      'ConflictingChange',
      409,
    );
    expect(stale.conflicts).toEqual([
      { target: component(GOAL), expected: 'outdated', version: goalVersion },
    ]);
    // The view itself may lie at negative places.
    const [groupVersion] = await expectedOf(app, [component(GROUP)]);
    await apply(app, change(component(GROUP), groupVersion ?? '', bounds(-20, -10, 400, 196)));
  });
});

describe('reparentComponents', { timeout: 30_000 }, () => {
  it('moves an object into another group and back, keeping its connections', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const before = await readView(app);
    const [goalVersion] = await expectedOf(app, [component(GOAL)]);
    const moved = await apply(app, {
      type: 'reparentComponents',
      moves: [
        {
          target: component(GOAL),
          expected: goalVersion ?? '',
          container: inside(SECOND_GROUP),
          bounds: bounds(10, 10, 140, 55),
        },
      ],
    });
    const after = await readView(app);
    const found = componentIn(after, GOAL);
    expect(found?.container.id).toBe(SECOND_GROUP);
    expect(childIds(found?.container).at(-1)).toBe(GOAL);
    expect(boundsIn(found?.object)).toEqual(bounds(10, 10, 140, 55));
    expect(componentIn(after, CONNECTION)?.object).toMatchObject({ source: NOTE, target: GOAL });
    expect(after.versions[SECOND_GROUP]).toBe(before.versions[SECOND_GROUP]);
    expect(moved.inverse).toEqual({
      type: 'reparentComponents',
      moves: [
        {
          target: component(GOAL),
          expected: moved.versions[0]?.version,
          container: inside(GROUP),
          bounds: bounds(24, 72, 140, 55),
          position: 0,
        },
      ],
      restore: true,
    });
    await apply(app, moved.inverse);
    const back = await readView(app);
    expect(childIds(componentIn(back, GOAL)?.container)).toEqual(
      childIds(componentIn(before, GOAL)?.container),
    );
    expect(back.versions[GOAL]).toBe(goalVersion);

    // Out to the view, where a negative place is allowed and the default size too.
    const out = await apply(app, {
      type: 'reparentComponents',
      moves: [
        {
          target: component(GOAL),
          expected: goalVersion ?? '',
          container: inView,
          bounds: bounds(-30, 700, -1, -1),
        },
      ],
    });
    const top = await readView(app);
    expect(childIds(top.view).at(-1)).toBe(GOAL);
    expect(boundsIn(componentIn(top, GOAL)?.object)).toEqual(bounds(-30, 700, -1, -1));
    expect(out.versions[0]?.target).toEqual(component(GOAL));
  });

  it('refuses a move into the figure of a junction, whose class is read beside the object (F4)', async () => {
    const JUNCTION = 'junction-figure';
    const JUNCTION_ELEMENT = 'junction-element';
    const withJunction = structuredClone(model);
    const other = withJunction.folders.find((folder) => folder.type === 'other');
    (other?.elements as ModelObject[] | undefined)?.push(
      createObject('Junction', { id: JUNCTION_ELEMENT }),
    );
    const { app } = await operationsApp([
      [
        'm1',
        withChildOfView(
          withJunction,
          VIEW,
          createObject('DiagramModelArchimateObject', {
            id: JUNCTION,
            archimateElement: JUNCTION_ELEMENT,
            bounds: createObject('Bounds', { x: 700, y: 300, width: 15, height: 15 }),
          }),
        ),
      ],
    ]);
    const [goalVersion] = await expectedOf(app, [component(GOAL)]);
    await refused(
      app,
      {
        type: 'reparentComponents',
        moves: [
          {
            target: component(GOAL),
            expected: goalVersion ?? '',
            container: inside(JUNCTION),
            bounds: bounds(0, 0),
          },
        ],
      },
      'WrongContainer',
    );
    expect((await readView(app)).versions[GOAL]).toBe(goalVersion);
  });

  it('refuses a move into itself or below it, into a note, into another view, and an outdated version', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const [groupVersion, goalVersion] = await expectedOf(app, [component(GROUP), component(GOAL)]);
    const move = (
      target: ReturnType<typeof component>,
      expected: string,
      container: { kind: 'view' | 'component'; id: string },
    ): Operation => ({
      type: 'reparentComponents',
      moves: [{ target, expected, container, bounds: bounds(0, 0) }],
    });
    await refused(app, move(component(GROUP), groupVersion ?? '', inside(GROUP)), 'IntoOwnSubtree');
    await refused(app, move(component(GROUP), groupVersion ?? '', inside(GOAL)), 'IntoOwnSubtree');
    await refused(app, move(component(GOAL), goalVersion ?? '', inside(NOTE)), 'WrongContainer');
    await refused(
      app,
      move(component(GOAL), goalVersion ?? '', { kind: 'view', id: OTHER_VIEW }),
      'WrongContainer',
    );
    await refused(
      app,
      move(component(GOAL), goalVersion ?? '', inside(REFERENCE_IN_OTHER_VIEW)),
      'WrongContainer',
    );
    await refused(
      app,
      move(component(GOAL), goalVersion ?? '', { kind: 'component', id: 'nope' }),
      'ObjectNotFound',
      404,
    );
    await refused(
      app,
      move(component(GOAL), 'outdated', inside(SECOND_GROUP)),
      'ConflictingChange',
      409,
    );
    // Two moves of one edit that would nest the groups in each other.
    const [secondVersion] = await expectedOf(app, [component(SECOND_GROUP)]);
    await refused(
      app,
      {
        type: 'reparentComponents',
        moves: [
          {
            target: component(GROUP),
            expected: groupVersion ?? '',
            container: inside(SECOND_GROUP),
            bounds: bounds(0, 0),
          },
          {
            target: component(SECOND_GROUP),
            expected: secondVersion ?? '',
            container: inside(GROUP),
            bounds: bounds(0, 0),
          },
        ],
      },
      'IntoOwnSubtree',
    );
    expect((await readView(app)).versions[GOAL]).toBe(goalVersion);
  });
});

describe('reorderComponents', { timeout: 30_000 }, () => {
  it('brings an object to the front and its inverse sends it back', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const before = await readView(app);
    expect(childIds(before.view)[0]).toBe(GROUP);
    const [groupVersion, connectionVersion] = await expectedOf(app, [
      component(GROUP),
      component(CONNECTION),
    ]);
    // Bring to Front: the place after the last sibling (ObjectPositionAction).
    const last = childIds(before.view).length;
    const reordered = await apply(app, {
      type: 'reorderComponents',
      changes: [{ target: component(GROUP), expected: groupVersion ?? '', position: last }],
    });
    const after = await readView(app);
    expect(childIds(after.view).at(-1)).toBe(GROUP);
    expect(childIds(after.view).slice(0, -1)).toEqual(childIds(before.view).slice(1));
    expect(after.version).toBe(before.version);
    expect(reordered.inverse).toEqual({
      type: 'reorderComponents',
      changes: [
        { target: component(GROUP), expected: reordered.versions[0]?.version, position: 0 },
      ],
    });
    await apply(app, reordered.inverse);
    expect(childIds((await readView(app)).view)).toEqual(childIds(before.view));

    await refused(
      app,
      {
        type: 'reorderComponents',
        changes: [{ target: component(GROUP), expected: groupVersion ?? '', position: 1 }],
      },
      'InvalidIndex',
    );
    await refused(
      app,
      {
        type: 'reorderComponents',
        changes: [
          { target: component(CONNECTION), expected: connectionVersion ?? '', position: 1 },
        ],
      },
      'NotApplicable',
    );
    // Two children of one container swap their places in one edit (Bring Forward).
    const [secondVersion] = await expectedOf(app, [component(SECOND_GROUP)]);
    await apply(app, {
      type: 'reorderComponents',
      changes: [
        { target: component(GROUP), expected: groupVersion ?? '', position: 1 },
        { target: component(SECOND_GROUP), expected: secondVersion ?? '', position: 0 },
      ],
    });
    expect(childIds((await readView(app)).view).slice(0, 2)).toEqual([SECOND_GROUP, GROUP]);
  });
});

describe('Delete from View', { timeout: 30_000 }, () => {
  it('deletes an object with its nested objects and connections, reports them, and restores them', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const before = await readView(app);
    const [groupVersion] = await expectedOf(app, [component(GROUP)]);
    const operation: Operation = {
      type: 'delete',
      targets: [{ target: component(GROUP), expected: groupVersion ?? '' }],
    };
    const dryRun = await operate(app, operation, { dryRun: true });
    expect(dryRun.statusCode).toBe(200);
    const impact = dryRun.json<OperationResult>().impact;
    expect(impact?.components.map(({ id }) => id).sort()).toEqual(
      [GROUP, GOAL, SECOND_GOAL, THIRD_GOAL, CONNECTION].sort(),
    );
    expect(impact?.concepts).toEqual([]);
    expect(componentIn(await readView(app), GROUP)).toBeDefined();

    const deleted = await apply(app, operation);
    const after = await readView(app);
    expect(childIds(after.view)).toEqual(childIds(before.view).filter((id) => id !== GROUP));
    expect(componentIn(after, CONNECTION)).toBeUndefined();
    expect(componentIn(after, NOTE)).toBeDefined();
    expect((await app.inject({ url: `/api/models/m1/concepts/${GOAL_ELEMENT}` })).statusCode).toBe(
      200,
    );
    expect(deleted.inverse.type).toBe('restore');
    await apply(app, deleted.inverse);
    const back = await readView(app);
    expect(childIds(back.view)).toEqual(childIds(before.view));
    expect(childIds(componentIn(back, GOAL)?.container)).toEqual([GOAL, SECOND_GOAL, THIRD_GOAL]);
    expect(componentIn(back, CONNECTION)?.object).toMatchObject({ target: GOAL });
    expect(back.versions[GROUP]).toBe(groupVersion);
  });

  it('keeps the children as a compound of a reparent and a delete (DeleteContainerAction)', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const before = await readView(app);
    const group = componentIn(before, GROUP)?.object;
    const children = childIds(group);
    const versions = await expectedOf(app, [...children.map(component), component(GROUP)]);
    const groupBounds = boundsIn(group);
    const kept = await apply(app, {
      type: 'compound',
      operations: [
        {
          type: 'reparentComponents',
          moves: children.map((id, index) => {
            const child = boundsIn(componentIn(before, id)?.object);
            return {
              target: component(id),
              expected: versions[index] ?? '',
              container: inView,
              bounds: { ...child, x: child.x + groupBounds.x, y: child.y + groupBounds.y },
            };
          }),
        },
        {
          type: 'delete',
          targets: [{ target: component(GROUP), expected: versions.at(-1) ?? '' }],
        },
      ],
    });
    const after = await readView(app);
    expect(componentIn(after, GROUP)).toBeUndefined();
    expect(childIds(after.view)).toEqual([
      ...childIds(before.view).filter((id) => id !== GROUP),
      ...children,
    ]);
    expect(boundsIn(componentIn(after, GOAL)?.object)).toEqual(bounds(60, 84, 140, 55));
    expect(componentIn(after, CONNECTION)?.object).toMatchObject({ target: GOAL });
    await apply(app, kept.inverse);
    const back = await readView(app);
    expect(childIds(back.view)).toEqual(childIds(before.view));
    expect(childIds(componentIn(back, GROUP)?.object)).toEqual(children);
    expect(boundsIn(componentIn(back, GOAL)?.object)).toEqual(bounds(24, 72, 140, 55));
  });
});

describe('Delete from View (keep children) with nested containers', { timeout: 30_000 }, () => {
  /** The group with a goal nested in another goal: GROUP > GOAL > SECOND_GOAL, THIRD_GOAL beside. */
  async function nested(app: AppInstance): Promise<ViewContent> {
    const [secondVersion] = await expectedOf(app, [component(SECOND_GOAL)]);
    await apply(app, {
      type: 'reparentComponents',
      moves: [
        {
          target: component(SECOND_GOAL),
          expected: secondVersion ?? '',
          container: inside(GOAL),
          bounds: { x: 10, y: 10, width: 120, height: 55 },
        },
      ],
    });
    return readView(app);
  }

  it('moves only the grandchildren out, and deletes both containers at the versions read (Codex review)', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const before = await nested(app);
    const [groupVersion, goalVersion, secondVersion] = await expectedOf(app, [
      component(GROUP),
      component(GOAL),
      component(SECOND_GOAL),
    ]);
    const kept = await apply(app, {
      type: 'compound',
      operations: [
        {
          type: 'reparentComponents',
          moves: [
            {
              target: component(SECOND_GOAL),
              expected: secondVersion ?? '',
              container: inView,
              bounds: { x: 700, y: 300, width: 120, height: 55 },
            },
          ],
        },
        {
          type: 'delete',
          targets: [
            { target: component(GROUP), expected: groupVersion ?? '' },
            { target: component(GOAL), expected: goalVersion ?? '' },
          ],
        },
      ],
    });
    const after = await readView(app);
    expect(childIds(after.view)).toContain(SECOND_GOAL);
    expect(childIds(after.view)).not.toContain(GROUP);
    expect(componentIn(after, GOAL)).toBeUndefined();
    expect(componentIn(after, THIRD_GOAL)).toBeUndefined();
    expect(kept.inverse.type).toBe('compound');
    await apply(app, kept.inverse);
    expect(childIds((await readView(app)).view)).toEqual(childIds(before.view));
  });

  it('refuses the compound that moves a deleted container first, since the move changes its version', async () => {
    const { app } = await operationsApp([['m1', model]]);
    await nested(app);
    const [groupVersion, goalVersion, secondVersion] = await expectedOf(app, [
      component(GROUP),
      component(GOAL),
      component(SECOND_GOAL),
    ]);
    await refused(
      app,
      {
        type: 'compound',
        operations: [
          {
            type: 'reparentComponents',
            moves: [
              {
                target: component(GOAL),
                expected: goalVersion ?? '',
                container: inView,
                bounds: { x: 600, y: 300, width: 120, height: 55 },
              },
              {
                target: component(SECOND_GOAL),
                expected: secondVersion ?? '',
                container: inView,
                bounds: { x: 700, y: 300, width: 120, height: 55 },
              },
            ],
          },
          {
            type: 'delete',
            targets: [
              { target: component(GROUP), expected: groupVersion ?? '' },
              { target: component(GOAL), expected: goalVersion ?? '' },
            ],
          },
        ],
      },
      'ConflictingChange',
      409,
    );
  });
});
