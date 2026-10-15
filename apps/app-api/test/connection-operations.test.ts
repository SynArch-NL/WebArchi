// The connection operations of a view (iteration 12, workset 3): connections under Archi's
// connection rules (ArchimateDiagramConnectionPolicy.isValidConnection: a plain connection needs a
// note, a group, or a view reference at one end; circular connections with the bendpoints of
// CreateDiagramConnectionCommand), the bendpoints of connections (the bendpoint commands and
// DeleteBendpointsAction), and the router of a view (ConnectionRouterTypeCommand), each with its
// inverse.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { circularConnectionBendpoints, createObject } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  Operation,
  OperationErrorResponse,
  OperationResult,
} from '../src/models/operations-contract.ts';
import type { ViewContent } from '../src/models/read-contract.ts';
import { operate, operationsApp, versionOf, withChildOfView } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

// The "Goal and Principle View" of Archisurance: three groups with three goals each, to which a
// note with a plain connection to the first goal is added.
const VIEW = '16fe3cf9';
const GROUP = 'ecc8b6ec';
const GOAL = '859942c2';
const GOAL_ELEMENT = 'f5674126';
const SECOND_GOAL = 'da42643d';
const SECOND_GOAL_ELEMENT = '3938617c';
const NOTE = 'note-1';
const CONNECTION = 'conn-1';
// "Business Process View", a view with Manhattan routing nowhere: Archisurance routes by bendpoints.
const SKETCH_FREE_VIEW = VIEW;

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

type Json = Record<string, unknown>;

const component = (id: string) => ({ kind: 'component' as const, id });
const inside = (id: string) => ({ kind: 'component', id }) as const;
const bendpoint = (startX: number, startY: number, endX: number, endY: number) => ({
  startX,
  startY,
  endX,
  endY,
});

async function readView(app: AppInstance, viewId = VIEW): Promise<ViewContent> {
  const response = await app.inject({ url: `/api/models/m1/views/${viewId}` });
  expect(response.statusCode, response.body).toBe(200);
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

/** The bendpoints of a connection as the view gives them, with 0 for what is not stored. */
const bendpointsOf = (object: Json | undefined) =>
  ((object?.bendpoints as Partial<ReturnType<typeof bendpoint>>[] | undefined) ?? []).map((each) =>
    bendpoint(each.startX ?? 0, each.startY ?? 0, each.endX ?? 0, each.endY ?? 0),
  );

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

const plain = (id: string, source: string, target: string) => ({
  container: inside(source),
  object: { eClass: 'DiagramModelConnection', id, source, target },
});

describe(
  'addComponents under the connection rules (ArchimateDiagramConnectionPolicy)',
  { timeout: 30_000 },
  () => {
    it('adds a circular connection with the three bendpoints of a new one', async () => {
      const { app } = await operationsApp([['m1', model]]);
      await apply(app, {
        type: 'createRelationship',
        relationshipType: 'AssociationRelationship',
        source: GOAL_ELEMENT,
        target: GOAL_ELEMENT,
        id: 'rel-self',
      });
      const loop = circularConnectionBendpoints(140, 55);
      const added = await apply(app, {
        type: 'addComponents',
        components: [
          {
            container: inside(GOAL),
            object: {
              eClass: 'DiagramModelArchimateConnection',
              id: 'self-conn',
              archimateRelationship: 'rel-self',
              source: GOAL,
              target: GOAL,
              bendpoints: loop.map((each) => ({ eClass: 'DiagramModelBendpoint', ...each })),
            },
          },
        ],
      });
      const view = await readView(app);
      const found = componentIn(view, 'self-conn');
      expect(found?.object).toMatchObject({ source: GOAL, target: GOAL });
      expect(bendpointsOf(found?.object)).toEqual(loop);
      expect(view.versions['self-conn']).toBe(added.versions[0]?.version);
      await apply(app, added.inverse);
      expect(componentIn(await readView(app), 'self-conn')).toBeUndefined();
    });

    it('adds plain connections with a note or a group at an end, also to itself or to a relationship', async () => {
      const { app } = await operationsApp([['m1', model]]);
      await apply(app, {
        type: 'createRelationship',
        relationshipType: 'AssociationRelationship',
        source: GOAL_ELEMENT,
        target: SECOND_GOAL_ELEMENT,
        id: 'rel-1',
      });
      await apply(app, {
        type: 'addComponents',
        components: [
          {
            container: inside(GOAL),
            object: {
              eClass: 'DiagramModelArchimateConnection',
              id: 'rel-conn',
              archimateRelationship: 'rel-1',
              source: GOAL,
              target: SECOND_GOAL,
            },
          },
        ],
      });
      const added = await apply(app, {
        type: 'addComponents',
        components: [
          plain('note-loop', NOTE, NOTE),
          plain('note-relationship', NOTE, 'rel-conn'),
          plain('group-goal', GROUP, SECOND_GOAL),
          plain('goal-note', SECOND_GOAL, NOTE),
        ],
      });
      const view = await readView(app);
      for (const id of ['note-loop', 'note-relationship', 'group-goal', 'goal-note']) {
        expect(componentIn(view, id)?.object.eClass, id).toBe('DiagramModelConnection');
      }
      await apply(app, added.inverse);
      expect(componentIn(await readView(app), 'note-loop')).toBeUndefined();
    });

    it('refuses a plain connection between two concepts, and a connection to itself', async () => {
      const { app } = await operationsApp([['m1', model]]);
      await refused(
        app,
        { type: 'addComponents', components: [plain('bad', GOAL, SECOND_GOAL)] },
        'InvalidConnection',
      );
      // A plain connection to a plain connection: a connection that is not a concept's is never an end.
      await refused(
        app,
        { type: 'addComponents', components: [plain('bad', NOTE, CONNECTION)] },
        'InvalidConnection',
      );
      await refused(
        app,
        { type: 'addComponents', components: [plain('bad', NOTE, 'bad')] },
        'InvalidObject',
      );
      expect(componentIn(await readView(app), 'bad')).toBeUndefined();
    });
  },
);

describe('setBendpoints (the bendpoint commands)', { timeout: 30_000 }, () => {
  it('creates, moves, and deletes bendpoints, and its inverse sets them back', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const before = await readView(app);
    const version = await versionOf(app, component(CONNECTION));
    const two = [bendpoint(10, -20, -30, 40), bendpoint(50, 60, -70, -80)];
    const created = await apply(app, {
      type: 'setBendpoints',
      changes: [{ target: component(CONNECTION), expected: version, bendpoints: two }],
    });
    let view = await readView(app);
    expect(bendpointsOf(componentIn(view, CONNECTION)?.object)).toEqual(two);
    expect(view.versions[CONNECTION]).toBe(created.versions[0]?.version);
    expect(view.versions[CONNECTION]).not.toBe(before.versions[CONNECTION]);
    // The view and the connection's ends keep their versions.
    expect(view.version).toBe(before.version);
    expect(view.versions[NOTE]).toBe(before.versions[NOTE]);
    expect(view.versions[GOAL]).toBe(before.versions[GOAL]);
    expect(created.inverse).toEqual({
      type: 'setBendpoints',
      changes: [
        {
          target: component(CONNECTION),
          expected: created.versions[0]?.version,
          bendpoints: [],
        },
      ],
    });

    // Move the second one, then delete the first one.
    const moved = await apply(app, {
      type: 'setBendpoints',
      changes: [
        {
          target: component(CONNECTION),
          expected: created.versions[0]?.version ?? '',
          bendpoints: [two[0] ?? bendpoint(0, 0, 0, 0), bendpoint(1, 2, 3, 4)],
        },
      ],
    });
    const deleted = await apply(app, {
      type: 'setBendpoints',
      changes: [
        {
          target: component(CONNECTION),
          expected: moved.versions[0]?.version ?? '',
          bendpoints: [bendpoint(1, 2, 3, 4)],
        },
      ],
    });
    view = await readView(app);
    expect(bendpointsOf(componentIn(view, CONNECTION)?.object)).toEqual([bendpoint(1, 2, 3, 4)]);

    // Undo all three, back to the version as read.
    await apply(app, deleted.inverse);
    await apply(app, moved.inverse);
    await apply(app, created.inverse);
    view = await readView(app);
    expect(bendpointsOf(componentIn(view, CONNECTION)?.object)).toEqual([]);
    expect(view.versions[CONNECTION]).toBe(before.versions[CONNECTION]);
  });

  it('changes nothing for the same bendpoints', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const version = await versionOf(app, component(CONNECTION));
    const same = await apply(app, {
      type: 'setBendpoints',
      changes: [{ target: component(CONNECTION), expected: version, bendpoints: [] }],
    });
    expect(same.changed).toBe(false);
  });

  it('refuses an object, an outdated version, and a connection named twice', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const [goalVersion, connectionVersion] = await Promise.all([
      versionOf(app, component(GOAL)),
      versionOf(app, component(CONNECTION)),
    ]);
    await refused(
      app,
      {
        type: 'setBendpoints',
        changes: [{ target: component(GOAL), expected: goalVersion, bendpoints: [] }],
      },
      'NotApplicable',
    );
    const conflict = await refused(
      app,
      {
        type: 'setBendpoints',
        changes: [
          { target: component(CONNECTION), expected: 'stale', bendpoints: [bendpoint(1, 1, 1, 1)] },
        ],
      },
      'ConflictingChange',
      409,
    );
    expect(conflict.conflicts).toEqual([
      { target: component(CONNECTION), expected: 'stale', version: connectionVersion },
    ]);
    const change = {
      target: component(CONNECTION),
      expected: connectionVersion,
      bendpoints: [],
    };
    await refused(app, { type: 'setBendpoints', changes: [change, change] }, 'InvalidObject');
  });
});

describe('setConnectionRouter (ConnectionRouterTypeCommand)', { timeout: 30_000 }, () => {
  it('sets Manhattan and back, keeping the bendpoints', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const before = await readView(app, SKETCH_FREE_VIEW);
    expect(before.view.connectionRouterType ?? 0).toBe(0);
    const connectionVersion = await versionOf(app, component(CONNECTION));
    await apply(app, {
      type: 'setBendpoints',
      changes: [
        {
          target: component(CONNECTION),
          expected: connectionVersion,
          bendpoints: [bendpoint(5, 5, 5, 5)],
        },
      ],
    });
    const viewVersion = await versionOf(app, { kind: 'view', id: VIEW });
    const changed = await apply(app, {
      type: 'setConnectionRouter',
      target: { kind: 'view', id: VIEW },
      connectionRouterType: 2,
      expected: viewVersion,
    });
    const after = await readView(app);
    expect(after.view.connectionRouterType).toBe(2);
    expect(after.version).toBe(changed.versions[0]?.version);
    expect(bendpointsOf(componentIn(after, CONNECTION)?.object)).toEqual([bendpoint(5, 5, 5, 5)]);
    expect(changed.inverse).toEqual({
      type: 'setConnectionRouter',
      target: { kind: 'view', id: VIEW },
      connectionRouterType: 0,
      expected: changed.versions[0]?.version,
    });
    await apply(app, changed.inverse);
    const back = await readView(app);
    expect(back.view.connectionRouterType ?? 0).toBe(0);
    expect(back.version).toBe(viewVersion);
  });

  it('restores the shortest path router of an older view, and refuses a stale version', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const viewVersion = await versionOf(app, { kind: 'view', id: VIEW });
    const old = await apply(app, {
      type: 'setConnectionRouter',
      target: { kind: 'view', id: VIEW },
      connectionRouterType: 1,
      expected: viewVersion,
    });
    const manhattan = await apply(app, {
      type: 'setConnectionRouter',
      target: { kind: 'view', id: VIEW },
      connectionRouterType: 2,
      expected: old.versions[0]?.version ?? '',
    });
    expect(manhattan.inverse).toMatchObject({ connectionRouterType: 1 });
    await refused(
      app,
      {
        type: 'setConnectionRouter',
        target: { kind: 'view', id: VIEW },
        connectionRouterType: 0,
        expected: viewVersion,
      },
      'ConflictingChange',
      409,
    );
    const response = await operate(app, {
      type: 'setConnectionRouter',
      target: { kind: 'view', id: VIEW },
      connectionRouterType: 3,
      expected: viewVersion,
    } as unknown as Operation);
    expect(response.statusCode).toBe(400);
  });
});

describe(
  'the place of a connection among those that end at its target',
  { timeout: 30_000 },
  () => {
    // Iteration 11 gave an added connection the first place at its target even when a stored
    // connection had it, and the view could no longer be read (StoredModelInvalid).
    const association = (id: string, source: string, target: string, relationship: string) => ({
      container: inside(source),
      object: {
        eClass: 'DiagramModelArchimateConnection',
        id,
        archimateRelationship: relationship,
        source,
        target,
      },
    });
    const targetsOf = (view: ViewContent, id: string) =>
      (componentIn(view, id)?.object.targetConnections as string[] | undefined) ?? [];

    it('puts an added connection after those that end at its target already', async () => {
      const { app } = await operationsApp([['m1', model]]);
      await apply(app, {
        type: 'createRelationship',
        relationshipType: 'AssociationRelationship',
        source: SECOND_GOAL_ELEMENT,
        target: GOAL_ELEMENT,
        id: 'rel-1',
      });
      await apply(app, {
        type: 'addComponents',
        components: [
          association('first', SECOND_GOAL, GOAL, 'rel-1'),
          association('second', SECOND_GOAL, GOAL, 'rel-1'),
        ],
      });
      const view = await readView(app);
      expect(targetsOf(view, GOAL)).toEqual([CONNECTION, 'first', 'second']);
    });

    it('restores a deleted connection after one that took its place meanwhile', async () => {
      const { app } = await operationsApp([['m1', model]]);
      const deleted = await apply(app, {
        type: 'delete',
        targets: [
          { target: component(CONNECTION), expected: await versionOf(app, component(CONNECTION)) },
        ],
      });
      await apply(app, {
        type: 'addComponents',
        components: [plain('other', NOTE, GOAL)],
      });
      await apply(app, deleted.inverse);
      const view = await readView(app);
      expect(targetsOf(view, GOAL)).toEqual(['other', CONNECTION]);
    });
  },
);
