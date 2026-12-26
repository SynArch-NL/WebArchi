// What every operation on one object answers (ADR-0014; #315): the inverse, which sets the object
// back to the version that it had, and each refusal with its words. The operations change a text,
// an attribute, the list of properties, or the format of one object. The other tests of these
// operations say what each stores and how it reads; this one holds what the editor's parts must
// keep saying, whichever module builds the operation.

import { loadArchimateFile } from '@webarchi/archimate-io';
import { DEFAULT_APPEARANCE_DEFAULTS, DEFAULT_ARM_SETTINGS } from '@webarchi/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  Operation,
  OperationErrorResponse,
  OperationResult,
  SingleOperation,
  VersionedTarget,
} from '../src/models/operations-contract.ts';
import { operate, operationsApp } from './operations-app.ts';

const concept = (id: string) => ({ kind: 'concept', id }) as const;
const component = (id: string) => ({ kind: 'component', id }) as const;
const folder = (id: string) => ({ kind: 'folder', id }) as const;
const view = (id: string) => ({ kind: 'view', id }) as const;

/**
 * A model in which every attribute that the operations change has a value other than its default,
 * so that an inverse shows what was stored. The figure of the actor and the model have a feature
 * beside those that an operation sets, which each edit has to keep: its inverse names only what the
 * operation set, so the version that it gives back shows a feature that was lost.
 */
const MODEL = loadArchimateFile(
  new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>
<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="Edits" id="model" version="5.0.0">
  <folder name="Business" id="business" type="business">
    <folder name="Sub" id="sub"/>
    <element xsi:type="archimate:BusinessActor" name="Actor" id="actor" profiles="customer">
      <documentation>Documented</documentation>
      <property key="b" value="1"/>
      <property key="C" value="2"/>
      <property key="b" value="3"/>
    </element>
    <element xsi:type="archimate:BusinessActor" name="Other" id="other-actor"/>
    <element xsi:type="archimate:BusinessProcess" name="Process" id="process"/>
    <element xsi:type="archimate:BusinessObject" name="Object" id="object"/>
  </folder>
  <folder name="Motivation" id="motivation" type="motivation">
    <element xsi:type="archimate:Goal" name="Goal" id="goal"/>
    <element xsi:type="archimate:Goal" name="Other goal" id="other-goal"/>
  </folder>
  <folder name="Other" id="other" type="other">
    <element xsi:type="archimate:Junction" id="junction" type="or"/>
  </folder>
  <folder name="Relations" id="relations" type="relations">
    <element xsi:type="archimate:AccessRelationship" id="access" source="process" target="object" accessType="1"/>
    <element xsi:type="archimate:AssociationRelationship" id="association" source="actor" target="other-actor" directed="true"/>
    <element xsi:type="archimate:InfluenceRelationship" id="influence" source="goal" target="other-goal" strength="+"/>
  </folder>
  <folder name="Views" id="views" type="diagrams">
    <element xsi:type="archimate:ArchimateDiagramModel" name="Main" id="main" viewpoint="organization" connectionRouterType="2">
      <child xsi:type="archimate:DiagramObject" id="actor-figure" archimateElement="actor" fillColor="#112233">
        <feature name="gradient" value="1"/>
        <feature name="labelExpression" value="\${name}"/>
        <bounds x="24" y="24" width="120" height="55"/>
        <sourceConnection xsi:type="archimate:Connection" id="line" source="actor-figure" target="other-figure" archimateRelationship="association"/>
        <sourceConnection xsi:type="archimate:DiagramModelConnection" id="second-line" source="actor-figure" target="note"/>
      </child>
      <child xsi:type="archimate:DiagramObject" id="other-figure" targetConnections="line" archimateElement="other-actor" textAlignment="3">
        <bounds x="24" y="200" width="120" height="55"/>
      </child>
      <child xsi:type="archimate:DiagramObject" id="junction-figure" archimateElement="junction">
        <bounds x="200" y="40" width="15" height="15"/>
      </child>
      <child xsi:type="archimate:Note" id="note" targetConnections="first-line second-line">
        <content>Noted</content>
        <bounds x="500" y="200" width="185" height="80"/>
      </child>
      <child xsi:type="archimate:Note" id="legend">
        <feature name="legend" value="display=15,rows=15,offset=0,color=1,sort=1"/>
        <bounds x="500" y="400" width="185" height="80"/>
      </child>
      <child xsi:type="archimate:DiagramModelReference" id="reference" model="second">
        <bounds x="300" y="400" width="120" height="55"/>
      </child>
      <child xsi:type="archimate:Group" id="group" name="Group">
        <bounds x="24" y="400" width="200" height="200"/>
        <sourceConnection xsi:type="archimate:DiagramModelConnection" id="first-line" source="group" target="note"/>
      </child>
    </element>
    <element xsi:type="archimate:SketchModel" name="Sketch" id="sketch"/>
    <element xsi:type="archimate:ArchimateDiagramModel" name="Second" id="second"/>
  </folder>
  <purpose>Purposeful</purpose>
  <metadata>
    <entry key="source" value="A test"/>
  </metadata>
  <profile name="Customer" id="customer" conceptType="BusinessActor"/>
  <profile name="Partner" id="partner" conceptType="BusinessActor"/>
  <profile name="Role" id="role" conceptType="BusinessRole"/>
  <feature name="other" value="kept"/>
</archimate:model>
`),
).model;

/** An operation without the version that it expects, which each test reads. */
type Unread = Operation extends infer Each
  ? Each extends { readonly expected: string }
    ? Omit<Each, 'expected'>
    : never
  : never;

const targetOf = (operation: Unread): VersionedTarget =>
  'target' in operation ? operation.target : { kind: 'model' };

let app: AppInstance;
beforeAll(async () => {
  ({ app } = await operationsApp([['m1', MODEL]]));
});
afterAll(() => app.close());

async function versionOf(target: VersionedTarget): Promise<string> {
  const url =
    target.kind === 'model'
      ? '/api/models/m1'
      : `/api/models/m1/versions?ids=${encodeURIComponent(target.id)}`;
  const body = (await app.inject({ url })).json<{
    version?: string;
    items?: { version: string }[];
  }>();
  const version = body.version ?? body.items?.[0]?.version;
  if (version === undefined) {
    throw new Error(`No version of ${JSON.stringify(target)}`);
  }
  return version;
}

/** The operation as it is sent, at the version of its object. */
const read = async (operation: Unread) =>
  ({ ...operation, expected: await versionOf(targetOf(operation)) }) as Operation;

/** The words of a refusal: its status, its code, and its message. */
async function refusalOf(operation: Operation): Promise<string> {
  const response = await operate(app, operation);
  const { code, message } = response.json<OperationErrorResponse>();
  return `${String(response.statusCode)} ${code}: ${message}`;
}

const refusal = async (operation: Unread) => refusalOf(await read(operation));

const ARM = {
  ...DEFAULT_ARM_SETTINGS,
  newRelationsTypes: [...DEFAULT_ARM_SETTINGS.newRelationsTypes],
  newReverseRelationsTypes: [...DEFAULT_ARM_SETTINGS.newReverseRelationsTypes],
  hiddenRelationsTypes: [...DEFAULT_ARM_SETTINGS.hiddenRelationsTypes],
};

const APPEARANCE = { ...DEFAULT_APPEARANCE_DEFAULTS, fillColours: {}, figures: {} };

describe('the inverse of an edit of one object', () => {
  const actor = concept('actor');
  const PROPERTIES = [
    { key: 'b', value: '1' },
    { key: 'C', value: '2' },
    { key: 'b', value: '3' },
  ];
  /** Each edit, with its inverse but for the version that it expects. */
  const EDITS: readonly (readonly [Unread, Unread & { readonly restore?: true }])[] = [
    [
      { type: 'rename', target: actor, name: 'New' },
      { type: 'rename', target: actor, name: 'Actor' },
    ],
    [
      { type: 'rename', target: folder('sub'), name: 'New' },
      { type: 'rename', target: folder('sub'), name: 'Sub' },
    ],
    [
      { type: 'setDocumentation', target: actor, documentation: 'New' },
      { type: 'setDocumentation', target: actor, documentation: 'Documented' },
    ],
    [
      { type: 'setContent', target: component('note'), content: 'New' },
      { type: 'setContent', target: component('note'), content: 'Noted' },
    ],
    [
      { type: 'setPurpose', purpose: 'New' },
      { type: 'setPurpose', purpose: 'Purposeful' },
    ],
    [
      { type: 'setAccessType', target: concept('access'), accessType: 'readWrite' },
      { type: 'setAccessType', target: concept('access'), accessType: 'read' },
    ],
    [
      { type: 'setDirected', target: concept('association'), directed: false },
      { type: 'setDirected', target: concept('association'), directed: true },
    ],
    [
      { type: 'setStrength', target: concept('influence'), strength: '--' },
      { type: 'setStrength', target: concept('influence'), strength: '+' },
    ],
    [
      { type: 'setJunctionType', target: concept('junction'), junctionType: 'and' },
      { type: 'setJunctionType', target: concept('junction'), junctionType: 'or' },
    ],
    [
      { type: 'setSpecialization', target: actor, profile: 'partner' },
      { type: 'setSpecialization', target: actor, profile: 'customer', restore: true },
    ],
    [
      { type: 'setViewpoint', target: view('main'), viewpoint: '' },
      { type: 'setViewpoint', target: view('main'), viewpoint: 'organization', restore: true },
    ],
    [
      { type: 'setConnectionRouter', target: view('main'), connectionRouterType: 0 },
      { type: 'setConnectionRouter', target: view('main'), connectionRouterType: 2 },
    ],
    [
      {
        type: 'setArmSettings',
        settings: { ...ARM, createRelationWhenMovingElement: false },
      },
      { type: 'setArmSettings', settings: ARM },
    ],
    [
      { type: 'addProperty', target: actor, key: 'c', value: '4' },
      { type: 'removeProperty', target: actor, index: 3 },
    ],
    [
      { type: 'addProperty', target: actor, index: 1, key: 'c', value: '4' },
      { type: 'removeProperty', target: actor, index: 1 },
    ],
    [
      { type: 'setProperty', target: actor, index: 1, key: 'c' },
      { type: 'setProperty', target: actor, index: 1, key: 'C', value: '2' },
    ],
    [
      { type: 'setProperty', target: actor, index: 1, value: '4' },
      { type: 'setProperty', target: actor, index: 1, key: 'C', value: '2' },
    ],
    [
      { type: 'removeProperty', target: actor, index: 1 },
      { type: 'addProperty', target: actor, index: 1, key: 'C', value: '2' },
    ],
    [
      { type: 'moveProperty', target: actor, from: 0, to: 2 },
      { type: 'moveProperty', target: actor, from: 2, to: 0 },
    ],
    [
      { type: 'sortProperties', target: actor },
      { type: 'setProperties', target: actor, properties: PROPERTIES },
    ],
    [
      { type: 'setProperties', target: actor, properties: [] },
      { type: 'setProperties', target: actor, properties: PROPERTIES },
    ],
    [
      {
        type: 'setFormat',
        target: component('actor-figure'),
        formats: { fillColor: '#445566', figure: 1 },
      },
      {
        type: 'setFormat',
        target: component('actor-figure'),
        formats: { fillColor: '#112233', figure: 0 },
        restore: true,
      },
    ],
    // The second connection that ends at the note keeps its place there.
    [
      { type: 'setFormat', target: component('second-line'), formats: { lineWidth: 2 } },
      {
        type: 'setFormat',
        target: component('second-line'),
        formats: { lineWidth: 1 },
        restore: true,
      },
    ],
    [
      { type: 'setLabelExpression', target: component('actor-figure'), expression: '' },
      { type: 'setLabelExpression', target: component('actor-figure'), expression: '${name}' },
    ],
    [
      {
        type: 'setAppearanceDefaults',
        defaults: { ...APPEARANCE, elementLineColour: '#112233' },
      },
      { type: 'setAppearanceDefaults', defaults: APPEARANCE },
    ],
  ];

  it.each(EDITS)('sets it back to its version: %j', async (operation, inverse) => {
    const target = targetOf(operation);
    const before = await versionOf(target);
    const edited = await operate(app, { ...operation, expected: before });
    expect(edited.statusCode, edited.body).toBe(200);
    const result = edited.json<OperationResult>();
    const after = await versionOf(target);
    expect(after).not.toBe(before);
    expect(result).toMatchObject({ changed: true, versions: [{ target, version: after }] });
    expect(result.inverse).toEqual({ ...inverse, expected: after });

    const undone = await operate(app, result.inverse);
    expect(undone.statusCode, undone.body).toBe(200);
    expect(await versionOf(target)).toBe(before);
  });

  // Each part of the editor takes the client from its context, which in a compound is the overlay
  // (ADR-0014): a part that read the storage would meet the version from before the first edit.
  it.each(EDITS)('meets what the edit left, also within one compound: %j', async (operation) => {
    const target = targetOf(operation);
    const before = await versionOf(target);
    const edit = { ...operation, expected: before };
    const tried = await operate(app, edit, { dryRun: true });
    expect(tried.statusCode, tried.body).toBe(200);
    const { inverse } = tried.json<OperationResult>();
    const response = await operate(app, {
      type: 'compound',
      operations: [edit, inverse as SingleOperation],
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json<OperationResult>().versions).toEqual([{ target, version: before }]);
    expect(await versionOf(target)).toBe(before);
  });

  it.each(
    EDITS.map(([, inverse]) => inverse).filter(
      ({ type }) => type === 'rename' || type.startsWith('set'),
    ),
  )(
    'is the edit itself when it sets what the object has, and nothing changes: %j',
    async (operation) => {
      const target = targetOf(operation);
      const expected = await versionOf(target);
      const response = await operate(app, { ...operation, expected });
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json<OperationResult>()).toMatchObject({
        changed: false,
        versions: [{ target, version: expected }],
        inverse: { ...operation, expected },
      });
      expect(await versionOf(target)).toBe(expected);
    },
  );

  /** The properties of the actor after an edit, which is undone again. */
  async function propertiesAfter(operation: Unread): Promise<unknown> {
    const edited = await operate(app, await read(operation));
    expect(edited.statusCode, edited.body).toBe(200);
    const details = await app.inject({ url: '/api/models/m1/concepts/actor' });
    await operate(app, edited.json<OperationResult>().inverse);
    return details.json<{ properties: unknown }>().properties;
  }

  it('keeps the value of a property that gets another key, and the key of one that gets another value', async () => {
    const [first, , last] = PROPERTIES;
    const set = { type: 'setProperty', target: actor, index: 1 } as const;
    expect(await propertiesAfter({ ...set, key: 'd' })).toEqual([
      first,
      { key: 'd', value: '2' },
      last,
    ]);
    expect(await propertiesAfter({ ...set, value: '4' })).toEqual([
      first,
      { key: 'C', value: '4' },
      last,
    ]);
  });

  it('sorts the keys as Archi does: a small letter with its capital, and equal keys in their order', async () => {
    const [first, second, last] = PROPERTIES;
    expect(await propertiesAfter({ type: 'sortProperties', target: actor })).toEqual([
      first,
      last,
      second,
    ]);
  });

  it('sets a stored value that the format does not take back as its default', async () => {
    const edited = await operate(
      app,
      await read({
        type: 'setFormat',
        target: component('other-figure'),
        formats: { textAlignment: 1 },
      }),
    );
    expect(edited.json<OperationResult>().inverse).toMatchObject({
      type: 'setFormat',
      formats: { textAlignment: 2 },
    });
  });
});

describe('the refusal of an edit of one object', () => {
  const actor = concept('actor');
  const PLAIN = { key: 'k', value: 'v' };
  /** The operations on a list of properties, on an object that has none of its own. */
  const ON_PROPERTIES: readonly Unread[] = [
    { type: 'addProperty', target: component('actor-figure'), ...PLAIN },
    { type: 'setProperty', target: component('actor-figure'), index: 0, ...PLAIN },
    { type: 'removeProperty', target: component('actor-figure'), index: 0 },
    { type: 'moveProperty', target: component('actor-figure'), from: 0, to: 1 },
    { type: 'sortProperties', target: component('actor-figure') },
    { type: 'setProperties', target: component('actor-figure'), properties: [PLAIN] },
  ];

  it.each<[Unread, string]>([
    [
      { type: 'setAccessType', target: actor, accessType: 'read' },
      'concept actor is a BusinessActor, which has no access type',
    ],
    [
      { type: 'setDirected', target: concept('access'), directed: true },
      'concept access is a AccessRelationship, which has no direction',
    ],
    [
      { type: 'setStrength', target: concept('access'), strength: '+' },
      'concept access is a AccessRelationship, which has no strength',
    ],
    [
      { type: 'setJunctionType', target: actor, junctionType: 'or' },
      'concept actor is a BusinessActor, which has no junction type',
    ],
    [
      { type: 'setViewpoint', target: view('sketch'), viewpoint: '' },
      'view sketch is a SketchModel, which has no viewpoint',
    ],
    [
      { type: 'setViewpoint', target: view('sketch'), viewpoint: 'no-such-viewpoint' },
      'view sketch is a SketchModel, which has no viewpoint',
    ],
    [
      { type: 'setSpecialization', target: actor, profile: 'role' },
      'The profile role specializes BusinessRole, not BusinessActor',
    ],
    [
      { type: 'setDocumentation', target: component('actor-figure'), documentation: 'New' },
      'component actor-figure is a DiagramModelArchimateObject, which has no documentation of its own',
    ],
    [
      { type: 'setContent', target: component('group'), content: 'New' },
      'component group is a DiagramModelGroup, which has no text of its own',
    ],
    [
      { type: 'rename', target: component('actor-figure'), name: 'New' },
      'component actor-figure shows a concept, whose name it takes: rename the concept',
    ],
    [
      { type: 'rename', target: component('line'), name: 'New' },
      'component line shows a concept, whose name it takes: rename the concept',
    ],
    [
      { type: 'rename', target: component('reference'), name: 'New' },
      'component reference shows a view, whose name it takes: rename the view',
    ],
    ...ON_PROPERTIES.map((operation): [Unread, string] => [
      operation,
      'component actor-figure is a DiagramModelArchimateObject, which has no properties of its own',
    ]),
    [
      { type: 'setFormat', target: component('junction-figure'), formats: { font: null } },
      'component junction-figure is a DiagramModelArchimateObject of a Junction, which has no font',
    ],
    [
      { type: 'setFormat', target: component('line'), formats: { figure: 1 } },
      'component line is a DiagramModelArchimateConnection of a AssociationRelationship, which has no figure',
    ],
    [
      { type: 'setFormat', target: component('legend'), formats: { textPosition: 1 } },
      'component legend is a legend, which has no textPosition',
    ],
    [
      { type: 'setFormat', target: component('note'), formats: { figure: 1 } },
      'component note is a DiagramModelNote, which has no figure',
    ],
    [
      { type: 'setLabelExpression', target: component('junction-figure'), expression: '' },
      'component junction-figure is a DiagramModelArchimateObject of a Junction, which has no label expression',
    ],
    [
      { type: 'setLabelExpression', target: component('legend'), expression: '' },
      'component legend is a legend, which has no label expression',
    ],
  ])('names what the object is: %j', async (operation, message) => {
    expect(await refusal(operation)).toBe(`400 NotApplicable: ${message}`);
  });

  it.each<[Unread, string]>([
    [{ type: 'rename', target: actor, name: 'a\u0001' }, 'name'],
    [{ type: 'setDocumentation', target: actor, documentation: 'a\u0001' }, 'documentation'],
    [{ type: 'setContent', target: component('note'), content: 'a\u0001' }, 'content'],
    [{ type: 'setPurpose', purpose: 'a\u0001' }, 'purpose'],
    [{ type: 'setStrength', target: concept('influence'), strength: 'a\u0001' }, 'strength'],
    [
      { type: 'setViewpoint', target: view('main'), viewpoint: 'a\u0001', restore: true },
      'viewpoint',
    ],
    [{ type: 'addProperty', target: actor, key: 'a\u0001', value: '' }, 'key'],
    [{ type: 'addProperty', target: actor, key: '', value: 'a\u0001' }, 'value'],
    [{ type: 'setProperty', target: actor, index: 0, key: 'a\u0001' }, 'key'],
    [{ type: 'setProperty', target: actor, index: 0, value: 'a\u0001' }, 'value'],
    [
      { type: 'setProperties', target: actor, properties: [PLAIN, { key: 'a\u0001', value: '' }] },
      'key',
    ],
    [
      { type: 'setProperties', target: actor, properties: [PLAIN, { key: '', value: 'a\u0001' }] },
      'value',
    ],
    [{ type: 'setFormat', target: component('note'), formats: { font: 'a\u0001' } }, 'font'],
    [
      { type: 'setLabelExpression', target: component('note'), expression: 'a\u0001' },
      'label expression',
    ],
  ])('names the text that no file can hold: %j', async (operation, what) => {
    expect(await refusal(operation)).toBe(
      `400 InvalidText: The ${what} holds the character U+0001, which an .archimate file cannot hold`,
    );
  });

  it.each<[Unread, string]>([
    [
      { type: 'addProperty', target: actor, index: 4, ...PLAIN },
      'index 4 lies beyond the list of 4',
    ],
    [
      { type: 'setProperty', target: actor, index: 3, ...PLAIN },
      'index 3 lies beyond the list of 3',
    ],
    [{ type: 'removeProperty', target: actor, index: 3 }, 'index 3 lies beyond the list of 3'],
    [{ type: 'moveProperty', target: actor, from: 3, to: 0 }, 'place 3 lies beyond the list of 3'],
    [{ type: 'moveProperty', target: actor, from: 0, to: 3 }, 'place 3 lies beyond the list of 3'],
  ])('names the place beyond the list: %j', async (operation, place) => {
    expect(await refusal(operation)).toBe(`400 InvalidIndex: The ${place} properties`);
  });

  it.each<[Unread, string]>([
    [
      { type: 'rename', target: folder('business'), name: 'New' },
      '400 FixedFolder: The top-level folder folder business keeps its name',
    ],
    [
      { type: 'setSpecialization', target: actor, profile: 'none' },
      '404 ObjectNotFound: The model has no profile none',
    ],
    [
      { type: 'setSpecialization', target: actor, profile: 'other-actor' },
      '404 ObjectNotFound: The model has no profile other-actor',
    ],
    [
      { type: 'setViewpoint', target: view('main'), viewpoint: 'no-such-viewpoint' },
      '400 UnknownViewpoint: No viewpoint no-such-viewpoint is installed',
    ],
    [
      {
        type: 'setFormat',
        target: component('actor-figure'),
        formats: { imagePath: 'images/none.png' },
      },
      '404 ObjectNotFound: The model has no image images/none.png',
    ],
    [
      { type: 'setFormat', target: component('actor-figure'), formats: { font: 'Arial' } },
      '400 InvalidFormat: "Arial" is not a value of font',
    ],
  ])('says what else is wrong: %j', async (operation, words) => {
    expect(await refusal(operation)).toBe(words);
  });

  it('names an object that the model does not hold, and one that is of another kind', async () => {
    const rename = (target: VersionedTarget) =>
      ({ type: 'rename', target, name: 'New', expected: 'any' }) as Operation;
    expect(await refusalOf(rename(concept('none')))).toBe(
      '404 ObjectNotFound: The model has no concept none',
    );
    expect(await refusalOf(rename(view('actor')))).toBe(
      '404 ObjectNotFound: The model has no view actor',
    );
  });

  it('names the object that changed since it was read, with its version', async () => {
    for (const [target, what] of [
      [actor, 'concept actor'],
      [{ kind: 'model' }, 'the model'],
    ] as const) {
      const response = await operate(app, {
        type: 'rename',
        target,
        name: 'New',
        expected: 'before',
      });
      expect(response.statusCode).toBe(409);
      expect(response.json<OperationErrorResponse>()).toMatchObject({
        code: 'ConflictingChange',
        message: `${what} has changed since it was read`,
        conflicts: [{ target, expected: 'before', version: await versionOf(target) }],
      });
    }
  });

  it('names the change before a text that no file can hold, as the version is compared first', async () => {
    const stale: Operation = { type: 'rename', target: actor, name: 'a\u0001', expected: 'before' };
    expect(await refusalOf(stale)).toBe(
      '409 ConflictingChange: concept actor has changed since it was read',
    );
  });
});
