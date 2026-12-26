// The table of the versions that an operation expects (the editing package's `OWN_VERSIONS_OF`)
// against the operations contract: it decides every operation type and names no other, and every
// `expected` that a type's schema carries, wherever it is, comes back as an expectation of the
// object beside it, and is replaced by the version after the client's own edit of that object. A
// new operation with a version, or a new place for one in an operation, fails here until the table
// knows it: without that, the edit after such an operation would meet the client's own change as a
// conflict.
//
// An operation may also change objects whose versions it does not expect (issue #365). Every type
// that expects no version, and every type that changes objects beyond those it expects, runs here
// on a stored model: each object that it changes is in its answer with the version it had, the
// table follows it, and an edit of it built on a read before the operation is no conflict. A new
// type that expects no version fails here until it has such a run and the table decides it. The
// round trip of every operation (`round-trip.test.ts`) holds the answer of an operation of every
// type to the same, and fails for a type whose operation there changes such objects without a
// decision of the table that follows them. Each holds what its runs change; a type that changes
// such objects only in a case that no run makes is held by the review.
//
// The versions are looked for in a sample filled from each schema. A sample cannot hold every
// form of a schema (a record has no fixed keys, a union is filled with one alternative, and an
// `expected` that may be null is filled with null), so every place where a schema has an
// `expected`, read from the schema itself, must be a place where the sample holds one: an
// `expected` in a form that the sample does not reach fails here, rather than passing unseen.

import { readFileSync } from 'node:fs';

import { loadArchimateFile, serializeArchimateXml } from '@webarchi/archimate-io';
import { createObject, visitModel, type ArchimateModel } from '@webarchi/core';
import { expectations, NO_OBJECT_VERSIONS, OWN_VERSIONS_OF, OwnVersions } from '@webarchi/editing';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import {
  SingleOperation,
  type Operation as ContractOperation,
  type OperationResult,
} from '../src/models/operations-contract.ts';
import {
  changedObjects,
  independentEdit,
  operate,
  operationsApp,
  targetKey,
  unansweredChanges,
  unfollowedChanges,
  versionOf,
  versionsOfEveryObject,
} from './operations-app.ts';

interface Schema {
  readonly type?: string;
  readonly const?: unknown;
  readonly anyOf?: readonly Schema[];
  readonly properties?: Readonly<Record<string, Schema>>;
  readonly items?: Schema;
  readonly minimum?: number;
}

/** An operation as the editing package takes it: the generated client's type of the contract. */
type Operation = Parameters<typeof expectations>[0];

const schemas = SingleOperation.anyOf as unknown as readonly Schema[];

const typeOf = (schema: Schema): string => {
  const type = schema.properties?.type?.const;
  if (typeof type !== 'string') {
    throw new Error('An operation of the contract has no type');
  }
  return type;
};

/**
 * An operation of a schema with everything it can carry: every optional property, two items in
 * every list, the last alternative of a union (an object with an ID rather than the model), and a
 * string of its own for every text, so that each `expected` and each ID is told apart. It is no
 * valid request (the texts match no pattern); it has the form that the table reads.
 */
function sampleOf(schema: Schema, key: string, counter: { next: number }): unknown {
  if ('const' in schema) {
    return schema.const;
  }
  if (schema.anyOf !== undefined) {
    const last = schema.anyOf.at(-1);
    if (last === undefined) {
      throw new Error(`An empty union at ${key}`);
    }
    return sampleOf(last, key, counter);
  }
  switch (schema.type) {
    case 'object':
      // A record or an object of any form (a model's JSON) has no properties to fill: an
      // `expected` in one is caught by the places of the schema, below.
      return Object.fromEntries(
        Object.entries(schema.properties ?? {}).map(([name, property]) => [
          name,
          sampleOf(property, name, counter),
        ]),
      );
    case 'array': {
      if (schema.items === undefined) {
        throw new Error(`A list without items at ${key}`);
      }
      return [sampleOf(schema.items, key, counter), sampleOf(schema.items, key, counter)];
    }
    case 'string':
      counter.next += 1;
      return `${key}-${String(counter.next)}`;
    case 'integer':
    case 'number':
      return schema.minimum ?? 0;
    case 'boolean':
      return true;
    case 'null':
      return null;
    default:
      throw new Error(`A schema at ${key} that this test cannot fill: ${JSON.stringify(schema)}`);
  }
}

type Holder = Readonly<Record<string, unknown>> & { readonly expected: string };

/** Every object of a value that carries an `expected`, at any depth. */
function holdersOf(value: unknown): Holder[] {
  if (Array.isArray(value)) {
    return value.flatMap(holdersOf);
  }
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  const object = value as Record<string, unknown>;
  const below = Object.values(object).flatMap(holdersOf);
  return typeof object.expected === 'string' ? [object as Holder, ...below] : below;
}

/** The places of a value where an object carries an `expected`, the items of a list as one. */
function placesIn(value: unknown, place: string): string[] {
  if (Array.isArray(value)) {
    return [...new Set(value.flatMap((item) => placesIn(item, `${place}[]`)))];
  }
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  const object = value as Record<string, unknown>;
  const below = Object.entries(object).flatMap(([name, property]) =>
    placesIn(property, `${place}.${name}`),
  );
  return typeof object.expected === 'string' ? [`${place}.expected`, ...below] : below;
}

/** The keywords of a schema whose value is data, not a schema. */
const DATA_KEYWORDS = new Set(['const', 'enum', 'default', 'examples', 'required']);

/**
 * The places where a schema has a property `expected`, in every form it can take: every
 * alternative of a union, the values of a record, and whatever other keyword holds a schema. A
 * place that two alternatives share is given twice, as the sample holds one of them only.
 */
function placesOf(schema: unknown, place: string): string[] {
  if (Array.isArray(schema)) {
    return schema.flatMap((each) => placesOf(each, place));
  }
  if (typeof schema !== 'object' || schema === null) {
    return [];
  }
  return Object.entries(schema).flatMap(([keyword, value]) => {
    if (DATA_KEYWORDS.has(keyword)) {
      return [];
    }
    if (keyword === 'properties') {
      return Object.entries(value as Record<string, unknown>).flatMap(([name, property]) => [
        ...(name === 'expected' ? [`${place}.expected`] : []),
        ...placesOf(property, `${place}.${name}`),
      ]);
    }
    if (keyword === 'patternProperties') {
      return Object.values(value as Record<string, unknown>).flatMap((property) =>
        placesOf(property, `${place}.*`),
      );
    }
    if (keyword === 'additionalProperties') {
      return placesOf(value, `${place}.*`);
    }
    return placesOf(value, keyword === 'items' ? `${place}[]` : place);
  });
}

/** A value with the `expected` of every object that carries one as `after` gives it. */
function withVersions(value: unknown, after: (expected: string) => string): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => withVersions(item, after));
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([name, property]) => [
      name,
      name === 'expected' && typeof property === 'string'
        ? after(property)
        : withVersions(property, after),
    ]),
  );
}

/**
 * The object whose version an `expected` is when no `target` stands beside it: a decision per
 * operation type, so that a new one of this form fails here until it is decided.
 */
const WITHOUT_TARGET: Readonly<Record<string, ((holder: Holder) => unknown) | undefined>> = {
  setPurpose: () => ({ kind: 'model' }),
  setArmSettings: () => ({ kind: 'model' }),
  setAppearanceDefaults: () => ({ kind: 'model' }),
  createProfile: (holder) => ({ kind: 'concept', id: holder.id }),
};

/**
 * The types whose `expected` is no version of an object, each with its reason: the table gives
 * them no expectation on purpose.
 */
const NO_OBJECT: Readonly<Record<string, string | undefined>> = {
  replaceModel:
    'It expects the version of the whole content of the model, which no object has and no ' +
    'answer gives.',
};

const cases = schemas.map((schema) => {
  const type = typeOf(schema);
  const sample = sampleOf(schema, type, { next: 0 }) as Operation;
  return { type, schema, sample, holders: holdersOf(sample) };
});

/** The object whose version a holder of a sample expects. */
const targetOf = (type: string, holder: Holder): unknown =>
  'target' in holder ? holder.target : WITHOUT_TARGET[type]?.(holder);

const byExpected = (a: { expected: string }, b: { expected: string }): number =>
  a.expected.localeCompare(b.expected);

describe('the table of the versions that an operation expects', () => {
  it('decides every operation type of the contract', () => {
    const undecided = cases.map(({ type }) => type).filter((type) => !(type in OWN_VERSIONS_OF));
    expect(undecided).toEqual([]);
  });

  it('names no operation type the contract does not have', () => {
    const types = new Set(cases.map(({ type }) => type));
    const unknown = Object.keys(OWN_VERSIONS_OF).filter((type) => !types.has(type));
    expect(unknown).toEqual([]);
  });

  it('is held against samples that carry the versions of the contract', () => {
    // The samples are filled from the schemas: were the contract to change its form so that they
    // carry nothing, the tests below would pass on nothing.
    const counts = Object.fromEntries(cases.map(({ type, holders }) => [type, holders.length]));
    expect(counts).toMatchObject({
      rename: 1,
      setAppearanceDefaults: 1,
      setBounds: 2,
      setConnectionEnds: 4,
      createProfile: 2,
      setPropertyLists: 2,
      replaceModel: 1,
      createElement: 0,
    });
    expect(cases.filter(({ holders }) => holders.length > 0).length).toBeGreaterThan(30);
  });

  it.each(cases)(
    'has a sample of $type that holds every expected version of its schema',
    ({ schema, sample }) => {
      expect(placesIn(sample, '').sort()).toEqual(placesOf(schema, '').sort());
    },
  );

  it('finds an expected version in the forms of a schema that a sample does not hold', () => {
    const versioned = {
      type: 'object',
      properties: { expected: { type: 'string' } },
    };
    const nullable = { anyOf: [{ type: 'string' }, { type: 'null' }] };
    const forms: Readonly<Record<string, Schema>> = {
      record: {
        type: 'object',
        properties: { positions: { type: 'object', patternProperties: { '^.*$': versioned } } },
      } as Schema,
      'first alternative': {
        type: 'object',
        properties: { end: { anyOf: [versioned, { type: 'null' }] } },
      },
      'both alternatives': {
        type: 'object',
        properties: { end: { anyOf: [versioned, versioned] } },
      },
      nullable: { type: 'object', properties: { expected: nullable } },
    };
    for (const [form, schema] of Object.entries(forms)) {
      const sample = sampleOf(schema, form, { next: 0 });
      expect(placesOf(schema, '').length, form).toBeGreaterThan(0);
      expect(placesIn(sample, '').sort(), form).not.toEqual(placesOf(schema, '').sort());
    }
  });

  it.each(cases)(
    'gives an expectation for every expected version of $type',
    ({ type, sample, holders }) => {
      if (NO_OBJECT[type] !== undefined) {
        expect(expectations(sample)).toEqual([]);
        return;
      }
      const wanted = holders.map((holder) => {
        const target = targetOf(type, holder);
        // An `expected` without a target beside it and without a decision above.
        expect(target, `the object of an expected version of ${type}`).toBeDefined();
        return { target, expected: holder.expected, type };
      });
      expect(expectations(sample).sort(byExpected)).toEqual(wanted.sort(byExpected));
    },
  );

  it.each(cases)(
    "replaces every expected version of $type by the one after the client's own edit",
    ({ type, sample, holders }) => {
      // An own rename of every object whose version the sample expects: a rename changes one
      // field that it names, and no operation depends on that, so every type is moved on over it.
      const own = new OwnVersions();
      const after = (expected: string): string => `${expected}-after`;
      for (const holder of holders) {
        const target = (targetOf(type, holder) ?? { kind: 'model' }) as Extract<
          Operation,
          { type: 'rename' }
        >['target'];
        own.record({ type: 'rename', target, name: 'x', expected: holder.expected }, [
          { target, version: after(holder.expected) },
        ]);
      }
      const moved = NO_OBJECT[type] === undefined ? withVersions(sample, after) : sample;
      expect(own.rebase(sample)).toEqual(moved);
    },
  );

  it('gives no object versions only to a type that carries none, or with a reason', () => {
    const table = OWN_VERSIONS_OF as Readonly<Record<string, unknown>>;
    const without = cases
      .filter(({ type }) => table[type] === NO_OBJECT_VERSIONS)
      .filter(({ type, holders }) => holders.length > 0 && NO_OBJECT[type] === undefined)
      .map(({ type }) => type);
    expect(without).toEqual([]);
    // And a reason stands only for a type that has an `expected` and no expectation.
    for (const type of Object.keys(NO_OBJECT)) {
      expect(table[type], type).toBe(NO_OBJECT_VERSIONS);
      expect(cases.find((each) => each.type === type)?.holders.length, type).toBeGreaterThan(0);
    }
  });
});

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
/** The smallest PNG file: one transparent pixel. */
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

// Of Archisurance: an actor and a role, which get properties and the actor a specialization; the
// "Goal and Principle View" with a group; a flow with a connection in a view; and a connection of
// a triggering that is shown in three views, with another object in its view of the element at
// its end's class.
const ACTOR = '1337';
const ROLE = '1368';
const VIEW = '16fe3cf9';
const GROUP = 'ecc8b6ec';
const FLOW = '1778';
const FLOW_CONNECTION = '3757';
const FLOW_CONNECTION_SOURCE = '3732';
const TRIGGERING_CONNECTION = '3798';
const OTHER_END = '3776';
const PROFILE = 'id-profile';

const topFolder = (type: string) =>
  (archisurance.folders.find((folder) => folder.type === type) as { id: string } | undefined)?.id ??
  '';

/** Archisurance with properties "owner" on the actor and the role, and the actor specialized. */
function storedModel(): ArchimateModel {
  const model = structuredClone(archisurance) as ArchimateModel & { profiles: unknown[] };
  model.profiles = [
    createObject('Profile', { id: PROFILE, name: 'Supplier', conceptType: 'BusinessActor' }),
  ];
  visitModel(model, (object) => {
    const values = object as unknown as Record<string, unknown>;
    if (values.id === ACTOR || values.id === ROLE) {
      values.properties = [createObject('Property', { key: 'owner', value: values.id })];
    }
    if (values.id === ACTOR) {
      values.profiles = [PROFILE];
    }
  });
  return model;
}

/**
 * The model as another file holds it, for an import that updates: with the actor renamed, the
 * group moved in its view, and the model's purpose, which an import with `updateAll` takes.
 */
function importedFile(): string {
  const source = structuredClone(storedModel()) as ArchimateModel & { purpose?: string };
  source.purpose = 'Taken from the import';
  visitModel(source, (object) => {
    const values = object as unknown as Record<string, unknown>;
    if (values.id === ACTOR) {
      values.name = 'Renamed by the import';
    }
    if (values.id === GROUP) {
      const bounds = values.bounds as { x: number };
      values.bounds = { ...bounds, x: bounds.x + 40 };
    }
  });
  return Buffer.from(serializeArchimateXml(source)).toString('base64');
}

/**
 * Per type, an operation on the stored model, after what it needs: each that can change objects
 * whose versions it does not expect does so. A type that expects no version needs one here.
 */
const RUNS: Readonly<
  Record<string, ((app: AppInstance) => Promise<ContractOperation>) | undefined>
> = {
  // The types that expect no version.
  restore: async (app) => {
    const deleted = await operate(app, {
      type: 'delete',
      targets: [
        {
          target: { kind: 'concept', id: ACTOR },
          expected: await versionOf(app, { kind: 'concept', id: ACTOR }),
        },
      ],
    });
    return deleted.json<OperationResult>().inverse;
  },
  createElement: () =>
    Promise.resolve({
      type: 'createElement',
      folder: topFolder('business'),
      elementType: 'BusinessActor',
      id: 'id-new',
    }),
  createFolder: () =>
    Promise.resolve({ type: 'createFolder', parent: topFolder('business'), id: 'id-folder' }),
  createView: () =>
    Promise.resolve({
      type: 'createView',
      folder: topFolder('diagrams'),
      viewType: 'ArchimateDiagramModel',
      id: 'id-view',
    }),
  createRelationship: () =>
    Promise.resolve({
      type: 'createRelationship',
      relationshipType: 'AssociationRelationship',
      source: ACTOR,
      target: ROLE,
      id: 'id-association',
    }),
  duplicate: () =>
    Promise.resolve({
      type: 'duplicate',
      targets: [{ target: { kind: 'concept', id: ACTOR } }, { target: { kind: 'view', id: VIEW } }],
    }),
  // A note at a place in the view that another object has, one in the group, and a connection
  // from the group: the view, the group, and the objects beside them keep their versions.
  addComponents: () =>
    Promise.resolve({
      type: 'addComponents',
      components: [
        {
          container: { kind: 'view', id: VIEW },
          position: 0,
          object: {
            eClass: 'DiagramModelNote',
            id: 'id-note',
            bounds: { x: 900, y: 900, width: 120, height: 55 },
          },
        },
        {
          container: { kind: 'component', id: GROUP },
          position: 0,
          object: {
            eClass: 'DiagramModelNote',
            id: 'id-inner-note',
            bounds: { x: 10, y: 10, width: 120, height: 55 },
          },
        },
        {
          container: { kind: 'component', id: GROUP },
          object: {
            eClass: 'DiagramModelConnection',
            id: 'id-connection',
            source: GROUP,
            target: 'id-inner-note',
          },
        },
      ],
    }),
  paste: async (app) => {
    const snapshot = await app.inject({
      method: 'POST',
      url: `/api/models/m1/views/${VIEW}/snapshot`,
      payload: { components: [GROUP] },
    });
    return {
      type: 'paste',
      view: VIEW,
      snapshot: snapshot.json(),
      offset: { x: 10, y: 10 },
      special: 'duplicate',
    };
  },
  generateView: () =>
    Promise.resolve({
      type: 'generateView',
      id: 'id-generated',
      elements: [ACTOR],
      viewpoint: '',
      name: 'Generated',
      allConnections: true,
    }),
  addImage: () => Promise.resolve({ type: 'addImage', path: 'images/a.png', data: PNG }),
  deleteImage: async (app) => {
    await operate(app, { type: 'addImage', path: 'images/a.png', data: PNG });
    return { type: 'deleteImage', path: 'images/a.png' };
  },
  changePropertyKeys: () =>
    Promise.resolve({
      type: 'changePropertyKeys',
      renames: [{ key: 'owner', newKey: 'Owner' }],
      deletes: [],
    }),
  importModel: () =>
    Promise.resolve({ type: 'importModel', file: importedFile(), update: true, updateAll: true }),
  importCsv: () =>
    Promise.resolve({
      type: 'importCsv',
      elements: `"ID","Type","Name","Documentation","Specialization"\r\n"${ROLE}","BusinessRole","Renamed by the CSV","",""\r\n`,
    }),
  // The types that change objects beyond those they expect: the concepts of a deleted
  // specialization, the connections of a turned relationship, and the relationship of a
  // reconnected connection with its other connections, in the same view and in others (here, in
  // the other views that show it).
  deleteProfile: async (app) => {
    const read = await app.inject({ url: `/api/models/m1/versions?ids=${PROFILE}` });
    return {
      type: 'deleteProfile',
      target: { kind: 'profile', id: PROFILE },
      expected: read.json<{ items: { version: string }[] }>().items[0]?.version ?? '',
    };
  },
  invertRelationships: async (app) => ({
    type: 'invertRelationships',
    targets: [
      {
        target: { kind: 'concept', id: FLOW },
        expected: await versionOf(app, { kind: 'concept', id: FLOW }),
      },
    ],
  }),
  reconnect: async (app) => ({
    type: 'reconnect',
    target: { kind: 'component', id: TRIGGERING_CONNECTION },
    expected: await versionOf(app, { kind: 'component', id: TRIGGERING_CONNECTION }),
    end: 'target',
    component: OTHER_END,
  }),
  // A new ID for the actor (issue #372), in the form that restores, which any ID takes: its
  // relationships, the objects that show it, and its folder refer to it.
  changeId: async (app) => ({
    type: 'changeId',
    target: { kind: 'concept', id: ACTOR },
    id: 'id-actor',
    expected: await versionOf(app, { kind: 'concept', id: ACTOR }),
    restore: true,
  }),
};

/** Whether the table follows objects that an operation of the type changes unexpected. */
const answers = (type: string): boolean => {
  const decision = (OWN_VERSIONS_OF as Readonly<Record<string, unknown>>)[type];
  return typeof decision === 'object' && decision !== null && 'answered' in decision;
};

describe('the objects that an operation changes without expecting their versions', () => {
  it('runs every type that expects no version, and the table follows what it changes', () => {
    const without = cases.filter(({ holders }) => holders.length === 0).map(({ type }) => type);
    expect(without.filter((type) => RUNS[type] === undefined)).toEqual([]);
    // A type whose table entry follows such objects has a run that shows them.
    const following = Object.keys(OWN_VERSIONS_OF).filter(answers);
    expect(following.filter((type) => RUNS[type] === undefined)).toEqual([]);
  });

  it.each(Object.keys(RUNS))(
    '%s: its answer gives every object it changes, and an edit after it built on the earlier read is no conflict',
    { timeout: 60_000 },
    async (type) => {
      const { app, healthyData } = await operationsApp([['m1', storedModel()]]);
      const operation = await (RUNS[type] ?? (() => Promise.reject(new Error(type))))(app);
      const before = versionsOfEveryObject(healthyData);
      const response = await operate(app, operation);
      expect(response.statusCode, response.body).toBe(200);
      const answer = response.json<OperationResult>();
      const after = versionsOfEveryObject(healthyData);
      expect(unansweredChanges(before, after, operation, answer)).toEqual([]);

      // The table follows objects that an operation of the type changes without expecting their
      // versions exactly when its run changes some: a type that the table says changes none
      // changes none, and the run of one that it follows shows such objects.
      const sent = operation as Operation;
      const named = new Set(expectations(sent).map(({ target }) => targetKey(target)));
      const changed = changedObjects(before, after);
      const unexpected = changed.filter((key) => !named.has(key));
      expect(unexpected.length > 0, unexpected.join(', ')).toBe(answers(type));

      // Recorded as the client records its own edit, every changed object is followed: an edit
      // that depends on nothing, built on the version before, is moved on to the one after, and
      // the app-api takes it.
      const own = new OwnVersions();
      own.record(sent, answer.versions);
      const edits = changed.map((key) => {
        const { target, version } = before.get(key) ?? { target: { kind: 'model' }, version: '' };
        const edit = own.rebase(independentEdit(target, version));
        expect(edit, key).toEqual(independentEdit(target, after.get(key)?.version ?? ''));
        return edit;
      });
      const concepts = edits.filter(
        (edit) => edit.type === 'rename' && edit.target.kind === 'concept',
      );
      if (concepts.length > 0) {
        const next = await operate(app, {
          type: 'compound',
          operations: concepts,
        } as ContractOperation);
        expect(next.statusCode, next.body).toBe(200);
        // Undone, so that the undo of the operation below meets the state that it left.
        const renamedBack = await operate(app, next.json<OperationResult>().inverse);
        expect(renamedBack.statusCode, renamedBack.body).toBe(200);
      }

      // The undo gives every object that it changes, so that the client follows them, or forgets its
      // own changes of them, and an edit built on a read after the undo is not moved on.
      const undone = versionsOfEveryObject(healthyData);
      const undo = await operate(app, answer.inverse);
      expect(undo.statusCode, undo.body).toBe(200);
      const undoAnswer = undo.json<OperationResult>();
      const back = versionsOfEveryObject(healthyData);
      expect(unansweredChanges(undone, back, answer.inverse, undoAnswer)).toEqual([]);
      own.followStep(answer.inverse as Operation, undoAnswer.versions);
      for (const key of changedObjects(undone, back)) {
        const { target, version } = back.get(key) ?? { target: { kind: 'model' }, version: '' };
        expect(own.rebase(independentEdit(target, version)), key).toEqual(
          independentEdit(target, version),
        );
      }
    },
  );

  it('answers an object that a compound changes twice with the version before the first change', async () => {
    const { app, healthyData } = await operationsApp([['m1', storedModel()]]);
    const actor = { kind: 'concept', id: ACTOR } as const;
    // Two changes of keys, as the Properties Manager may send them: the actor and the role change
    // twice, and the answer gives each with the version that it had before the compound.
    const twice: ContractOperation = {
      type: 'compound',
      operations: [
        { type: 'changePropertyKeys', renames: [{ key: 'owner', newKey: 'Owner' }], deletes: [] },
        {
          type: 'changePropertyKeys',
          renames: [{ key: 'Owner', newKey: 'Responsible' }],
          deletes: [],
        },
      ],
    };
    // A rename that expects the actor's version, and a change of keys that changes it again: the
    // answer gives the actor without an earlier version, as the client expected it.
    const expectedAndNot = async (): Promise<ContractOperation> => ({
      type: 'compound',
      operations: [
        { type: 'rename', target: actor, name: 'Renamed', expected: await versionOf(app, actor) },
        {
          type: 'changePropertyKeys',
          renames: [{ key: 'Responsible', newKey: 'owner' }],
          deletes: [],
        },
      ],
    });
    for (const next of [() => Promise.resolve(twice), expectedAndNot]) {
      const operation = await next();
      const before = versionsOfEveryObject(healthyData);
      const response = await operate(app, operation);
      expect(response.statusCode, response.body).toBe(200);
      const answer = response.json<OperationResult>();
      const after = versionsOfEveryObject(healthyData);
      expect(changedObjects(before, after)).toEqual(
        expect.arrayContaining([`concept:${ACTOR}`, `concept:${ROLE}`]),
      );
      expect(unansweredChanges(before, after, operation, answer)).toEqual([]);
      expect(unfollowedChanges(before, after, operation, answer)).toEqual([]);
    }
  });
});

/** Operates, expecting it to be done, and gives the answer. */
const done = async (app: AppInstance, operation: ContractOperation) => {
  const response = await operate(app, operation);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<OperationResult>();
};

describe('a gesture on a view built before an own change that the view shows only after a read', () => {
  it('meets the conflict after an own turn of its relationship, and a change of its format does not', async () => {
    const { app } = await operationsApp([['m1', storedModel()]]);
    const connection = { kind: 'component', id: FLOW_CONNECTION } as const;
    const flow = { kind: 'concept', id: FLOW } as const;
    const bendpoints = (dx: number) => [
      { startX: 20 + dx, startY: -30, endX: -60, endY: 10 },
      { startX: 80, startY: 20, endX: -10, endY: 40 },
    ];
    await done(app, {
      type: 'setBendpoints',
      changes: [
        {
          target: connection,
          expected: await versionOf(app, connection),
          bendpoints: bendpoints(0),
        },
      ],
    });
    // The view's read, on which the gesture below is made.
    const read = await versionOf(app, connection);
    const own = new OwnVersions();
    const turn: ContractOperation = {
      type: 'invertRelationships',
      targets: [{ target: flow, expected: await versionOf(app, flow) }],
    };
    own.record(turn, (await done(app, turn)).versions);
    expect(await versionOf(app, connection)).not.toBe(read);

    // A bendpoint dragged on the scene before the turn: its offsets are from the ends before it.
    // Moved on, it would be stored against the turned ends; it keeps its version and conflicts.
    const drag: Operation = {
      type: 'setBendpoints',
      changes: [{ target: connection, expected: read, bendpoints: bendpoints(20) }],
    };
    expect(own.rebase(drag)).toEqual(drag);
    expect((await operate(app, drag as ContractOperation)).statusCode).toBe(409);
    // A reconnect of it names its end by the side that the turn swapped: it keeps its version too.
    const reconnect: Operation = {
      type: 'reconnect',
      target: connection,
      expected: read,
      end: 'source',
      component: FLOW_CONNECTION_SOURCE,
    };
    expect(own.rebase(reconnect)).toEqual(reconnect);
    // Its format depends on nothing that the view shows of its ends: moved on, and done.
    const format = own.rebase({
      type: 'setFormat',
      target: connection,
      formats: { lineWidth: 2 },
      expected: read,
    });
    expect(format).toMatchObject({ expected: await versionOf(app, connection) });
    await done(app, format as ContractOperation);
  });

  it('meets the conflict after an own import that moved it, and a change of its format does not', async () => {
    const { app } = await operationsApp([['m1', storedModel()]]);
    const group = { kind: 'component', id: GROUP } as const;
    const read = await versionOf(app, group);
    const own = new OwnVersions();
    const imported: ContractOperation = {
      type: 'importModel',
      file: importedFile(),
      update: true,
      updateAll: false,
    };
    own.record(imported, (await done(app, imported)).versions);
    expect(await versionOf(app, group)).not.toBe(read);

    // The group dragged on the scene before the import: kept at its version, and a conflict.
    const drag: Operation = {
      type: 'setBounds',
      changes: [
        { target: group, expected: read, bounds: { x: 10, y: 10, width: 400, height: 300 } },
      ],
    };
    expect(own.rebase(drag)).toEqual(drag);
    expect((await operate(app, drag as ContractOperation)).statusCode).toBe(409);
    const format = own.rebase({
      type: 'setFormat',
      target: group,
      formats: { lineWidth: 2 },
      expected: read,
    });
    expect(format).toMatchObject({ expected: await versionOf(app, group) });
    await done(app, format as ContractOperation);
  });
});

describe('a gesture on a view right after an undo or a redo that the view shows at once (#566)', () => {
  const component = (id: string) => ({ kind: 'component', id }) as const;
  const inView = { kind: 'view', id: VIEW } as const;
  /** The objects that the group holds, in their order. */
  const IN_GROUP: string[] = [];
  visitModel(archisurance, (object) => {
    const item = object as { id?: string; children?: { id: string }[] };
    if (item.id === GROUP) {
      IN_GROUP.push(...(item.children ?? []).map(({ id }) => id));
    }
  });
  const [CHILD = '', SIBLING = ''] = IN_GROUP;
  const expecting = async (app: AppInstance, id: string) => ({
    target: component(id),
    expected: await versionOf(app, component(id)),
  });
  const bounds = { x: 900, y: 900, width: 120, height: 55 };

  /** The edits that a view shows at once, each with a component that it changes, or takes away. */
  const edits: readonly (readonly [
    string,
    string,
    (app: AppInstance) => Promise<ContractOperation>,
  ])[] = [
    [
      'a move of a group',
      GROUP,
      async (app) => ({
        type: 'setBounds',
        changes: [{ ...(await expecting(app, GROUP)), bounds }],
      }),
    ],
    [
      'a drag out of a group',
      CHILD,
      async (app) => ({
        type: 'reparentComponents',
        moves: [{ ...(await expecting(app, CHILD)), container: inView, bounds }],
      }),
    ],
    [
      'Delete from View (keep children)',
      CHILD,
      async (app) => ({
        type: 'compound',
        operations: [
          {
            type: 'reparentComponents',
            moves: await Promise.all(
              IN_GROUP.map(async (id) => ({
                ...(await expecting(app, id)),
                container: inView,
                bounds,
              })),
            ),
          },
          { type: 'delete', targets: [await expecting(app, GROUP)] },
        ],
      }),
    ],
    [
      'Order ▸',
      SIBLING,
      async (app) => ({
        type: 'reorderComponents',
        changes: await Promise.all(
          [...IN_GROUP]
            .reverse()
            .map(async (id, position) => ({ ...(await expecting(app, id)), position })),
        ),
      }),
    ],
    [
      'Delete from View',
      CHILD,
      async (app) => ({ type: 'delete', targets: [await expecting(app, CHILD)] }),
    ],
    [
      'a bendpoint dragged',
      FLOW_CONNECTION,
      async (app) => ({
        type: 'setBendpoints',
        changes: [
          {
            ...(await expecting(app, FLOW_CONNECTION)),
            bendpoints: [{ startX: 20, startY: -30, endX: -60, endY: 10 }],
          },
        ],
      }),
    ],
    [
      'a reconnect',
      TRIGGERING_CONNECTION,
      async (app) => ({
        type: 'reconnect',
        ...(await expecting(app, TRIGGERING_CONNECTION)),
        end: 'target',
        component: OTHER_END,
      }),
    ],
    [
      'a turn of a relationship',
      FLOW_CONNECTION,
      async (app) => ({
        type: 'invertRelationships',
        targets: [
          {
            target: { kind: 'concept', id: FLOW },
            expected: await versionOf(app, { kind: 'concept', id: FLOW }),
          },
        ],
      }),
    ],
  ];

  it.each(edits)(
    'after %s: it expects what is stored, whichever read it was made on',
    async (_name, id, make) => {
      const { app, healthyData } = await operationsApp([['m1', storedModel()]]);
      const own = new OwnVersions();
      const isObject = id !== FLOW_CONNECTION && id !== TRIGGERING_CONNECTION;
      /** A drag of the object, or of a bendpoint of the connection, on a scene read at a version. */
      const gesture = (expected: string): Operation =>
        isObject
          ? { type: 'setBounds', changes: [{ target: component(id), expected, bounds }] }
          : {
              type: 'setBendpoints',
              changes: [{ target: component(id), expected, bendpoints: [] }],
            };
      /** Its version as stored, or nothing while the view does not have it. */
      const versionNow = () =>
        versionsOfEveryObject(healthyData).get(targetKey(component(id)))?.version;

      const first = await versionOf(app, component(id));
      const edit = await make(app);
      let answer = await done(app, edit);
      own.record(edit as Operation, answer.versions, [id]);
      const seen = new Set([first, versionNow() ?? first]);
      for (const step of ['undo', 'redo', 'undo']) {
        const sent = answer.inverse;
        answer = await done(app, sent);
        own.followStep(sent as Operation, answer.versions, [id]);
        const stored = versionNow();
        if (stored === undefined) {
          continue;
        }
        // Of the reads before the edit, after it, and after the steps, whichever the view shows.
        for (const read of seen) {
          expect(own.rebase(gesture(read)), step).toEqual(gesture(stored));
        }
      }
      // The last undo leaves what was there before the edit, and the app-api takes the gesture.
      expect(versionNow()).toBe(first);
      for (const read of seen) {
        const dry = await operate(app, own.rebase(gesture(read)) as ContractOperation, {
          dryRun: true,
        });
        expect(dry.statusCode, dry.body).toBe(200);
      }
    },
  );
});
