// The format operations (iteration 13, workset 3): the formats of a diagram component
// (setFormat, after the property sections of Archi's Appearance, Figure, Image, and Legend tabs and
// their commands), the label expression of a component or folder (setLabelExpression, after
// LabelRendererSection), and the model's appearance defaults (setAppearanceDefaults, after Archi's
// preferences Colours and Figures), each with its inverse; and the formats of new components in
// addComponents.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import {
  DEFAULT_APPEARANCE_DEFAULTS,
  DEFAULT_ARM_SETTINGS,
  createObject,
  type ArchimateModel,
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

// The "Goal and Principle View" of Archisurance, with its group and a goal in it, to which a
// junction, a legend, an image object, and a note with a plain connection are added.
const VIEW = '16fe3cf9';
const GROUP = 'ecc8b6ec';
const GOAL = '859942c2';
const JUNCTION_ELEMENT = 'junction-1';
const JUNCTION = 'junction-object';
const LEGEND = 'legend-1';
const IMAGE = 'image-1';
const NOTE = 'note-1';
const CONNECTION = 'connection-1';
const IMAGE_PATH = 'images/logo.svg';
const SVG = new TextEncoder().encode(
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"/>',
);

function testModel(): ArchimateModel {
  const withJunction = structuredClone(archisurance) as unknown as {
    folders: { type: string; elements: unknown[] }[];
  };
  withJunction.folders
    .find((folder) => folder.type === 'other')
    ?.elements.push(createObject('Junction', { id: JUNCTION_ELEMENT, name: '' }));
  const children = [
    createObject('DiagramModelArchimateObject', {
      id: JUNCTION,
      archimateElement: JUNCTION_ELEMENT,
      bounds: createObject('Bounds', { x: 500, y: 300, width: 15, height: 15 }),
    }),
    createObject('DiagramModelNote', {
      id: LEGEND,
      name: 'Legend',
      textAlignment: 1,
      features: [
        createObject('Feature', {
          name: 'legend',
          value: 'display=15,rows=15,offset=0,color=1,sort=1',
        }),
      ],
      bounds: createObject('Bounds', { x: 600, y: 300, width: 210, height: 320 }),
    }),
    createObject('DiagramModelImage', {
      id: IMAGE,
      bounds: createObject('Bounds', { x: 900, y: 300, width: 200, height: 150 }),
    }),
    createObject('DiagramModelNote', {
      id: NOTE,
      content: 'A note',
      bounds: createObject('Bounds', { x: 600, y: 12, width: 185, height: 80 }),
      sourceConnections: [
        createObject('DiagramModelConnection', { id: CONNECTION, source: NOTE, target: GOAL }),
      ],
    }),
  ];
  return children.reduce(
    (model, child) => withChildOfView(model, VIEW, child),
    withJunction as unknown as ArchimateModel,
  );
}

type Json = Record<string, unknown>;

const component = (id: string) => ({ kind: 'component' as const, id });

async function app(): Promise<AppInstance> {
  return (
    await operationsApp([['m1', testModel()]], {
      images: { m1: new Map([[IMAGE_PATH, SVG]]) },
    })
  ).app;
}

async function readView(instance: AppInstance): Promise<ViewContent> {
  const response = await instance.inject({ url: `/api/models/m1/views/${VIEW}` });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<ViewContent>();
}

function componentIn(view: ViewContent, id: string): Json {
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
  visit(view.view);
  if (found === undefined) {
    throw new Error(`No component ${id} in the view`);
  }
  return found;
}

const featureOf = (object: Json, name: string) =>
  (object.features as { name: string; value: string }[] | undefined)?.find(
    (feature) => feature.name === name,
  )?.value;

async function applied(instance: AppInstance, operation: Operation): Promise<OperationResult> {
  const response = await operate(instance, operation);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<OperationResult>();
}

async function refused(instance: AppInstance, operation: Operation, status: number, code: string) {
  const response = await operate(instance, operation);
  expect(response.statusCode, response.body).toBe(status);
  if (code !== '') {
    expect(response.json<OperationErrorResponse>().code).toBe(code);
  }
}

const setFormat = async (instance: AppInstance, id: string, formats: Json): Promise<Operation> => ({
  type: 'setFormat',
  target: component(id),
  formats,
  expected: await versionOf(instance, component(id)),
});

describe('setFormat', { timeout: 30_000 }, () => {
  it('stores the formats of an element as Archi does, and the inverse sets them back', async () => {
    const instance = await app();
    const before = componentIn(await readView(instance), GOAL);
    const result = await applied(
      instance,
      await setFormat(instance, GOAL, {
        fillColor: '#ABCDEF',
        gradient: 2,
        alpha: 200,
        deriveElementLineColor: false,
        lineColor: '#123456',
        lineWidth: 3,
        lineAlpha: 100,
        lineStyle: 2,
        iconColor: '#ff0000',
        textAlignment: 4,
        textPosition: 2,
        font: '1|Arial|11.0|1|',
        fontColor: '#00008b',
        figure: 1,
        iconVisible: 2,
        imageSource: 1,
        imagePath: IMAGE_PATH,
        imagePosition: 9,
      }),
    );
    const goal = componentIn(await readView(instance), GOAL);
    expect(goal).toMatchObject({
      fillColor: '#abcdef',
      alpha: 200,
      lineColor: '#123456',
      lineWidth: 3,
      textAlignment: 4,
      textPosition: 2,
      font: '1|Arial|11.0|1|',
      fontColor: '#00008b',
      type: 1,
      imagePath: IMAGE_PATH,
      imagePosition: 9,
    });
    expect(featureOf(goal, 'gradient')).toBe('2');
    expect(featureOf(goal, 'deriveElementLineColor')).toBe('false');
    expect(featureOf(goal, 'lineAlpha')).toBe('100');
    expect(featureOf(goal, 'lineStyle')).toBe('2');
    expect(featureOf(goal, 'iconColor')).toBe('#ff0000');
    expect(featureOf(goal, 'iconVisible')).toBe('2');
    expect(featureOf(goal, 'imageSource')).toBe('1');

    expect(result.inverse).toMatchObject({
      type: 'setFormat',
      target: component(GOAL),
      formats: {
        fillColor: null,
        gradient: -1,
        alpha: 255,
        deriveElementLineColor: true,
        lineStyle: 0,
        font: null,
        figure: 0,
        imagePath: null,
        imagePosition: 2,
      },
    });
    await applied(instance, result.inverse);
    expect(componentIn(await readView(instance), GOAL)).toEqual(before);
  });

  it('removes a value at its default', async () => {
    const instance = await app();
    await applied(instance, await setFormat(instance, GOAL, { fillColor: '#eeeeee', gradient: 1 }));
    await applied(instance, await setFormat(instance, GOAL, { fillColor: null, gradient: -1 }));
    const goal = componentIn(await readView(instance), GOAL);
    expect(goal.fillColor).toBeUndefined();
    expect(featureOf(goal, 'gradient')).toBeUndefined();
  });

  it('changes nothing when the values are already stored', async () => {
    const instance = await app();
    const version = await versionOf(instance, component(GOAL));
    const result = await applied(instance, await setFormat(instance, GOAL, { alpha: 255 }));
    expect(result.versions).toEqual([{ target: component(GOAL), version }]);
  });

  it('formats a connection, a junction, a legend, and an image object as their sections do', async () => {
    const instance = await app();
    await applied(
      instance,
      await setFormat(instance, CONNECTION, {
        connectionStyle: 2 | 1 | 32,
        nameVisible: false,
        textPosition: 0,
        textRelativePosition: 17,
      }),
    );
    await applied(
      instance,
      await setFormat(instance, JUNCTION, { fillColor: '#ff0000', hideJunctionArrows: true }),
    );
    await applied(
      instance,
      await setFormat(instance, LEGEND, {
        legend: {
          elements: true,
          relations: false,
          specializationElements: true,
          specializationRelations: false,
          rowsPerColumn: 10,
          widthOffset: 20,
          colorScheme: 0,
          sortMethod: 0,
        },
      }),
    );
    await applied(
      instance,
      await setFormat(instance, IMAGE, { borderColor: '#000000', imagePath: IMAGE_PATH }),
    );
    const view = await readView(instance);
    const connection = componentIn(view, CONNECTION);
    expect(connection).toMatchObject({ type: 35, textPosition: 0 });
    expect(featureOf(connection, 'nameVisible')).toBe('false');
    expect(featureOf(connection, 'textRelativePosition')).toBe('17');
    expect(featureOf(componentIn(view, JUNCTION), 'hideJunctionArrows')).toBe('true');
    expect(featureOf(componentIn(view, LEGEND), 'legend')).toBe(
      'display=5,rows=10,offset=20,color=0,sort=0',
    );
    expect(componentIn(view, IMAGE)).toMatchObject({
      borderColor: '#000000',
      imagePath: IMAGE_PATH,
    });
  });

  it('refuses a format that the component does not have: 400 NotApplicable', async () => {
    const instance = await app();
    await refused(
      instance,
      await setFormat(instance, JUNCTION, { font: null }),
      400,
      'NotApplicable',
    );
    await refused(
      instance,
      await setFormat(instance, JUNCTION, { gradient: 1 }),
      400,
      'NotApplicable',
    );
    await refused(
      instance,
      await setFormat(instance, LEGEND, { textPosition: 1 }),
      400,
      'NotApplicable',
    );
    await refused(
      instance,
      await setFormat(instance, GROUP, { iconColor: null }),
      400,
      'NotApplicable',
    );
    await refused(
      instance,
      await setFormat(instance, IMAGE, { fillColor: null }),
      400,
      'NotApplicable',
    );
    await refused(
      instance,
      await setFormat(instance, GOAL, { connectionStyle: 2 }),
      400,
      'NotApplicable',
    );
    await refused(
      instance,
      await setFormat(instance, NOTE, {
        legend: {
          elements: true,
          relations: true,
          specializationElements: true,
          specializationRelations: true,
          rowsPerColumn: 15,
          widthOffset: 0,
          colorScheme: 1,
          sortMethod: 1,
        },
      }),
      400,
      'NotApplicable',
    );
  });

  it('refuses a value that the format does not take: 400 InvalidFormat or the schema', async () => {
    const instance = await app();
    await refused(
      instance,
      await setFormat(instance, GROUP, { borderType: 2 }),
      400,
      'InvalidFormat',
    );
    await refused(
      instance,
      await setFormat(instance, CONNECTION, { connectionStyle: 2 | 4 }),
      400,
      'InvalidFormat',
    );
    await refused(
      instance,
      await setFormat(instance, GOAL, { font: 'Arial' }),
      400,
      'InvalidFormat',
    );
    await refused(instance, await setFormat(instance, GOAL, { alpha: 300 }), 400, '');
    await refused(instance, await setFormat(instance, GOAL, { fillColor: 'red' }), 400, '');
    await refused(instance, await setFormat(instance, GOAL, { textAlignment: 3 }), 400, '');
    await refused(instance, await setFormat(instance, GOAL, {}), 400, '');
    await refused(instance, await setFormat(instance, GOAL, { unknown: 1 }), 400, 'InvalidFormat');
  });

  it('refuses a font that an .archimate file cannot hold: 400 InvalidText, the view unchanged', async () => {
    const instance = await app();
    const before = componentIn(await readView(instance), GOAL);
    await refused(
      instance,
      await setFormat(instance, GOAL, { font: '1|Ar\u0000ial|11.0|1|' }),
      400,
      'InvalidText',
    );
    // Nothing is stored, so the round trip of the view's fonts stays lossless.
    expect(componentIn(await readView(instance), GOAL)).toEqual(before);
  });

  it('refuses an image that the model does not hold: 404 ObjectNotFound', async () => {
    const instance = await app();
    await refused(
      instance,
      await setFormat(instance, GOAL, { imagePath: 'images/missing.png' }),
      404,
      'ObjectNotFound',
    );
  });

  it('refuses a stale version: 409 ConflictingChange', async () => {
    const instance = await app();
    const stale = await setFormat(instance, GOAL, { fillColor: '#111111' });
    await applied(instance, await setFormat(instance, GOAL, { fillColor: '#222222' }));
    await refused(instance, stale, 409, 'ConflictingChange');
  });

  it('formats several components as one compound, undone as one', async () => {
    const instance = await app();
    const before = await readView(instance);
    const result = await applied(instance, {
      type: 'compound',
      operations: [
        (await setFormat(instance, GOAL, { fontColor: '#ff0000' })) as Extract<
          Operation,
          { type: 'setFormat' }
        >,
        (await setFormat(instance, NOTE, { fontColor: '#ff0000' })) as Extract<
          Operation,
          { type: 'setFormat' }
        >,
      ],
    });
    const after = await readView(instance);
    expect(componentIn(after, GOAL).fontColor).toBe('#ff0000');
    expect(componentIn(after, NOTE).fontColor).toBe('#ff0000');
    await applied(instance, result.inverse);
    const undone = await readView(instance);
    expect(componentIn(undone, GOAL)).toEqual(componentIn(before, GOAL));
    expect(componentIn(undone, NOTE)).toEqual(componentIn(before, NOTE));
  });

  it('a dry run changes nothing', async () => {
    const instance = await app();
    const version = await versionOf(instance, component(GOAL));
    const response = await operate(instance, await setFormat(instance, GOAL, { alpha: 10 }), {
      dryRun: true,
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(await versionOf(instance, component(GOAL))).toBe(version);
  });
});

describe('setLabelExpression', { timeout: 30_000 }, () => {
  it('sets the expression of a component, which the view renders, and the inverse removes it', async () => {
    const instance = await app();
    const result = await applied(instance, {
      type: 'setLabelExpression',
      target: component(GOAL),
      expression: '${name} (${type})',
      expected: await versionOf(instance, component(GOAL)),
    });
    const view = await readView(instance);
    expect(featureOf(componentIn(view, GOAL), 'labelExpression')).toBe('${name} (${type})');
    // The first object of the goals' group shows a principle.
    expect(view.labels[GOAL]).toBe('Client Satisfaction Goal (Principle)');
    expect(result.inverse).toMatchObject({ type: 'setLabelExpression', expression: '' });
    await applied(instance, result.inverse);
    expect(
      featureOf(componentIn(await readView(instance), GOAL), 'labelExpression'),
    ).toBeUndefined();
  });

  it('sets the expression of a folder', async () => {
    const instance = await app();
    const folder = archisurance.folders.find((each) => each.type === 'business') as { id: string };
    const target = { kind: 'folder' as const, id: folder.id };
    await applied(instance, {
      type: 'setLabelExpression',
      target,
      expression: '${name}!',
      expected: await versionOf(instance, target),
    });
    const response = await instance.inject({ url: `/api/models/m1/tree/${folder.id}` });
    expect(response.statusCode).toBe(200);
    // The folder read answers its own expression, which renders the concepts in it and in the
    // folders below it, such as Actors.
    const read = response.json<{
      labelExpression?: string;
      items: { id: string; label: string }[];
    }>();
    expect(read.labelExpression).toBe('${name}!');
    const actors = read.items.find((item) => item.label === 'Actors');
    const inActors = (
      await instance.inject({ url: `/api/models/m1/tree/${actors?.id ?? ''}` })
    ).json<{ labelExpression?: string; items: { text: string }[] }>();
    expect(inActors.labelExpression).toBeUndefined();
    expect(inActors.items.length).toBeGreaterThan(0);
    // The tree shows the rendered text of an item as its text.
    expect(inActors.items.every((item) => item.text.endsWith('!'))).toBe(true);
  });

  it('refuses a junction, a legend, and an image object: 400 NotApplicable', async () => {
    const instance = await app();
    for (const id of [JUNCTION, LEGEND, IMAGE]) {
      await refused(
        instance,
        {
          type: 'setLabelExpression',
          target: component(id),
          expression: '${name}',
          expected: await versionOf(instance, component(id)),
        },
        400,
        'NotApplicable',
      );
    }
  });
});

describe('setAppearanceDefaults', { timeout: 30_000 }, () => {
  const defaults = {
    fillColours: { BusinessActor: '#EEEEEE', DiagramModelNote: '#ffff00' },
    elementLineColour: '#333333',
    connectionLineColour: '#444444',
    deriveElementLineColours: false,
    figures: { Goal: 1 },
  };

  it('stores the defaults as features of the model, answered by its read model', async () => {
    const instance = await app();
    const result = await applied(instance, {
      type: 'setAppearanceDefaults',
      defaults,
      expected: await versionOf(instance, { kind: 'model' }),
    });
    const details = (await instance.inject({ url: '/api/models/m1' })).json<ModelDetails>();
    expect(details.appearance).toEqual({
      ...defaults,
      fillColours: { BusinessActor: '#eeeeee', DiagramModelNote: '#ffff00' },
    });
    expect(result.inverse).toMatchObject({
      type: 'setAppearanceDefaults',
      defaults: DEFAULT_APPEARANCE_DEFAULTS,
    });
    await applied(instance, result.inverse);
    const undone = (await instance.inject({ url: '/api/models/m1' })).json<ModelDetails>();
    expect(undone.appearance).toEqual(DEFAULT_APPEARANCE_DEFAULTS);
  });

  it('finds that the same defaults change nothing, also after a change of the ARM settings (#570)', async () => {
    const instance = await app();
    const send = async (operation: Json) =>
      applied(instance, {
        ...operation,
        expected: await versionOf(instance, { kind: 'model' }),
      } as Operation);
    expect((await send({ type: 'setAppearanceDefaults', defaults })).changed).toBe(true);
    const settings = { ...DEFAULT_ARM_SETTINGS, useNestedConnections: false };
    expect((await send({ type: 'setArmSettings', settings })).changed).toBe(true);
    const before = await versionOf(instance, { kind: 'model' });
    expect((await send({ type: 'setAppearanceDefaults', defaults })).changed).toBe(false);
    expect((await send({ type: 'setArmSettings', settings })).changed).toBe(false);
    expect(await versionOf(instance, { kind: 'model' })).toBe(before);
  });

  it('takes back a default that left and the edits before it, one Undo after the other (#570)', async () => {
    const instance = await app();
    const figures = [{ BusinessActor: 1 }, { BusinessActor: 1, Goal: 1 }, { Goal: 1 }];
    const undos: Operation[] = [];
    const versions = [await versionOf(instance, { kind: 'model' })];
    for (const each of figures) {
      const { inverse } = await applied(instance, {
        type: 'setAppearanceDefaults',
        defaults: { ...DEFAULT_APPEARANCE_DEFAULTS, figures: each },
        expected: versions.at(-1),
      } as Operation);
      undos.push(inverse);
      versions.push(await versionOf(instance, { kind: 'model' }));
    }
    versions.pop();
    // Each expects the version that the edit after it left, which the Undo of that one gives back.
    for (const undo of undos.reverse()) {
      await applied(instance, undo);
      expect(await versionOf(instance, { kind: 'model' })).toBe(versions.pop());
    }
  });

  it('refuses a class without a default colour or figure: 400 InvalidFormat', async () => {
    const instance = await app();
    for (const wrong of [
      { ...defaults, fillColours: { DiagramModelReference: '#ffffff' } },
      { ...defaults, figures: { Junction: 1 } },
    ]) {
      await refused(
        instance,
        {
          type: 'setAppearanceDefaults',
          defaults: wrong,
          expected: await versionOf(instance, { kind: 'model' }),
        },
        400,
        'InvalidFormat',
      );
    }
  });
});

describe('addComponents checks the formats of new components', { timeout: 30_000 }, () => {
  const newNote = (fields: Json) =>
    ({
      type: 'addComponents',
      components: [
        {
          container: { kind: 'view', id: VIEW },
          object: {
            eClass: 'DiagramModelNote',
            id: 'new-note',
            bounds: { x: 10, y: 400, width: 185, height: 80 },
            ...fields,
          },
        },
      ],
    }) as Operation;

  it('refuses a value that a format does not take: 400 InvalidFormat', async () => {
    const instance = await app();
    await refused(instance, newNote({ fillColor: 'red' }), 400, 'InvalidFormat');
    await refused(instance, newNote({ borderType: 7 }), 400, 'InvalidFormat');
    await refused(
      instance,
      newNote({ features: [{ eClass: 'Feature', name: 'gradient', value: '9' }] }),
      400,
      'InvalidFormat',
    );
  });

  it('refuses an image that the model does not hold: 404 ObjectNotFound', async () => {
    const instance = await app();
    await refused(instance, newNote({ imagePath: 'images/missing.png' }), 404, 'ObjectNotFound');
    await applied(instance, newNote({ imagePath: IMAGE_PATH }));
  });

  it('accepts what Archi’s factory stores, such as the text alignment of a new legend', async () => {
    const instance = await app();
    await applied(
      instance,
      newNote({
        name: 'Legend',
        textAlignment: 1,
        fillColor: '#FFFFCC',
        features: [
          {
            eClass: 'Feature',
            name: 'legend',
            value: 'display=15,rows=15,offset=0,color=1,sort=1',
          },
        ],
      }),
    );
  });
});

describe('the reads of the Label and Image tabs', { timeout: 30_000 }, () => {
  it('renders a label expression for a component as the view would show it', async () => {
    const instance = await app();
    const preview = async (component: string, expression: string) => {
      const response = await instance.inject({
        url: `/api/models/m1/views/${VIEW}/label-preview?component=${component}&expression=${encodeURIComponent(expression)}`,
      });
      expect(response.statusCode, response.body).toBe(200);
      return response.json<{ text: string | null }>().text;
    };
    expect(await preview(GOAL, '${name} (${type})')).toBe('Client Satisfaction Goal (Principle)');
    expect(await preview(NOTE, '[${content}]')).toBe('[A note]');
    expect(await preview(GOAL, '')).toBeNull();
    // Nothing is stored.
    expect(
      featureOf(componentIn(await readView(instance), GOAL), 'labelExpression'),
    ).toBeUndefined();
    const missing = await instance.inject({
      url: `/api/models/m1/views/${VIEW}/label-preview?component=nothing&expression=x`,
    });
    expect(missing.statusCode).toBe(404);
  });

  it('renders a folder’s expression for its first item by name, as the tree would show it', async () => {
    const instance = await app();
    const folder = archisurance.folders.find((each) => each.type === 'business') as {
      id: string;
    };
    const preview = async (expression: string) => {
      const response = await instance.inject({
        url: `/api/models/m1/tree/${folder.id}/label-preview?expression=${encodeURIComponent(expression)}`,
      });
      expect(response.statusCode, response.body).toBe(200);
      return response.json<{ text: string | null; object?: { id: string; name: string } }>();
    };
    // The business folder of Archisurance holds folders only: no item to render.
    expect(await preview('${name}!')).toEqual({ text: null });
    const actors = (await instance.inject({ url: `/api/models/m1/tree/${folder.id}` }))
      .json<{
        items: { id: string; label: string; kind: string }[];
      }>()
      .items.find((item) => item.label === 'Actors');
    expect(actors).toBeDefined();
    const response = await instance.inject({
      url: `/api/models/m1/tree/${actors?.id ?? ''}/label-preview?expression=${encodeURIComponent('[${name}] (${type})')}`,
    });
    expect(response.statusCode, response.body).toBe(200);
    const result = response.json<{ text: string | null; object?: { name: string } }>();
    expect(result.object?.name).toBeDefined();
    expect(result.text).toBe(`[${result.object?.name ?? ''}] (Business Actor)`);
    const missing = await instance.inject({
      url: '/api/models/m1/tree/nothing/label-preview?expression=x',
    });
    expect(missing.statusCode).toBe(404);
  });

  it('lists the images of a model, the smallest first, with whether an object shows each', async () => {
    const instance = (
      await operationsApp([['m1', testModel()]], {
        images: {
          m1: new Map([
            [IMAGE_PATH, SVG],
            ['images/large.png', new Uint8Array(200)],
            ['images/small.png', new Uint8Array(3)],
          ]),
        },
      })
    ).app;
    const response = await instance.inject({ url: '/api/models/m1/images' });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toEqual({
      items: [
        { path: 'images/small.png', bytes: 3, used: false },
        { path: IMAGE_PATH, bytes: SVG.length, used: false },
        { path: 'images/large.png', bytes: 200, used: false },
      ],
    });
    // The image object shows the SVG image once its image is set.
    await operate(instance, {
      type: 'setFormat',
      target: { kind: 'component', id: IMAGE },
      formats: { imagePath: IMAGE_PATH },
      expected: await versionOf(instance, { kind: 'component', id: IMAGE }),
    });
    const after = await instance.inject({ url: '/api/models/m1/images' });
    expect(
      after
        .json<{ items: { path: string; used: boolean }[] }>()
        .items.map(({ path, used }) => [path, used]),
    ).toEqual([
      ['images/small.png', false],
      [IMAGE_PATH, true],
      ['images/large.png', false],
    ]);
    const none = (await operationsApp([['m2', testModel()]], { grantedButGone: ['other'] })).app;
    expect((await none.inject({ url: '/api/models/m2/images' })).json()).toEqual({ items: [] });
    expect((await none.inject({ url: '/api/models/other/images' })).statusCode).toBe(404);
  });
});
