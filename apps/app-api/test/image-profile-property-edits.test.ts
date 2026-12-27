// What the operations on images, on specializations, and on the properties of several objects
// answer (ADR-0014; #315): the version of every object that they change, the inverse, which leaves
// the model as it was, and each refusal with its words, also those of an undo; and what they store as
// the last change of the model: who made it, when, and with which operation. The other tests of these
// operations say what each stores and how it reads (`image-operations`, `profile-operations`, and
// `property-key-operations`); this one holds what the editor's parts must keep saying, whichever
// module builds the operation, as `one-object-edits.test.ts` does for the edits of one object.

import { loadArchimateFile } from '@webarchi/archimate-io';
import { MAX_IMAGE_BYTES, RDF_TERMS } from '@webarchi/core';
import { imageToTriples, modelIri } from '@webarchi/model-rdf';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  Operation,
  OperationErrorResponse,
  OperationResult,
  SingleOperation,
  Target,
  VersionedTarget,
} from '../src/models/operations-contract.ts';
import {
  BASE_IRI,
  OWNER,
  operate,
  operationsApp,
  storedLastChange,
  targetKey,
  unansweredChanges,
  versionsOfEveryObject,
  type OperationsApp,
} from './operations-app.ts';

const concept = (id: string) => ({ kind: 'concept', id }) as const;
const component = (id: string) => ({ kind: 'component', id }) as const;
const profile = (id: string) => ({ kind: 'profile', id }) as const;
const view = { kind: 'view', id: 'main' } as const;
const theModel = { kind: 'model' } as const;

/**
 * A model with properties of one key on objects of several kinds and among the entries of its
 * metadata, with specializations that hold everything that one can hold, and with features beside
 * them, which each edit has to keep. It also holds what an imported model may and no new edit
 * makes: two specializations with one name, one with an image that the model lacks, and a concept
 * with a specialization of another type.
 */
const MODEL = loadArchimateFile(
  new TextEncoder().encode(`<?xml version="1.0" encoding="UTF-8"?>
<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="Edits" id="model" version="5.0.0">
  <folder name="Business" id="business" type="business">
    <element xsi:type="archimate:BusinessActor" name="Actor" id="actor" profiles="customer partner">
      <documentation>Documented</documentation>
      <property key="b" value="1"/>
      <property key="C" value="2"/>
      <property key="b" value="3"/>
    </element>
    <element xsi:type="archimate:BusinessActor" name="Other" id="other-actor" profiles="customer">
      <property key="" value="blank"/>
      <property key="C"/>
    </element>
    <element xsi:type="archimate:BusinessRole" name="Role" id="role" profiles="imported"/>
  </folder>
  <folder name="Views" id="views" type="diagrams">
    <element xsi:type="archimate:ArchimateDiagramModel" name="Main" id="main">
      <child xsi:type="archimate:DiagramObject" id="actor-figure" archimateElement="actor">
        <bounds x="24" y="24" width="120" height="55"/>
      </child>
      <child xsi:type="archimate:Note" id="note">
        <feature name="gradient" value="1"/>
        <content>Noted</content>
        <property key="b" value="note"/>
        <bounds x="500" y="200" width="185" height="80"/>
      </child>
      <child xsi:type="archimate:DiagramModelImage" id="picture" imagePath="images/picture.png">
        <bounds x="24" y="400" width="200" height="200"/>
      </child>
      <property key="b" value="view"/>
    </element>
  </folder>
  <property key="b" value="model"/>
  <metadata>
    <entry key="b" value="An entry"/>
  </metadata>
  <profile name="Customer" id="customer" conceptType="BusinessActor" imagePath="images/customer.png">
    <feature name="first" value="1"/>
    <feature name="second" value="2"/>
  </profile>
  <profile name="Partner" id="partner" conceptType="BusinessActor"/>
  <profile name="Spare" id="spare" conceptType="BusinessRole"/>
  <profile name="Flag" id="flag" conceptType="BusinessRole" specialization="false"/>
  <profile name="Untyped" id="untyped"/>
  <profile name="Imported" id="imported" conceptType="Node" imagePath="images/none.png"/>
  <profile name="Imported" id="imported-too" conceptType="Node"/>
</archimate:model>
`),
).model;

/** Bytes that begin as a PNG file does, by which the editor knows one, and that end as given. */
const png = (...end: number[]) =>
  Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...end]);
const text = (value: string) => new TextEncoder().encode(value);
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

const SVG = text('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="2"/>');
const NEW_SVG = text('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="2"/>');
/** A format that no upload takes and that an imported model may hold. */
const WEBP = text('RIFF    WEBPVP8 ');
const IMAGES = new Map([
  ['images/customer.png', png(1)],
  ['images/picture.png', png(2)],
  ['images/unused.svg', SVG],
  ['images/unused.webp', WEBP],
  // The same bytes twice, as an imported model may hold them.
  ['images/z-copy.png', png(3)],
  ['images/a-copy.png', png(3)],
]);

const M1 = modelIri(BASE_IRI, 'm1');
/** An image of which nothing but the path is stored, which no edit leaves. */
const BROKEN = imageToTriples(M1, 'images/broken.png', png(4)).filter(
  ({ predicate }) => predicate !== RDF_TERMS.imageData,
);

/** The calls to Trilibre, each with what it asks. */
const asked: string[] = [];

/** The time of the requests, which moves on with each that `ok` sends. */
let clock = Date.UTC(2026, 9, 11);

let harness: OperationsApp;
let app: AppInstance;
beforeAll(async () => {
  harness = await operationsApp(
    [
      ['m1', MODEL],
      ['m2', MODEL],
    ],
    {
      images: { m1: IMAGES, m2: new Map([['images/other.png', png(5)]]) },
      stored: BROKEN,
      now: () => new Date(clock),
      beforeCall: async (request) => {
        asked.push(`${request.url} ${await request.text()}`);
      },
    },
  );
  ({ app } = harness);
});
afterAll(() => app.close());

const LAST_CHANGE: readonly string[] = [
  RDF_TERMS.lastChangedBy,
  RDF_TERMS.lastChangedAt,
  RDF_TERMS.lastOperation,
];
const ofModel = () =>
  harness.healthyData
    .stored()
    .map(({ triple }) => triple)
    .filter(({ subject }) => subject === M1 || subject.startsWith(`${M1}/`));

/** Everything that the model holds but its last change, in no order. */
const contents = () =>
  ofModel()
    .filter(({ predicate }) => !LAST_CHANGE.includes(predicate))
    .map((triple) => JSON.stringify(triple))
    .sort();

/** The versions of the objects of the model, as a client reads them. */
type Versions = (target: VersionedTarget) => string;
function versions(): Versions {
  const every = versionsOfEveryObject(harness.healthyData);
  return (target) => {
    const found = every.get(targetKey(target));
    if (found === undefined) {
      throw new Error(`No version of ${JSON.stringify(target)}`);
    }
    return found.version;
  };
}

async function ok(operation: Operation, dryRun = false): Promise<OperationResult> {
  clock += 1000;
  const response = await operate(app, operation, { dryRun });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<OperationResult>();
}

/** The last change that the model holds: that of the signed-in user's request which `ok` sent last. */
const expectLastChange = ({ type }: Operation) => {
  expect(storedLastChange(harness.healthyData)).toEqual({
    by: [OWNER],
    at: [new Date(clock).toISOString()],
    operation: [type],
  });
};

async function refused(operation: Operation): Promise<OperationErrorResponse> {
  const before = contents();
  const response = await operate(app, operation);
  expect(response.statusCode, response.body).toBeGreaterThanOrEqual(400);
  expect(contents()).toEqual(before);
  return response.json<OperationErrorResponse>();
}

/** The words of a refusal: its status, its code, and its message. */
async function refusal(operation: Operation): Promise<string> {
  const { statusCode, code, message } = await refused(operation);
  return `${String(statusCode)} ${code}: ${message}`;
}

/** The lists of properties of the model's objects with the key `b`, by the target. */
const LISTS = {
  model: [{ key: 'b', value: 'model' }],
  view: [{ key: 'b', value: 'view' }],
  actor: [
    { key: 'b', value: '1' },
    { key: 'C', value: '2' },
    { key: 'b', value: '3' },
  ],
  other: [
    { key: '', value: 'blank' },
    { key: 'C', value: '' },
  ],
  note: [{ key: 'b', value: 'note' }],
};

const byTarget = (a: { target: VersionedTarget }, b: { target: VersionedTarget }) =>
  targetKey(a.target).localeCompare(targetKey(b.target));

/** The operation with its objects in the order of their IDs: an inverse has them as they were read. */
function sorted(operation: Operation): Operation {
  switch (operation.type) {
    case 'setPropertyLists':
      return { ...operation, lists: operation.lists.toSorted(byTarget) };
    case 'createProfile':
      return operation.concepts === undefined
        ? operation
        : {
            ...operation,
            concepts: operation.concepts.toSorted((a, b) => a.id.localeCompare(b.id)),
          };
    default:
      return operation;
  }
}

/** An edit at the versions before it, and the inverse at those after it. */
interface Edit {
  readonly name: string;
  readonly operation: (before: Versions) => SingleOperation;
  readonly inverse: (after: Versions) => SingleOperation;
}

const EDITS: readonly Edit[] = [
  {
    name: 'a new image',
    operation: () => ({ type: 'addImage', path: 'images/new.png', data: base64(png(9)) }),
    inverse: () => ({ type: 'deleteImage', path: 'images/new.png' }),
  },
  {
    name: 'a new SVG image',
    operation: () => ({ type: 'addImage', path: 'images/new.svg', data: base64(NEW_SVG) }),
    inverse: () => ({ type: 'deleteImage', path: 'images/new.svg' }),
  },
  {
    name: 'the bytes of an image of another model',
    operation: () => ({ type: 'addImage', path: 'images/new.png', data: base64(png(5)) }),
    inverse: () => ({ type: 'deleteImage', path: 'images/new.png' }),
  },
  {
    name: 'the delete of an SVG image',
    operation: () => ({ type: 'deleteImage', path: 'images/unused.svg' }),
    inverse: () => ({
      type: 'addImage',
      path: 'images/unused.svg',
      data: base64(SVG),
      restore: true,
    }),
  },
  {
    name: 'the delete of an image that no upload takes',
    operation: () => ({ type: 'deleteImage', path: 'images/unused.webp' }),
    inverse: () => ({
      type: 'addImage',
      path: 'images/unused.webp',
      data: base64(WEBP),
      restore: true,
    }),
  },
  {
    name: 'a new specialization',
    operation: () => ({
      type: 'createProfile',
      id: 'new',
      name: 'New',
      conceptType: 'BusinessActor',
    }),
    inverse: (after) => ({
      type: 'deleteProfile',
      target: profile('new'),
      expected: after(profile('new')),
    }),
  },
  {
    name: 'a new specialization with everything that one can hold, given to two concepts',
    operation: (before) => ({
      type: 'createProfile',
      id: 'new',
      name: 'New',
      conceptType: 'BusinessActor',
      imagePath: 'images/customer.png',
      specialization: false,
      features: [
        { name: 'first', value: '1' },
        { name: 'second', value: '2' },
      ],
      position: 7,
      concepts: ['actor', 'other-actor'].map((id) => ({ id, expected: before(concept(id)) })),
    }),
    inverse: (after) => ({
      type: 'deleteProfile',
      target: profile('new'),
      expected: after(profile('new')),
    }),
  },
  {
    name: 'another name, type, and image of a specialization',
    operation: (before) => ({
      type: 'setProfile',
      target: profile('spare'),
      name: 'Other',
      conceptType: 'BusinessActor',
      imagePath: 'images/customer.png',
      expected: before(profile('spare')),
    }),
    inverse: (after) => ({
      type: 'setProfile',
      target: profile('spare'),
      name: 'Spare',
      conceptType: 'BusinessRole',
      imagePath: null,
      expected: after(profile('spare')),
      restore: true,
    }),
  },
  {
    name: 'a specialization without its image',
    operation: (before) => ({
      type: 'setProfile',
      target: profile('customer'),
      imagePath: null,
      expected: before(profile('customer')),
    }),
    inverse: (after) => ({
      type: 'setProfile',
      target: profile('customer'),
      imagePath: 'images/customer.png',
      expected: after(profile('customer')),
      restore: true,
    }),
  },
  {
    name: 'a type for a specialization that has none',
    operation: (before) => ({
      type: 'setProfile',
      target: profile('untyped'),
      conceptType: 'Node',
      expected: before(profile('untyped')),
    }),
    inverse: (after) => ({
      type: 'setProfile',
      target: profile('untyped'),
      conceptType: '',
      expected: after(profile('untyped')),
      restore: true,
    }),
  },
  {
    name: 'the delete of a specialization that two concepts have',
    operation: (before) => ({
      type: 'deleteProfile',
      target: profile('customer'),
      expected: before(profile('customer')),
    }),
    inverse: (after) => ({
      type: 'createProfile',
      id: 'customer',
      name: 'Customer',
      conceptType: 'BusinessActor',
      imagePath: 'images/customer.png',
      features: [
        { name: 'first', value: '1' },
        { name: 'second', value: '2' },
      ],
      position: 0,
      restore: true,
      concepts: ['actor', 'other-actor'].map((id) => ({ id, expected: after(concept(id)) })),
    }),
  },
  {
    name: "the delete of a profile that is no specialization, by Archi's flag",
    operation: (before) => ({
      type: 'deleteProfile',
      target: profile('flag'),
      expected: before(profile('flag')),
    }),
    inverse: () => ({
      type: 'createProfile',
      id: 'flag',
      name: 'Flag',
      conceptType: 'BusinessRole',
      specialization: false,
      position: 3,
      restore: true,
    }),
  },
  {
    name: 'the delete of an imported specialization, which its concept could not be given anew',
    operation: (before) => ({
      type: 'deleteProfile',
      target: profile('imported'),
      expected: before(profile('imported')),
    }),
    inverse: (after) => ({
      type: 'createProfile',
      id: 'imported',
      name: 'Imported',
      conceptType: 'Node',
      imagePath: 'images/none.png',
      position: 5,
      restore: true,
      concepts: [{ id: 'role', expected: after(concept('role')) }],
    }),
  },
  {
    name: 'another name of a specialization with an image that the model lacks',
    operation: (before) => ({
      type: 'setProfile',
      target: profile('imported'),
      name: 'New',
      expected: before(profile('imported')),
    }),
    inverse: (after) => ({
      type: 'setProfile',
      target: profile('imported'),
      name: 'Imported',
      expected: after(profile('imported')),
      restore: true,
    }),
  },
  {
    name: 'an image for a specialization with the name of another one',
    operation: (before) => ({
      type: 'setProfile',
      target: profile('imported-too'),
      imagePath: 'images/customer.png',
      expected: before(profile('imported-too')),
    }),
    inverse: (after) => ({
      type: 'setProfile',
      target: profile('imported-too'),
      imagePath: null,
      expected: after(profile('imported-too')),
      restore: true,
    }),
  },
  {
    name: 'a key that is renamed and one that is deleted, in objects of several kinds',
    operation: () => ({
      type: 'changePropertyKeys',
      renames: [{ key: 'b', newKey: 'z' }],
      deletes: ['C'],
    }),
    inverse: (after) => ({
      type: 'setPropertyLists',
      lists: [
        { target: theModel, properties: LISTS.model, expected: after(theModel) },
        { target: view, properties: LISTS.view, expected: after(view) },
        { target: concept('actor'), properties: LISTS.actor, expected: after(concept('actor')) },
        {
          target: concept('other-actor'),
          properties: LISTS.other,
          expected: after(concept('other-actor')),
        },
        {
          target: component('note'),
          properties: LISTS.note,
          expected: after(component('note')),
        },
      ],
    }),
  },
  {
    name: 'a name for the empty key',
    operation: () => ({
      type: 'changePropertyKeys',
      renames: [{ key: '', newKey: 'named' }],
      deletes: [],
    }),
    inverse: (after) => ({
      type: 'setPropertyLists',
      lists: [
        {
          target: concept('other-actor'),
          properties: LISTS.other,
          expected: after(concept('other-actor')),
        },
      ],
    }),
  },
  {
    name: 'other properties of several objects',
    operation: (before) => ({
      type: 'setPropertyLists',
      lists: [
        {
          target: concept('actor'),
          properties: [
            { key: 'x', value: '1' },
            { key: 'b', value: '1' },
          ],
          expected: before(concept('actor')),
        },
        {
          target: concept('role'),
          properties: [{ key: 'b', value: 'role' }],
          expected: before(concept('role')),
        },
        { target: theModel, properties: [], expected: before(theModel) },
      ],
    }),
    inverse: (after) => ({
      type: 'setPropertyLists',
      lists: [
        { target: concept('actor'), properties: LISTS.actor, expected: after(concept('actor')) },
        { target: concept('role'), properties: [], expected: after(concept('role')) },
        { target: theModel, properties: LISTS.model, expected: after(theModel) },
      ],
    }),
  },
];

describe('the inverse of an edit of images, specializations, or property lists', () => {
  it.each(EDITS)('leaves the model as it was: $name', async ({ operation, inverse }) => {
    const before = { contents: contents(), every: versionsOfEveryObject(harness.healthyData) };
    const edit = operation(versions());
    const result = await ok(edit);
    expect(result).toMatchObject({ changed: true, lastChange: { operation: edit.type } });
    expect(contents()).not.toEqual(before.contents);
    expectLastChange(edit);
    const after = versionsOfEveryObject(harness.healthyData);
    expect(unansweredChanges(before.every, after, edit, result)).toEqual([]);
    expect(sorted(result.inverse)).toEqual(sorted(inverse(versions())));

    expect((await ok(result.inverse)).changed).toBe(true);
    expect(contents()).toEqual(before.contents);
    expectLastChange(result.inverse);
  });

  // Each part of the editor takes the client from its context, which in a compound is the overlay
  // (ADR-0014): a part that read the storage would meet the model from before the first edit.
  it.each(EDITS)('meets what the edit left within one compound: $name', async ({ operation }) => {
    const before = contents();
    const edit = operation(versions());
    const { inverse } = await ok(edit, true);
    const result = await ok({
      type: 'compound',
      operations: [edit, inverse as SingleOperation],
    });
    expect(result.changed).toBe(true);
    expect(contents()).toEqual(before);
  });

  it('answers the versions that a concept had when the operation expects none of it', async () => {
    const before = versions();
    const operation = {
      type: 'deleteProfile',
      target: profile('customer'),
      expected: before(profile('customer')),
    } as const;
    const { versions: deleted, inverse } = await ok(operation);
    const after = versions();
    expect(deleted.toSorted(byTarget)).toEqual(
      ['actor', 'other-actor'].map((id) => ({
        target: concept(id),
        version: after(concept(id)),
        previous: before(concept(id)),
      })),
    );
    // The inverse expects the versions that it gives the specialization back to.
    const { versions: restored } = await ok(inverse);
    expect(restored.toSorted(byTarget)).toEqual(
      [concept('actor'), concept('other-actor'), profile('customer')].map((target) => ({
        target,
        version: before(target),
      })),
    );
  });
});

describe('an edit of images, specializations, or property lists that changes nothing', () => {
  /**
   * What an edit that changes nothing answers, and what a dry run of it asks of Trilibre. The dry
   * run comes second: the first request of a user looks up the user and the user's roles, which
   * are kept from then on.
   */
  async function nothing(operation: Operation): Promise<{
    readonly answer: Partial<OperationResult>;
    readonly calls: readonly string[];
  }> {
    const before = contents();
    expect((await ok(operation)).changed).toBe(false);
    expect(contents()).toEqual(before);
    asked.length = 0;
    const answer = await ok(operation, true);
    return { answer, calls: [...asked] };
  }

  it('answers the first path of the bytes that the model holds, and the edit as its inverse', async () => {
    const add: Operation = { type: 'addImage', path: 'images/new.png', data: base64(png(3)) };
    expect((await nothing(add)).answer).toMatchObject({
      changed: false,
      versions: [],
      inverse: add,
      image: 'images/a-copy.png',
    });
  });

  it('asks only for the model when no key changes, and for the properties with a key that none has', async () => {
    const same: Operation = {
      type: 'changePropertyKeys',
      renames: [{ key: 'b', newKey: 'b' }],
      deletes: [],
    };
    const absent: Operation = { ...same, renames: [], deletes: ['absent'] };
    const answer = {
      changed: false,
      versions: [],
      inverse: { type: 'changePropertyKeys', renames: [], deletes: [] },
    };
    const none = await nothing(same);
    const search = await nothing(absent);
    expect([none.answer, search.answer]).toMatchObject([answer, answer]);
    const ofTheModel = `/triples?subjectType=uri&subjectValue=${encodeURIComponent(M1)}&`;
    expect(none.calls).toEqual([expect.stringContaining(ofTheModel)]);
    expect(search.calls).toEqual([
      expect.stringContaining(ofTheModel),
      expect.stringMatching(/\/triples\/subjects\/search .*"absent"/),
    ]);
  });

  it('keeps the versions of the lists that it sets as they are', async () => {
    const at = versions();
    const lists = [
      { target: concept('actor'), properties: LISTS.actor, expected: at(concept('actor')) },
      { target: component('note'), properties: LISTS.note, expected: at(component('note')) },
    ];
    expect((await nothing({ type: 'setPropertyLists', lists })).answer).toMatchObject({
      changed: false,
      versions: lists.map(({ target, expected }) => ({ target, version: expected })),
      inverse: { type: 'setPropertyLists', lists },
    });
  });

  it('keeps the version of a specialization that keeps its values, also its type while concepts have it', async () => {
    const target = profile('customer');
    const expected = versions()(target);
    const values = {
      name: 'Customer',
      conceptType: 'BusinessActor',
      imagePath: 'images/customer.png',
    };
    const set: Operation = { type: 'setProfile', target, ...values, expected };
    expect((await nothing(set)).answer).toMatchObject({
      changed: false,
      versions: [{ target, version: expected }],
      inverse: { ...set, restore: true },
    });
  });
});

describe('a change of property keys', () => {
  it('reads the objects with a changed key only, also for the empty key, for which it finds every property', async () => {
    asked.length = 0;
    const { versions: changed } = await ok(
      { type: 'changePropertyKeys', renames: [{ key: '', newKey: 'named' }], deletes: [] },
      true,
    );
    expect(changed.map(({ target }) => target)).toEqual([concept('other-actor')]);
    const reads = (id: string) => asked.some((call) => call.includes(`"${M1}/concept/${id}"`));
    expect([reads('other-actor'), reads('actor')]).toEqual([true, false]);
  });

  it('leaves out an object whose only key is renamed to itself', async () => {
    const { versions: changed, inverse } = await ok(
      { type: 'changePropertyKeys', renames: [{ key: 'b', newKey: 'b' }], deletes: ['C'] },
      true,
    );
    const both = [concept('actor'), concept('other-actor')];
    expect(changed.toSorted(byTarget).map(({ target }) => target)).toEqual(both);
    expect(inverse).toMatchObject({ lists: [{}, {}] });
  });
});

describe('the refusal of an edit of images', () => {
  const add = (path: string, bytes: Uint8Array, more: { restore?: boolean } = {}): Operation => ({
    type: 'addImage',
    path,
    data: base64(bytes),
    ...more,
  });

  it.each<[string, Operation, string]>([
    [
      'no base64',
      { type: 'addImage', path: 'images/new.png', data: 'not base64!' },
      '400 UnsupportedImage: The image data is not base64',
    ],
    [
      'no image',
      add('images/new.png', text('<html/>')),
      '400 UnsupportedImage: Not a supported image file: a PNG, JPEG, GIF, BMP, TIFF, ICO, or SVG file is',
    ],
    [
      'a path that no file can hold',
      add('images/a\u0001.png', png(9)),
      '400 InvalidText: The image path holds the character U+0001, which an .archimate file cannot hold',
    ],
    [
      'a path that no file can hold, for a restore',
      add('images/a\u0001.png', png(9), { restore: true }),
      '400 InvalidText: The image path holds the character U+0001, which an .archimate file cannot hold',
    ],
    [
      'a path that another image has',
      add('images/picture.png', png(9)),
      '409 ObjectExists: The model holds another image under images/picture.png',
    ],
    [
      'a path that the same image has, for a restore',
      add('images/picture.png', png(2), { restore: true }),
      '409 ObjectExists: The model holds another image under images/picture.png',
    ],
    [
      'the delete of an image that the model does not hold',
      { type: 'deleteImage', path: 'images/none.png' },
      '404 ObjectNotFound: The model has no image images/none.png',
    ],
    [
      'the delete of an image that an object shows',
      { type: 'deleteImage', path: 'images/picture.png' },
      '400 ImageInUse: The image images/picture.png is shown by the object picture',
    ],
    [
      'the delete of the image of a specialization',
      { type: 'deleteImage', path: 'images/customer.png' },
      '400 ImageInUse: The image images/customer.png is shown by the object customer',
    ],
    [
      'the delete of an image without bytes, which could not be undone',
      { type: 'deleteImage', path: 'images/broken.png' },
      '500 StoredModelInvalid: The stored image images/broken.png has no readable bytes',
    ],
  ])('says what is wrong: %s', async (_, operation, words) => {
    expect(await refusal(operation)).toBe(words);
  });

  it('says how large the image is and how large one may be, also for a restore', async () => {
    const large = new Uint8Array(MAX_IMAGE_BYTES + 1);
    large.set(png());
    expect(await refusal(add('images/new.png', large, { restore: true }))).toBe(
      `413 ImageTooLarge: The image has ${String(MAX_IMAGE_BYTES + 1)} bytes; at most ${String(MAX_IMAGE_BYTES)} can be stored`,
    );
  });
});

describe('the refusal of an edit of specializations', () => {
  const NAME =
    '400 InvalidName: A specialization of BusinessActor needs a name that is not blank and that no other one has';
  const NO_IMAGE =
    '400 NotApplicable: A specialization of Junction has no image: only those of elements other than a Junction have one';
  const NO_TYPE =
    '400 UnknownType: Folder is no element or relationship type that a specialization can restrict to';
  const cannotHold = (what: string) =>
    `400 InvalidText: The ${what} holds the character U+0001, which an .archimate file cannot hold`;

  type Values = Partial<Omit<Extract<Operation, { type: 'createProfile' }>, 'type'>>;
  it.each<[string, Values, string]>([
    ['a blank name', { name: ' ' }, NAME],
    ['the name of another one', { name: 'customer' }, NAME],
    ['no concept type', { conceptType: 'Folder' }, NO_TYPE],
    ['an image of a Junction', { conceptType: 'Junction', imagePath: 'images/x.png' }, NO_IMAGE],
    [
      'an image that the model does not hold',
      { imagePath: 'images/none.png' },
      '404 ObjectNotFound: The model has no image images/none.png',
    ],
    [
      'an ID that is taken',
      { id: 'actor' },
      '409 ObjectExists: The model has an object actor already',
    ],
    [
      'a place that is taken',
      { position: 2 },
      '400 InvalidIndex: Another specialization has the place 2',
    ],
    ['a name that no file can hold', { name: 'a\u0001' }, cannotHold('name')],
    [
      'a name that no file can hold, for a restore',
      { name: 'a\u0001', restore: true },
      cannotHold('name'),
    ],
    [
      'a concept type that no file can hold',
      { conceptType: 'a\u0001', restore: true },
      cannotHold('concept type'),
    ],
    [
      'an image path that no file can hold',
      { imagePath: 'a\u0001', restore: true },
      cannotHold('image path'),
    ],
    [
      'a feature whose name no file can hold',
      { features: [{ name: 'a\u0001', value: '' }], restore: true },
      cannotHold('feature name'),
    ],
    [
      'a feature whose value no file can hold',
      { features: [{ name: '', value: 'a\u0001' }], restore: true },
      cannotHold('feature value'),
    ],
    [
      'a concept that the model does not hold',
      { concepts: [{ id: 'none', expected: 'any' }] },
      '404 ObjectNotFound: The model has no concept none',
    ],
    [
      'a concept of another type',
      { concepts: [{ id: 'role', expected: 'any' }] },
      '400 NotApplicable: The concept role is a BusinessRole, not a BusinessActor',
    ],
  ])('says what is wrong with a new one: %s', async (_, values, words) => {
    expect(
      await refusal({
        type: 'createProfile',
        id: 'new',
        name: 'New',
        conceptType: 'BusinessActor',
        ...values,
      }),
    ).toBe(words);
  });

  type Changes = Partial<Omit<Extract<Operation, { type: 'setProfile' }>, 'type' | 'target'>>;
  it.each<[string, string, Changes, string]>([
    ['a blank name', 'partner', { name: '' }, NAME],
    ['the name of another one', 'partner', { name: 'Customer' }, NAME],
    [
      'the type of another one with its name',
      'spare',
      { name: 'partner', conceptType: 'BusinessActor' },
      NAME,
    ],
    ['no concept type', 'spare', { conceptType: 'Folder' }, NO_TYPE],
    [
      'an image of a Junction',
      'spare',
      { conceptType: 'Junction', imagePath: 'images/customer.png' },
      NO_IMAGE,
    ],
    [
      'an image that the model does not hold',
      'spare',
      { imagePath: 'images/none.png' },
      '404 ObjectNotFound: The model has no image images/none.png',
    ],
    [
      'another type of one that concepts have',
      'customer',
      { conceptType: 'BusinessRole' },
      '400 ProfileInUse: 2 concepts have profile customer, so its concept type stays',
    ],
    ['a name that no file can hold', 'spare', { name: 'a\u0001' }, cannotHold('name')],
    [
      'a name that no file can hold, for a restore',
      'spare',
      { name: 'a\u0001', restore: true },
      cannotHold('name'),
    ],
    [
      'a concept type that no file can hold',
      'spare',
      { conceptType: 'a\u0001', restore: true },
      cannotHold('concept type'),
    ],
    [
      'an image path that no file can hold',
      'spare',
      { imagePath: 'a\u0001', restore: true },
      cannotHold('image path'),
    ],
  ])('says what is wrong with a change: %s', async (_, id, changes, words) => {
    const target = profile(id);
    const expected = versions()(target);
    expect(await refusal({ type: 'setProfile', target, ...changes, expected })).toBe(words);
  });

  it('names a specialization that changed since it was read, with its version', async () => {
    const target = profile('customer');
    for (const operation of [
      { type: 'setProfile', target, name: 'New', expected: 'before' },
      { type: 'deleteProfile', target, expected: 'before' },
    ] as const) {
      expect(await refused(operation)).toMatchObject({
        statusCode: 409,
        code: 'ConflictingChange',
        message: 'profile customer has changed since it was read',
        conflicts: [{ target, expected: 'before', version: versions()(target) }],
      });
    }
  });

  it('names every concept that changed since it was read, and those only', async () => {
    const at = versions();
    const conflict = (id: string) => ({
      target: concept(id),
      expected: 'before',
      version: at(concept(id)),
    });
    const create = (concepts: { id: string; expected: string }[]): Operation => ({
      type: 'createProfile',
      id: 'new',
      name: 'New',
      conceptType: 'BusinessActor',
      concepts,
    });
    const stale = (id: string) => ({ id, expected: 'before' });
    expect(await refused(create([stale('actor'), stale('other-actor')]))).toMatchObject({
      statusCode: 409,
      code: 'ConflictingChange',
      message: 'A concept has changed since it was read',
      conflicts: [conflict('actor'), conflict('other-actor')],
    });
    const { conflicts } = await refused(
      create([stale('actor'), { id: 'other-actor', expected: at(concept('other-actor')) }]),
    );
    expect(conflicts).toEqual([conflict('actor')]);
  });
});

// A restore skips the rules of a new edit that an imported model may break already, and still asks
// what keeps the model readable (ADR-0014). Here: no second object under an ID, no second
// specialization at a place, and no specialization of another class than its concept has.
describe('the refusal of an undo of an edit of specializations', () => {
  it.each<
    [
      string,
      (at: Versions) => SingleOperation,
      (undo: SingleOperation, at: Versions) => SingleOperation,
      string,
    ]
  >([
    [
      'of a delete, when it is undone already',
      (at) => ({ type: 'deleteProfile', target: profile('spare'), expected: at(profile('spare')) }),
      (undo) => undo,
      '409 ObjectExists: The model has an object spare already',
    ],
    [
      'of a delete, when a new one has the place',
      (at) => ({
        type: 'deleteProfile',
        target: profile('imported-too'),
        expected: at(profile('imported-too')),
      }),
      () => ({ type: 'createProfile', id: 'new', name: 'New', conceptType: 'BusinessActor' }),
      '400 InvalidIndex: Another specialization has the place 6',
    ],
    [
      'of another type, when a concept of that type has it',
      (at) => ({
        type: 'setProfile',
        target: profile('spare'),
        conceptType: 'BusinessActor',
        expected: at(profile('spare')),
      }),
      (_undo, at) => ({
        type: 'setSpecialization',
        target: concept('other-actor'),
        profile: 'spare',
        expected: at(concept('other-actor')),
      }),
      '400 ProfileInUse: 1 concepts have profile spare, so its concept type stays',
    ],
  ])('says what no longer fits: that %s', async (_, edit, meanwhile, words) => {
    const before = contents();
    const undo = (await ok(edit(versions()))).inverse as SingleOperation;
    const { inverse: back } = await ok(meanwhile(undo, versions()));
    expect(undo).toMatchObject({ restore: true });
    expect(await refusal(undo)).toBe(words);
    // It fits again once the edit that came between is undone.
    await ok(back);
    await ok(undo);
    expect(contents()).toEqual(before);
  });
});

describe('the refusal of an edit of property lists', () => {
  const list = (target: Target, properties: { key: string; value: string }[] = []) => ({
    target,
    properties,
    expected: versions()(target),
  });
  const PLAIN = { key: 'k', value: 'v' };

  it.each<[string, () => Operation, string]>([
    [
      'a key that is renamed and deleted',
      () => ({
        type: 'changePropertyKeys',
        renames: [{ key: 'b', newKey: 'x' }],
        deletes: ['b'],
      }),
      '400 NotApplicable: A key is renamed or deleted more than once in one change',
    ],
    [
      'a key that no file can hold',
      () => ({
        type: 'changePropertyKeys',
        renames: [{ key: 'b', newKey: 'a\u0001' }],
        deletes: [],
      }),
      '400 InvalidText: The key holds the character U+0001, which an .archimate file cannot hold',
    ],
    [
      'two lists of one object',
      () => ({
        type: 'setPropertyLists',
        lists: [list(concept('actor')), list(concept('actor'), [PLAIN])],
      }),
      '400 NotApplicable: An object has more than one list of properties',
    ],
    [
      'an object that has none of its own',
      () => ({ type: 'setPropertyLists', lists: [list(component('actor-figure'), [PLAIN])] }),
      '400 NotApplicable: component actor-figure is a DiagramModelArchimateObject, which has no properties of its own',
    ],
    [
      'an object that the model does not hold',
      () => ({
        type: 'setPropertyLists',
        lists: [{ ...list(concept('actor')), target: component('actor') }],
      }),
      '404 ObjectNotFound: The model has no component actor',
    ],
    [
      'a list with a key that no file can hold',
      () => ({
        type: 'setPropertyLists',
        lists: [list(concept('actor'), [PLAIN, { key: 'a\u0001', value: '' }])],
      }),
      '400 InvalidText: The key holds the character U+0001, which an .archimate file cannot hold',
    ],
    [
      'a list with a value that no file can hold',
      () => ({
        type: 'setPropertyLists',
        lists: [list(concept('actor'), [PLAIN, { key: '', value: 'a\u0001' }])],
      }),
      '400 InvalidText: The value holds the character U+0001, which an .archimate file cannot hold',
    ],
  ])('says what is wrong: %s', async (_, operation, words) => {
    expect(await refusal(operation())).toBe(words);
  });

  it('names every object that changed since it was read, and those only', async () => {
    const at = versions();
    const stale = (target: Target) => ({ target, properties: [PLAIN], expected: 'before' });
    expect(
      await refused({
        type: 'setPropertyLists',
        lists: [stale(theModel), list(concept('role'), [PLAIN]), stale(concept('actor'))],
      }),
    ).toMatchObject({
      statusCode: 409,
      code: 'ConflictingChange',
      message: 'An object has changed since it was read',
      conflicts: [theModel, concept('actor')].map((target) => ({
        target,
        expected: 'before',
        version: at(target),
      })),
    });
  });
});
