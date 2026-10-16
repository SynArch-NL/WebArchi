// The diagram components as targets of the object operations (iteration 11, workset 2): a
// component has a version of its own, which the view read model answers with the view and the
// versions route answers by ID; rename, setDocumentation, setContent, and the property operations
// change a component that has the attribute of its own, as Archi's interfaces give it
// (DiagramModelGroup: Documentable and Properties; DiagramModelNote: TextContent and Properties;
// DiagramModelConnection: Documentable and Properties); a component that shows a concept or a view
// takes its name and properties from it; a move of the model tree refuses a component, and a delete
// deletes it from its view (view-operations.test.ts).

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { RDF_TERMS, createObject } from '@webarchi/core';
import { modelIri, resourceIri } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  Operation,
  ObjectTarget,
  OperationErrorResponse,
  OperationResult,
  Target,
} from '../src/models/operations-contract.ts';
import type { VersionsResponse, ViewContent } from '../src/models/read-contract.ts';
import { BASE_IRI, operate, operationsApp, versionOf, withChildOfView } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);

// The "Goal and Principle View" of Archisurance: a group with diagram objects in it, to which a
// note with a plain connection to an object is added; and a view reference of another view.
const VIEW = '16fe3cf9';
const GROUP = 'ecc8b6ec';
const OBJECT = '859942c2';
const REFERENCE = '3657';
const NOTE = 'note-1';
const CONNECTION = 'conn-1';

const model = withChildOfView(
  loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model,
  VIEW,
  createObject('DiagramModelNote', {
    id: NOTE,
    content: 'A note',
    bounds: createObject('Bounds', { x: 600, y: 12, width: 185, height: 80 }),
    sourceConnections: [
      createObject('DiagramModelConnection', { id: CONNECTION, source: NOTE, target: OBJECT }),
    ],
  }),
);

const component = (id: string): ObjectTarget => ({ kind: 'component', id });

async function readView(app: AppInstance): Promise<ViewContent> {
  const response = await app.inject({ url: `/api/models/m1/views/${VIEW}` });
  expect(response.statusCode).toBe(200);
  return response.json<ViewContent>();
}

/** The component with the ID, anywhere in the view. */
function componentIn(view: ViewContent, id: string): Record<string, unknown> | undefined {
  let found: Record<string, unknown> | undefined;
  const visit = (object: Record<string, unknown>) => {
    if (object.id === id) {
      found = object;
    }
    for (const name of ['children', 'sourceConnections']) {
      for (const child of (object[name] as Record<string, unknown>[] | undefined) ?? []) {
        visit(child);
      }
    }
  };
  visit(view.view);
  return found;
}

async function apply(app: AppInstance, build: (expected: string) => Operation, target: Target) {
  const response = await operate(app, build(await versionOf(app, target)));
  expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
  return response.json<OperationResult>();
}

async function refused(
  app: AppInstance,
  build: (expected: string) => Operation,
  target: Target,
  code: string,
) {
  const response = await operate(app, build(await versionOf(app, target)));
  expect(response.json<OperationErrorResponse>().code).toBe(code);
  return response;
}

describe('the versions of diagram components', { timeout: 30_000 }, () => {
  it("answers them with the view and by ID, apart from the view's own version", async () => {
    const { app } = await operationsApp([['m1', model]]);
    const before = await readView(app);
    for (const id of [GROUP, OBJECT, NOTE, CONNECTION]) {
      expect(before.versions[id], id).toMatch(/^[0-9a-f]{32}$/);
    }
    expect(before.versions[REFERENCE]).toBeUndefined();
    const ids = [GROUP, 'nope', NOTE];
    const byId = await app.inject({
      url: `/api/models/m1/versions?${ids.map((id) => `ids=${id}`).join('&')}`,
    });
    // Each with its name from the same read (since iteration 14); a note has none.
    expect(byId.json<VersionsResponse>()).toEqual({
      items: [
        {
          target: component(GROUP),
          version: before.versions[GROUP],
          name: componentIn(before, GROUP)?.name ?? '',
        },
        {
          target: component(NOTE),
          version: before.versions[NOTE],
          name: componentIn(before, NOTE)?.name ?? '',
        },
      ],
      missing: ['nope'],
    });

    const renamed = await apply(
      app,
      (expected) => ({ type: 'rename', target: component(GROUP), name: 'Goals', expected }),
      component(GROUP),
    );
    const [changed] = renamed.versions;
    expect(renamed.versions).toHaveLength(1);
    expect(changed?.target).toEqual(component(GROUP));
    expect(changed?.version).not.toBe(before.versions[GROUP]);
    const after = await readView(app);
    expect(after.version).toBe(before.version);
    expect(after.versions[GROUP]).toBe(renamed.versions[0]?.version);
    expect(after.versions[OBJECT]).toBe(before.versions[OBJECT]);
    expect(componentIn(after, GROUP)?.name).toBe('Goals');
  });

  it('refuses an outdated version of a component, and a component the model has not', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const stale = await operate(app, {
      type: 'rename',
      target: component(GROUP),
      name: 'Goals',
      expected: 'an outdated version',
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json<OperationErrorResponse>()).toMatchObject({
      code: 'ConflictingChange',
      conflicts: [
        {
          target: component(GROUP),
          expected: 'an outdated version',
          version: (await readView(app)).versions[GROUP],
        },
      ],
    });
    for (const id of ['nope', 'f5674126']) {
      const missing = await operate(app, {
        type: 'rename',
        target: component(id),
        name: 'Goals',
        expected: 'any',
      });
      expect(missing.statusCode, id).toBe(404);
      expect(missing.json<OperationErrorResponse>().code).toBe('ObjectNotFound');
    }
  });
});

describe('the object operations on a diagram component', { timeout: 30_000 }, () => {
  it('renames a group, a note, and a plain connection, with their inverses', async () => {
    const { app } = await operationsApp([['m1', model]]);
    for (const [id, name] of [
      [GROUP, 'Goals'],
      [NOTE, 'Named note'],
      [CONNECTION, 'A line'],
    ] as const) {
      const renamed = await apply(
        app,
        (expected) => ({ type: 'rename', target: component(id), name, expected }),
        component(id),
      );
      expect(componentIn(await readView(app), id)?.name, id).toBe(name);
      const undone = await operate(app, renamed.inverse);
      expect(undone.statusCode, id).toBe(200);
      expect(componentIn(await readView(app), id)?.name ?? '', id).not.toBe(name);
    }
  });

  it('does not rename a component that shows a concept or a view', async () => {
    const { app } = await operationsApp([['m1', model]]);
    for (const id of [OBJECT, REFERENCE]) {
      const response = await refused(
        app,
        (expected) => ({ type: 'rename', target: component(id), name: 'Other', expected }),
        component(id),
        'NotApplicable',
      );
      expect(response.statusCode, id).toBe(400);
    }
  });

  it("keeps a connection's place at its target through an edit of the connection", async () => {
    const { app, healthyData } = await operationsApp([['m1', model]]);
    const subject = resourceIri(modelIri(BASE_IRI, 'm1'), 'component', CONNECTION);
    const targetPosition = () =>
      healthyData
        .stored()
        .filter(
          ({ triple }) =>
            triple.subject === subject && triple.predicate === RDF_TERMS.targetPosition,
        )
        .map(({ triple }) => triple.object.value);
    const before = targetPosition();
    expect(before).toHaveLength(1);
    await apply(
      app,
      (expected) => ({ type: 'rename', target: component(CONNECTION), name: 'A line', expected }),
      component(CONNECTION),
    );
    expect(targetPosition()).toEqual(before);
    const connection = componentIn(await readView(app), CONNECTION);
    expect(connection).toMatchObject({ name: 'A line', source: NOTE, target: OBJECT });
  });

  it('documents a group and sets the text of a note, each only where Archi has it', async () => {
    const { app } = await operationsApp([['m1', model]]);
    await apply(
      app,
      (expected) => ({
        type: 'setDocumentation',
        target: component(GROUP),
        documentation: 'About the goals',
        expected,
      }),
      component(GROUP),
    );
    expect(componentIn(await readView(app), GROUP)?.documentation).toBe('About the goals');
    await refused(
      app,
      (expected) => ({
        type: 'setDocumentation',
        target: component(NOTE),
        documentation: 'Not here',
        expected,
      }),
      component(NOTE),
      'NotApplicable',
    );

    const changed = await apply(
      app,
      (expected) => ({ type: 'setContent', target: component(NOTE), content: '', expected }),
      component(NOTE),
    );
    expect(componentIn(await readView(app), NOTE)?.content ?? '').toBe('');
    expect(changed.inverse).toMatchObject({
      type: 'setContent',
      target: component(NOTE),
      content: 'A note',
    });
    const undone = await operate(app, changed.inverse);
    expect(undone.statusCode).toBe(200);
    expect(componentIn(await readView(app), NOTE)?.content).toBe('A note');
    await refused(
      app,
      (expected) => ({ type: 'setContent', target: component(GROUP), content: 'No', expected }),
      component(GROUP),
      'NotApplicable',
    );
  });

  it('edits the properties of a group, not of a component that shows a concept or a view', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const added = await apply(
      app,
      (expected) => ({
        type: 'addProperty',
        target: component(GROUP),
        key: 'owner',
        value: 'Sales',
        expected,
      }),
      component(GROUP),
    );
    expect(componentIn(await readView(app), GROUP)?.properties).toMatchObject([
      { key: 'owner', value: 'Sales' },
    ]);
    expect(added.inverse).toMatchObject({
      type: 'removeProperty',
      target: component(GROUP),
      index: 0,
    });
    await apply(
      app,
      (expected) => ({
        type: 'setProperty',
        target: component(GROUP),
        index: 0,
        value: 'Marketing',
        expected,
      }),
      component(GROUP),
    );
    expect(componentIn(await readView(app), GROUP)?.properties).toMatchObject([
      { key: 'owner', value: 'Marketing' },
    ]);
    for (const id of [OBJECT, REFERENCE]) {
      await refused(
        app,
        (expected) => ({
          type: 'addProperty',
          target: component(id),
          key: 'owner',
          value: 'Sales',
          expected,
        }),
        component(id),
        'NotApplicable',
      );
    }
  });

  it('refuses a component in a move of the model tree (a delete is Delete from View)', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const expected = await versionOf(app, component(GROUP));
    const moved = await operate(app, {
      type: 'move',
      moves: [{ target: component(GROUP), expected, folder: 'e64e9b49' }],
    });
    expect(moved.statusCode).toBe(400);
    expect(moved.json<OperationErrorResponse>().code).toBe('NotApplicable');
    expect((await readView(app)).versions[GROUP]).toBe(expected);
  });
});
