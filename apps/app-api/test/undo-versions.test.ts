// The version of an object after an Undo (ADR-0014, issue #645). A value that is stored as a
// feature leaves the list of the object's features when it is set back to its default, and its Undo
// adds it at the end. The object has the version from before the edit again all the same, which the
// Undo of the edit before it expects.

import { serializeArchimateXml } from '@webarchi/archimate-io';
import {
  DEFAULT_APPEARANCE_DEFAULTS,
  DEFAULT_ARM_SETTINGS,
  createModel,
  createObject,
  type ArchimateModel,
} from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  ObjectTarget,
  Operation,
  OperationResult,
  VersionedTarget,
} from '../src/models/operations-contract.ts';
import {
  expectExactResult,
  operate,
  operationsApp,
  targetKey,
  versionsOfEveryObject,
  withChildOfView,
} from './operations-app.ts';
import { rulesModel } from './rules-model.ts';

type OperationsApp = Awaited<ReturnType<typeof operationsApp>>;

/** Numbers the IDs of the imported model. */
let next = 0;

const GROUP: ObjectTarget = { kind: 'component', id: 'group' };
const ACTOR: ObjectTarget = { kind: 'component', id: 'in-group-0' };

const feature = (name: string, value: string) => createObject('Feature', { name, value });

/** An edit without the version that it expects, with the object whose version that is. */
interface Edit {
  readonly of: VersionedTarget;
  readonly operation: Readonly<Record<string, unknown>> & Pick<Operation, 'type'>;
}

const armSettings = (
  changed: Partial<Record<keyof typeof DEFAULT_ARM_SETTINGS, unknown>>,
): Edit => ({
  of: { kind: 'model' },
  operation: { type: 'setArmSettings', settings: { ...DEFAULT_ARM_SETTINGS, ...changed } },
});
const appearanceDefaults = (changed: Partial<typeof DEFAULT_APPEARANCE_DEFAULTS>): Edit => ({
  of: { kind: 'model' },
  operation: {
    type: 'setAppearanceDefaults',
    defaults: { ...DEFAULT_APPEARANCE_DEFAULTS, ...changed },
  },
});
const format = (target: ObjectTarget, formats: Readonly<Record<string, unknown>>): Edit => ({
  of: target,
  operation: { type: 'setFormat', target, formats },
});
const labelExpression = (target: ObjectTarget, expression: string): Edit => ({
  of: target,
  operation: { type: 'setLabelExpression', target, expression },
});

const versionsIn = ({ healthyData }: OperationsApp) =>
  new Map([...versionsOfEveryObject(healthyData)].map(([key, { version }]) => [key, version]));

async function applied(app: AppInstance, operation: Operation): Promise<OperationResult> {
  const response = await operate(app, operation);
  expect(response.statusCode, `${operation.type}: ${response.body}`).toBe(200);
  return response.json<OperationResult>();
}

/** Makes an edit at the version that its object has. */
const made = (stored: OperationsApp, { of, operation }: Edit) =>
  applied(stored.app, {
    ...operation,
    expected: versionsIn(stored).get(targetKey(of)),
  } as unknown as Operation);

/**
 * Makes the edits, each at the version that the object has, and takes them back with their inverses
 * one after the other, and then makes them again with the inverses of those. After each, every
 * object has the version that it had at that place of the sequence.
 */
async function expectUndoAndRedo(stored: OperationsApp, edits: readonly Edit[]) {
  const versions = [versionsIn(stored)];
  const undos: Operation[] = [];
  for (const edit of edits) {
    const result = await made(stored, edit);
    expect(result.changed, JSON.stringify(edit)).toBe(true);
    undos.unshift(result.inverse);
    versions.push(versionsIn(stored));
  }
  const redos: Operation[] = [];
  let at = edits.length;
  for (const undo of undos) {
    redos.unshift((await applied(stored.app, undo)).inverse);
    at -= 1;
    expect(versionsIn(stored), `after the Undo of edit ${String(at)}`).toEqual(versions[at]);
  }
  for (const redo of redos) {
    await applied(stored.app, redo);
    at += 1;
    expect(versionsIn(stored), `after the Redo of edit ${String(at - 1)}`).toEqual(versions[at]);
  }
}

describe('every edit is taken back, one Undo after the other, when a value was set back to its default (#645)', () => {
  const cases: readonly (readonly [string, readonly Edit[]])[] = [
    [
      'a format of a figure',
      [
        format(ACTOR, { lineAlpha: 100 }),
        format(ACTOR, { iconColor: '#ff0000' }),
        format(ACTOR, { lineAlpha: 255 }),
      ],
    ],
    [
      'a label expression, which has a setter of its own',
      [
        labelExpression(GROUP, '${name}'),
        format(GROUP, { gradient: 1 }),
        labelExpression(GROUP, ''),
      ],
    ],
    [
      'an ARM setting of the model',
      [
        armSettings({ useNestedConnections: false }),
        armSettings({ useNestedConnections: false, newRelationsTypes: [] }),
        armSettings({ newRelationsTypes: [] }),
      ],
    ],
    [
      'a default colour of the model, with an ARM setting stored after it',
      [
        appearanceDefaults({ elementLineColour: '#112233' }),
        armSettings({ useNestedConnections: false }),
        appearanceDefaults({}),
      ],
    ],
  ];

  it.each(cases)('%s', async (_what, edits) => {
    await expectUndoAndRedo(await operationsApp([['m1', rulesModel()]]), edits);
  });
});

describe('an imported object whose features stand in an order of their own (#645)', () => {
  // The order of a file follows the edits made in it, so it is none that the app-api could know.
  const FORMATS = [
    feature('lineAlpha', '100'),
    feature('custom', 'kept'),
    feature('iconColor', '#ff0000'),
    feature('gradient', '1'),
  ];
  const SETTINGS = [
    feature('arm.useNestedConnections', 'false'),
    feature('appearance.figure.Goal', '1'),
    feature('custom', 'kept'),
    feature('arm.createRelationWhenMovingElement', 'false'),
    feature('appearance.elementLineColour', '#112233'),
  ];
  const model = (): ArchimateModel => ({
    ...withChildOfView(
      rulesModel(),
      'view-2',
      createObject('DiagramModelArchimateObject', {
        id: 'formatted',
        archimateElement: 'actor-0',
        bounds: createObject('Bounds', { x: 10, y: 10, width: 120, height: 55 }),
        features: FORMATS,
      }),
    ),
    features: SETTINGS,
  });

  it('has its version again after the Undo of any of them', async () => {
    const formatted: ObjectTarget = { kind: 'component', id: 'formatted' };
    await expectUndoAndRedo(await operationsApp([['m1', model()]]), [
      format(formatted, { lineAlpha: 255 }),
      format(formatted, { iconColor: null }),
      format(formatted, { gradient: -1 }),
      armSettings({ createRelationWhenMovingElement: false }),
      appearanceDefaults({ figures: { Goal: 1 } }),
      armSettings({}),
      appearanceDefaults({}),
    ]);
  });

  it('keeps the order in an export as it was read', async () => {
    const { app } = await operationsApp([['m1', model()]]);
    const { body } = await app.inject({ url: '/api/models/m1/export' });
    const names = [...body.matchAll(/<feature name="([^"]+)"/g)].map(([, name]) => name);
    expect(names).toEqual([...FORMATS, ...SETTINGS].map(({ name }) => name));
  });
});

describe('the Undo of an import into the model before such edits (#645)', () => {
  it('finds the content that the import left', async () => {
    const stored = await operationsApp([['m1', rulesModel()]]);
    const empty = createModel('Imported', { newId: () => `imported-${String(next++)}` });
    const file = {
      ...empty,
      folders: empty.folders.map((folder) =>
        folder.type === 'business'
          ? { ...folder, elements: [createObject('BusinessActor', { id: 'imported-actor' })] }
          : folder,
      ),
    };
    const response = await stored.app.inject({
      method: 'POST',
      url: '/api/models/m1/import',
      headers: { 'content-type': 'application/octet-stream' },
      payload: serializeArchimateXml(file),
    });
    expect(response.statusCode, response.body).toBe(200);
    expectExactResult(response);
    const { changed, inverse } = response.json<OperationResult>();
    expect(changed).toBe(true);
    expect(inverse.type).toBe('replaceModel');
    const undos = [inverse];
    for (const edit of [
      format(ACTOR, { lineAlpha: 100 }),
      format(ACTOR, { iconColor: '#ff0000' }),
      format(ACTOR, { lineAlpha: 255 }),
    ]) {
      undos.unshift((await made(stored, edit)).inverse);
    }
    for (const undo of undos) {
      await applied(stored.app, undo);
    }
  });
});
