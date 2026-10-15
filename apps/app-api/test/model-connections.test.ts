// The connection operations of the model (iteration 12, workset 4): reconnecting a connection with
// Archi's propagation (ReconnectDiagramConnectionCommand and ArchimateDiagramConnectionPolicy),
// turning relationships round (InvertConnectionCommand; the bendpoints of
// InvertConnectionCommandTests), setting ends exactly as their inverse, and the ARM settings of the
// model (ConnectionPreferences, stored as features of the model).

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import {
  DEFAULT_ARM_SETTINGS,
  circularConnectionBendpoints,
  createObject,
  getValidRelationshipTypes,
  visitModel,
  type ModelObject,
} from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  Operation,
  OperationErrorResponse,
  OperationResult,
} from '../src/models/operations-contract.ts';
import type { ModelDetails, ViewContent } from '../src/models/read-contract.ts';
import { operate, operationsApp, versionOf, withChildOfView } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

// The "Goal and Principle View" of Archisurance, with three of its goals, and a note with a plain
// connection to the first goal.
const VIEW = '16fe3cf9';
const GROUP = 'ecc8b6ec';
const GOAL = '859942c2';
const GOAL_ELEMENT = 'f5674126';
const SECOND_GOAL = 'da42643d';
const SECOND_GOAL_ELEMENT = '3938617c';
const THIRD_GOAL = '84fa8477';
const NOTE = 'note-1';
const CONNECTION = 'conn-1';
const VIEWS_FOLDER =
  (archisurance.folders.find((folder) => folder.type === 'diagrams') as { id: string } | undefined)
    ?.id ?? '';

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
const concept = (id: string) => ({ kind: 'concept' as const, id });
const inView = (id: string) => ({ kind: 'view' as const, id });
const inside = (id: string) => ({ kind: 'component' as const, id });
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

async function readModel(app: AppInstance): Promise<ModelDetails> {
  const response = await app.inject({ url: '/api/models/m1' });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<ModelDetails>();
}

async function readConcept(app: AppInstance, id: string): Promise<Json> {
  const response = await app.inject({ url: `/api/models/m1/concepts/${id}` });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<Json>();
}

/** The component with the ID, anywhere in the view. */
function componentIn(view: ViewContent | undefined, id: string): Json | undefined {
  let found: Json | undefined;
  const visit = (object: Json) => {
    for (const name of ['children', 'sourceConnections']) {
      for (const child of (object[name] as Json[] | undefined) ?? []) {
        if (child.id === id) {
          found = child;
        }
        visit(child);
      }
    }
  };
  if (view !== undefined) {
    visit(view.view);
  }
  return found;
}

const bendpointsOf = (object: Json | undefined) =>
  ((object?.bendpoints as Partial<ReturnType<typeof bendpoint>>[] | undefined) ?? []).map((each) =>
    bendpoint(each.startX ?? 0, each.startY ?? 0, each.endX ?? 0, each.endY ?? 0),
  );

async function apply(
  app: AppInstance,
  operation: Operation,
  dryRun?: boolean,
): Promise<OperationResult> {
  const response = await operate(app, operation, dryRun === undefined ? {} : { dryRun });
  expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
  return response.json<OperationResult>();
}

async function refused(app: AppInstance, operation: Operation, code: string, status = 400) {
  const response = await operate(app, operation);
  expect(response.json<OperationErrorResponse>().code, JSON.stringify(response.json())).toBe(code);
  expect(response.statusCode).toBe(status);
  return response.json<OperationErrorResponse>();
}

const connection = (id: string, source: string, target: string, relationship: string) => ({
  container: inside(source),
  object: {
    eClass: 'DiagramModelArchimateConnection',
    id,
    archimateRelationship: relationship,
    source,
    target,
  },
});
const objectIn = (viewId: string, id: string, element: string, x: number) => ({
  container: inView(viewId),
  object: {
    eClass: 'DiagramModelArchimateObject',
    id,
    archimateElement: element,
    bounds: { x, y: 20, width: 120, height: 55 },
  },
});

/**
 * An association R from the first goal to the second, shown in this view with two bendpoints, in
 * a view "v2" with both goals only, and in a view "v3" that also shows the third goal.
 */
async function withRelationshipInThreeViews(options: Parameters<typeof operationsApp>[1] = {}) {
  const { app } = await operationsApp([['m1', model]], options);
  const third = String(componentIn(await readView(app), THIRD_GOAL)?.archimateElement);
  await apply(app, {
    type: 'createRelationship',
    relationshipType: 'AssociationRelationship',
    source: GOAL_ELEMENT,
    target: SECOND_GOAL_ELEMENT,
    id: 'R',
  });
  await apply(app, {
    type: 'addComponents',
    components: [
      {
        ...connection('conn-a', GOAL, SECOND_GOAL, 'R'),
        object: {
          ...connection('conn-a', GOAL, SECOND_GOAL, 'R').object,
          bendpoints: [
            { eClass: 'DiagramModelBendpoint', ...bendpoint(1, 2, 3, 4) },
            { eClass: 'DiagramModelBendpoint', ...bendpoint(5, 6, 7, 8) },
          ],
        },
      },
    ],
  });
  for (const viewId of ['v2', 'v3']) {
    await apply(app, {
      type: 'createView',
      folder: VIEWS_FOLDER,
      viewType: 'ArchimateDiagramModel',
      id: viewId,
    });
  }
  await apply(app, {
    type: 'addComponents',
    components: [
      objectIn('v2', 'v2-goal', GOAL_ELEMENT, 20),
      objectIn('v2', 'v2-second', SECOND_GOAL_ELEMENT, 220),
      connection('conn-b', 'v2-goal', 'v2-second', 'R'),
      objectIn('v3', 'v3-goal', GOAL_ELEMENT, 20),
      objectIn('v3', 'v3-second', SECOND_GOAL_ELEMENT, 220),
      objectIn('v3', 'v3-third', third, 420),
      objectIn('v3', 'v3-third-again', third, 620),
      connection('conn-c', 'v3-goal', 'v3-second', 'R'),
    ],
  });
  return { app, third };
}

describe('reconnect (ReconnectDiagramConnectionCommand)', { timeout: 30_000 }, () => {
  it('moves an end of a plain connection, and its inverse puts it back', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const before = await readView(app);
    const moved = await apply(app, {
      type: 'reconnect',
      target: component(CONNECTION),
      expected: before.versions[CONNECTION] ?? '',
      end: 'target',
      component: SECOND_GOAL,
    });
    let view = await readView(app);
    expect(componentIn(view, CONNECTION)).toMatchObject({ source: NOTE, target: SECOND_GOAL });
    expect(moved.affectedViews).toEqual([]);
    // Its source moves it to the list of the new source.
    const fromGroup = await apply(app, {
      type: 'reconnect',
      target: component(CONNECTION),
      expected: moved.versions[0]?.version ?? '',
      end: 'source',
      component: GROUP,
    });
    view = await readView(app);
    const group = componentIn(view, GROUP);
    expect((group?.sourceConnections as Json[]).map((each) => each.id)).toContain(CONNECTION);
    await apply(app, fromGroup.inverse);
    await apply(app, moved.inverse);
    const back = await readView(app);
    expect(back.versions[CONNECTION]).toBe(before.versions[CONNECTION]);
    expect(back.view).toEqual(before.view);
  });

  it('refuses a plain connection without a note, a group, or a reference, and other views', async () => {
    const { app } = await withRelationshipInThreeViews();
    const version = await versionOf(app, component(CONNECTION));
    await refused(
      app,
      {
        type: 'reconnect',
        target: component(CONNECTION),
        expected: version,
        end: 'source',
        component: SECOND_GOAL,
      },
      'InvalidConnection',
    );
    await refused(
      app,
      {
        type: 'reconnect',
        target: component(CONNECTION),
        expected: version,
        end: 'target',
        component: 'v2-goal',
      },
      'WrongContainer',
    );
    await refused(
      app,
      {
        type: 'reconnect',
        target: component(CONNECTION),
        expected: 'stale',
        end: 'target',
        component: SECOND_GOAL,
      },
      'ConflictingChange',
      409,
    );
  });

  it('moves the relationship, its connections in this view and another, and deletes it where the view lacks the concept', async () => {
    const { app, third } = await withRelationshipInThreeViews();
    const before = await Promise.all(['16fe3cf9', 'v2', 'v3'].map((id) => readView(app, id)));
    const relationshipBefore = await readConcept(app, 'R');
    const reconnect: Operation = {
      type: 'reconnect',
      target: component('conn-a'),
      expected: before[0]?.versions['conn-a'] ?? '',
      end: 'target',
      component: THIRD_GOAL,
    };
    // The dry run names the other views, and writes nothing.
    const dry = await apply(app, reconnect, true);
    expect([...(dry.affectedViews ?? [])].sort()).toEqual(['v2', 'v3']);
    expect((await readView(app)).versions).toEqual(before[0]?.versions);

    const moved = await apply(app, reconnect);
    expect([...(moved.affectedViews ?? [])].sort()).toEqual(['v2', 'v3']);
    expect(await readConcept(app, 'R')).toMatchObject({ target: { id: third } });
    const [here, v2, v3] = await Promise.all(
      ['16fe3cf9', 'v2', 'v3'].map((id) => readView(app, id)),
    );
    expect(componentIn(here, 'conn-a')).toMatchObject({
      source: GOAL,
      target: THIRD_GOAL,
    });
    // The bendpoints stay, relative to the new end, as Archi keeps them.
    expect(bendpointsOf(componentIn(here, 'conn-a'))).toEqual([
      bendpoint(1, 2, 3, 4),
      bendpoint(5, 6, 7, 8),
    ]);
    // v2 shows no third goal: the connection leaves it.
    expect(componentIn(v2, 'conn-b')).toBeUndefined();
    // v3 shows it twice: the connection goes to the first.
    expect(componentIn(v3, 'conn-c')).toMatchObject({
      source: 'v3-goal',
      target: 'v3-third',
    });

    // The undo puts back every end, the connection in v2, and the relationship exactly.
    await apply(app, moved.inverse);
    const after = await Promise.all(['16fe3cf9', 'v2', 'v3'].map((id) => readView(app, id)));
    for (const [index, view] of after.entries()) {
      expect(view.view, String(index)).toEqual(before[index]?.view);
      expect(view.versions, String(index)).toEqual(before[index]?.versions);
    }
    expect(await readConcept(app, 'R')).toMatchObject({
      target: { id: SECOND_GOAL_ELEMENT },
      version: relationshipBefore.version,
    });
  });

  it('meets the conflict when the relationship turns round while the reconnect is being built', async () => {
    // Another client's write, once, when the reconnect looks up the relationship rules.
    const interleaved: { write: (() => Promise<void>) | undefined } = { write: undefined };
    const { app } = await withRelationshipInThreeViews({
      beforeCall: async (request) => {
        const write = interleaved.write;
        if (write === undefined || !(await request.text()).includes('archimate#source')) {
          return;
        }
        interleaved.write = undefined;
        await write();
      },
    });
    const before = await readView(app);
    interleaved.write = async () => {
      const inverted = await operate(app, {
        type: 'invertRelationships',
        targets: [{ target: concept('R'), expected: await versionOf(app, concept('R')) }],
      });
      expect(inverted.statusCode, inverted.body).toBe(200);
    };
    const response = await operate(app, {
      type: 'reconnect',
      target: component('conn-a'),
      expected: before.versions['conn-a'] ?? '',
      end: 'target',
      component: THIRD_GOAL,
    });
    expect(interleaved.write).toBeUndefined();
    expect(response.json<OperationErrorResponse>().code, response.body).toBe('ConflictingChange');
    expect(response.statusCode).toBe(409);
    // The other client's inversion stays.
    expect(await readConcept(app, 'R')).toMatchObject({
      source: { id: SECOND_GOAL_ELEMENT },
      target: { id: GOAL_ELEMENT },
    });
  });

  it('refuses to make a relationship an end of itself through another of its connections', async () => {
    const { app } = await withRelationshipInThreeViews();
    await apply(app, {
      type: 'addComponents',
      components: [
        objectIn('v3', 'v3-goal-again', GOAL_ELEMENT, 820),
        connection('conn-c2', 'v3-goal-again', 'v3-second', 'R'),
      ],
    });
    await refused(
      app,
      {
        type: 'reconnect',
        target: component('conn-c'),
        expected: await versionOf(app, component('conn-c')),
        end: 'target',
        component: 'conn-c2',
      },
      'InvalidRelationship',
    );
    expect(await readConcept(app, 'R')).toMatchObject({ target: { id: SECOND_GOAL_ELEMENT } });
  });

  it('moves only this connection to another object of the same concept', async () => {
    const { app } = await withRelationshipInThreeViews();
    const relationship = await readConcept(app, 'R');
    const moved = await apply(app, {
      type: 'reconnect',
      target: component('conn-c'),
      expected: await versionOf(app, component('conn-c')),
      end: 'source',
      component: 'v3-goal',
    });
    expect(moved.changed).toBe(false);
    await apply(app, {
      type: 'addComponents',
      components: [objectIn('v3', 'v3-goal-again', GOAL_ELEMENT, 20)],
    });
    const again = await apply(app, {
      type: 'reconnect',
      target: component('conn-c'),
      expected: await versionOf(app, component('conn-c')),
      end: 'source',
      component: 'v3-goal-again',
    });
    expect(again.affectedViews).toEqual([]);
    expect((await readConcept(app, 'R')).version).toBe(relationship.version);
    expect(componentIn(await readView(app), 'conn-a')).toMatchObject({ source: GOAL });
    expect(componentIn(await readView(app, 'v3'), 'conn-c')).toMatchObject({
      source: 'v3-goal-again',
    });
  });

  it('gives a connection that becomes circular the three bendpoints of a new one', async () => {
    const { app } = await operationsApp([['m1', model]]);
    // The note's connection to the goal moves its target to the note itself.
    const plain = await apply(app, {
      type: 'reconnect',
      target: component(CONNECTION),
      expected: await versionOf(app, component(CONNECTION)),
      end: 'target',
      component: NOTE,
    });
    const view = await readView(app);
    expect(bendpointsOf(componentIn(view, CONNECTION))).toEqual(
      circularConnectionBendpoints(185, 80),
    );
    await apply(app, plain.inverse);
    expect(bendpointsOf(componentIn(await readView(app), CONNECTION))).toEqual([]);
  });

  it('refuses a new end against the relationship rules, and a note for a relationship', async () => {
    const { app } = await withRelationshipInThreeViews();
    await apply(app, {
      type: 'createRelationship',
      relationshipType: 'CompositionRelationship',
      source: GOAL_ELEMENT,
      target: SECOND_GOAL_ELEMENT,
      id: 'composition',
    });
    await apply(app, {
      type: 'addComponents',
      components: [
        connection('composition-conn', GOAL, SECOND_GOAL, 'composition'),
        objectIn(VIEW, 'actor-object', actorOf(), 900),
      ],
    });
    expect(getValidRelationshipTypes('Goal', 'BusinessActor')).not.toContain(
      'CompositionRelationship',
    );
    const version = await versionOf(app, component('composition-conn'));
    await refused(
      app,
      {
        type: 'reconnect',
        target: component('composition-conn'),
        expected: version,
        end: 'target',
        component: 'actor-object',
      },
      'InvalidRelationship',
    );
    await refused(
      app,
      {
        type: 'reconnect',
        target: component('composition-conn'),
        expected: version,
        end: 'target',
        component: NOTE,
      },
      'InvalidConnection',
    );
  });
});

/** The first business actor of Archisurance. */
function actorOf(): string {
  let found = '';
  visitModel(archisurance, (object: ModelObject) => {
    if (found === '' && object.eClass === 'BusinessActor') {
      found = (object as unknown as { id: string }).id;
    }
  });
  return found;
}

describe('invertRelationships (InvertConnectionCommand)', { timeout: 30_000 }, () => {
  it('swaps the ends in the model and every view, with the bendpoints, and its inverse restores them', async () => {
    const { app } = await withRelationshipInThreeViews();
    const before = await Promise.all(['16fe3cf9', 'v2', 'v3'].map((id) => readView(app, id)));
    const relationship = await readConcept(app, 'R');
    const inverted = await apply(app, {
      type: 'invertRelationships',
      targets: [{ target: concept('R'), expected: String(relationship.version) }],
    });
    expect(await readConcept(app, 'R')).toMatchObject({
      source: { id: SECOND_GOAL_ELEMENT },
      target: { id: GOAL_ELEMENT },
    });
    const [here, v2, v3] = await Promise.all(
      ['16fe3cf9', 'v2', 'v3'].map((id) => readView(app, id)),
    );
    expect(componentIn(here, 'conn-a')).toMatchObject({
      source: SECOND_GOAL,
      target: GOAL,
    });
    // InvertConnectionCommandTests: (1,2,3,4) and (5,6,7,8) become (7,8,5,6) and (3,4,1,2).
    expect(bendpointsOf(componentIn(here, 'conn-a'))).toEqual([
      bendpoint(7, 8, 5, 6),
      bendpoint(3, 4, 1, 2),
    ]);
    expect(componentIn(v2, 'conn-b')).toMatchObject({
      source: 'v2-second',
      target: 'v2-goal',
    });
    expect(componentIn(v3, 'conn-c')).toMatchObject({
      source: 'v3-second',
      target: 'v3-goal',
    });
    await apply(app, inverted.inverse);
    const after = await Promise.all(['16fe3cf9', 'v2', 'v3'].map((id) => readView(app, id)));
    for (const [index, view] of after.entries()) {
      expect(view.view, String(index)).toEqual(before[index]?.view);
      expect(view.versions, String(index)).toEqual(before[index]?.versions);
    }
    expect((await readConcept(app, 'R')).version).toBe(relationship.version);
  });

  it('refuses a relationship that the rules do not allow the other way round', async () => {
    const { app } = await withRelationshipInThreeViews();
    const actor = actorOf();
    // A type that the matrix allows from an actor to a goal and not back.
    const allowed = getValidRelationshipTypes('BusinessActor', 'Goal');
    const back = getValidRelationshipTypes('Goal', 'BusinessActor');
    const type = allowed.find((each) => !back.includes(each));
    expect(type).toBeDefined();
    await apply(app, {
      type: 'createRelationship',
      relationshipType: type ?? 'AssociationRelationship',
      source: actor,
      target: GOAL_ELEMENT,
      id: 'one-way',
    });
    await refused(
      app,
      {
        type: 'invertRelationships',
        targets: [
          { target: concept('one-way'), expected: await versionOf(app, concept('one-way')) },
        ],
      },
      'InvalidRelationship',
    );
  });
});

describe('setConnectionEnds', { timeout: 30_000 }, () => {
  it('refuses new ends of a relationship without all its connections, and ends that do not show them', async () => {
    const { app, third } = await withRelationshipInThreeViews();
    const relationship = String((await readConcept(app, 'R')).version);
    await refused(
      app,
      {
        type: 'setConnectionEnds',
        relationships: [
          {
            target: concept('R'),
            expected: relationship,
            ends: { source: GOAL_ELEMENT, target: third },
          },
        ],
        connections: [
          {
            target: component('conn-a'),
            expected: await versionOf(app, component('conn-a')),
            ends: { source: GOAL, target: THIRD_GOAL },
            bendpoints: [],
          },
        ],
      },
      'InvalidRelationship',
    );
    await refused(
      app,
      {
        type: 'setConnectionEnds',
        relationships: [],
        connections: [
          {
            target: component('conn-a'),
            expected: await versionOf(app, component('conn-a')),
            ends: { source: GOAL, target: THIRD_GOAL },
            bendpoints: [],
          },
        ],
      },
      'InvalidRelationship',
    );
    await refused(
      app,
      { type: 'setConnectionEnds', relationships: [], connections: [] },
      'InvalidObject',
    );
  });

  it('refuses a relationship as its own source or target', async () => {
    const { app, third } = await withRelationshipInThreeViews();
    // An association without connections, whose ends need no connection to be named.
    await apply(app, {
      type: 'createRelationship',
      relationshipType: 'AssociationRelationship',
      source: GOAL_ELEMENT,
      target: third,
      id: 'S',
    });
    for (const ends of [
      { source: 'S', target: GOAL_ELEMENT },
      { source: GOAL_ELEMENT, target: 'S' },
    ]) {
      await refused(
        app,
        {
          type: 'setConnectionEnds',
          relationships: [
            { target: concept('S'), expected: await versionOf(app, concept('S')), ends },
          ],
          connections: [],
        },
        'InvalidRelationship',
      );
    }
    expect(await readConcept(app, 'S')).toMatchObject({
      source: { id: GOAL_ELEMENT },
      target: { id: third },
    });
  });
});

describe('setArmSettings', { timeout: 30_000 }, () => {
  it('answers Archi’s defaults, stores what differs, and its inverse sets them back', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const before = await readModel(app);
    expect(before.arm).toEqual({
      ...DEFAULT_ARM_SETTINGS,
      newRelationsTypes: [...DEFAULT_ARM_SETTINGS.newRelationsTypes],
      newReverseRelationsTypes: [],
      hiddenRelationsTypes: [...DEFAULT_ARM_SETTINGS.hiddenRelationsTypes],
    });
    const settings = {
      ...before.arm,
      createRelationWhenMovingElement: false,
      hiddenRelationsTypes: ['CompositionRelationship' as const],
    };
    const changed = await apply(app, {
      type: 'setArmSettings',
      settings,
      expected: before.version,
    });
    const after = await readModel(app);
    expect(after.arm).toEqual(settings);
    expect(after.version).toBe(changed.versions[0]?.version);
    // Exported as features of the model.
    const exported = await app.inject({ url: '/api/models/m1/export' });
    expect(exported.body).toContain(
      'name="arm.hiddenRelationsTypes" value="CompositionRelationship"',
    );
    expect(exported.body).toContain('name="arm.createRelationWhenMovingElement" value="false"');
    await apply(app, changed.inverse);
    const back = await readModel(app);
    expect(back.arm).toEqual(before.arm);
    expect(back.version).toBe(before.version);
    await refused(
      app,
      { type: 'setArmSettings', settings, expected: changed.versions[0]?.version ?? '' },
      'ConflictingChange',
      409,
    );
  });
});
