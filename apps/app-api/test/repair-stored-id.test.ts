// The repair of an object stored with an ID that the import refuses (issue #372): a model stored
// before the rule of issue #326 can hold an object with white space in its ID, `.`, `..`, or more
// than 200 characters. The validation of the model names such objects, the operation `changeId`
// gives one a new ID in place, with every reference following, after which its export imports
// again, and its inverse gives the ID back (ADR-0007, "Which IDs an object may have"; ADR-0014).

import { loadArchimateFile } from '@webarchi/archimate-io';
import { visitModel } from '@webarchi/core';
import { encodeIriSegment, modelToTriples, type RdfTriple } from '@webarchi/model-rdf';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  MAX_STORED_ARCHI_ID_LENGTH,
  type Operation,
  type OperationResult,
} from '../src/models/operations-contract.ts';
import type { InvalidIdObject, ValidationResponse } from '../src/models/read-contract.ts';
import {
  BASE_IRI,
  operate,
  operationsApp,
  versionOf,
  type OperationsApp,
} from './operations-app.ts';

/** The placeholders of the IDs that a stored model holds in place of those of today's files. */
const ACTOR = 'ID-OF-THE-ACTOR';
const FOLDER = 'ID-OF-THE-FOLDER';
const OBJECT = 'ID-OF-THE-OBJECT';
const PROFILE = 'ID-OF-THE-PROFILE';
const VIEW = 'ID-OF-THE-VIEW';

/**
 * A model with an actor that has a property and a specialization, in a folder of the user, related
 * to a role, and shown with the role and their relationship in a view: every kind of reference to
 * an object with an ID, a containment included.
 */
const FILE = `<?xml version="1.0" encoding="UTF-8"?>
<archimate:model xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:archimate="http://www.archimatetool.com/archimate" name="Stored" id="stored-model" version="5.0.0">
  <folder name="Business" id="business" type="business">
    <folder name="Kept" id="${FOLDER}">
      <element xsi:type="archimate:BusinessActor" name="Actor" id="${ACTOR}" profiles="${PROFILE}">
        <property key="owner" value="someone"/>
      </element>
    </folder>
    <element xsi:type="archimate:BusinessRole" name="Role" id="role"/>
  </folder>
  <folder name="Relations" id="relations" type="relations">
    <element xsi:type="archimate:AssignmentRelationship" id="assignment" source="${ACTOR}" target="role"/>
  </folder>
  <folder name="Views" id="views" type="diagrams">
    <element xsi:type="archimate:ArchimateDiagramModel" name="View" id="${VIEW}">
      <child xsi:type="archimate:DiagramObject" id="${OBJECT}" archimateElement="${ACTOR}">
        <bounds x="10" y="10" width="120" height="55"/>
        <sourceConnection xsi:type="archimate:Connection" id="connection" source="${OBJECT}" target="role-object" archimateRelationship="assignment"/>
      </child>
      <child xsi:type="archimate:DiagramObject" id="role-object" targetConnections="connection" archimateElement="role">
        <bounds x="200" y="10" width="120" height="55"/>
      </child>
    </element>
  </folder>
  <profile name="Supplier" id="${PROFILE}" conceptType="BusinessActor"/>
</archimate:model>`;

/** The good IDs that a placeholder has where a test gives it no other. */
const GOOD: Readonly<Record<string, string>> = {
  [ACTOR]: 'actor',
  [FOLDER]: 'kept',
  [OBJECT]: 'actor-object',
  [PROFILE]: 'supplier',
  [VIEW]: 'view',
};

/**
 * The triples of the model of `FILE` as an earlier version stored them, with the given IDs: the
 * mapping of today refuses them, so the model is mapped with the placeholders, which are then
 * replaced in the IRIs and in `mdl:archiId`. The escaping in an IRI is unchanged.
 */
function storedTriples(modelId: string, ids: Readonly<Record<string, string>>): RdfTriple[] {
  const all = { ...GOOD, ...ids };
  const { model } = loadArchimateFile(new TextEncoder().encode(FILE));
  const inIri = (iri: string) =>
    Object.entries(all).reduce(
      (value, [placeholder, id]) => value.replaceAll(placeholder, encodeIriSegment(id)),
      iri,
    );
  return modelToTriples(model, { baseIri: BASE_IRI, modelId }).map((triple) => ({
    subject: inIri(triple.subject),
    predicate: triple.predicate,
    object:
      triple.object.termType === 'iri'
        ? { ...triple.object, value: inIri(triple.object.value) }
        : { ...triple.object, value: all[triple.object.value] ?? triple.object.value },
  }));
}

/** The IDs that the import refuses, each with its problem and the ID of the model that holds it. */
const KINDS: readonly (readonly [string, string, InvalidIdObject['problem']])[] = [
  ['.', 'stored-dot', 'DotSegment'],
  ['..', 'stored-dots', 'DotSegment'],
  ['a'.repeat(201), 'stored-long', 'TooLong'],
  ['a b', 'stored-space', 'WhiteSpace'],
  // White space that no file can hold: the inverse of its repair still gives it back.
  ['a\u000Bb', 'stored-vertical-tab', 'WhiteSpace'],
];

/** A model with an object of every kind with an ID that the import refuses. */
const EVERY_KIND = 'stored-every-kind';
const EVERY_KIND_IDS: Readonly<Record<string, string>> = {
  [FOLDER]: '.',
  [OBJECT]: '..',
  [PROFILE]: 'p'.repeat(201),
  [VIEW]: 'the view',
};

/** A model whose actor alone has an ID that the import refuses, for the refusals. */
const REFUSALS = 'stored-refusals';

let context: OperationsApp | undefined;

function app() {
  if (context === undefined) {
    throw new Error('The app was not built; see the beforeAll failure.');
  }
  return context.app;
}

beforeAll(async () => {
  context = await operationsApp([], {
    stored: [
      ...KINDS.flatMap(([id, modelId]) => storedTriples(modelId, { [ACTOR]: id })),
      ...storedTriples(EVERY_KIND, EVERY_KIND_IDS),
      ...storedTriples(REFUSALS, { [ACTOR]: '.' }),
    ],
  });
}, 30_000);

afterAll(async () => {
  await context?.app.close();
});

async function validation(modelId: string): Promise<ValidationResponse> {
  const response = await app().inject({ url: `/api/models/${modelId}/validation` });
  expect(response.statusCode, response.body.slice(0, 300)).toBe(200);
  return response.json<ValidationResponse>();
}

const exportOf = (modelId: string) => app().inject({ url: `/api/models/${modelId}/export` });

/** The IDs of the objects of a class in a model file. */
function idsIn(bytes: Uint8Array, className: string): string[] {
  const ids: string[] = [];
  visitModel(loadArchimateFile(bytes).model, (object) => {
    if (object.eClass === className) {
      ids.push((object as { id: string }).id);
    }
  });
  return ids;
}

async function importAgain(bytes: Buffer) {
  return app().inject({
    method: 'POST',
    url: '/api/models/import',
    headers: { 'content-type': 'application/octet-stream' },
    payload: bytes,
  });
}

/** Holds the export of a model to an earlier one: the same file, or the same refusal. */
async function expectSameExport(
  modelId: string,
  before: Awaited<ReturnType<typeof exportOf>>,
): Promise<void> {
  const now = await exportOf(modelId);
  expect(now.statusCode).toBe(before.statusCode);
  if (before.statusCode === 200) {
    expect(Buffer.compare(now.rawPayload, before.rawPayload)).toBe(0);
  } else {
    expect(now.json<{ code: string }>().code).toBe(before.json<{ code: string }>().code);
  }
}

/** Operates on a model, expecting it to be done, and gives the answer. */
async function done(operation: Operation, modelId: string): Promise<OperationResult> {
  const response = await operate(app(), operation, { modelId });
  expect(response.statusCode, response.body.slice(0, 300)).toBe(200);
  return response.json<OperationResult>();
}

describe('an object stored with an ID that the import refuses', { timeout: 60_000 }, () => {
  it.each(KINDS)(
    'is named by the validation, given a new ID, and given its ID back: %j',
    async (id, modelId, problem) => {
      const named = await validation(modelId);
      expect(named.invalidIds).toEqual([
        {
          kind: 'concept',
          id,
          type: 'BusinessActor',
          name: 'Actor',
          problem,
          version: expect.any(String) as string,
        },
      ]);
      const [object] = named.invalidIds;
      // A validation of some checks only still names it: it is not one of Archi's checks.
      const some = await app().inject({
        url: `/api/models/${modelId}/validation?checks=nesting`,
      });
      expect(some.json<ValidationResponse>().invalidIds).toEqual(named.invalidIds);
      const before = await exportOf(modelId);

      const repaired = await done(
        {
          type: 'changeId',
          target: { kind: 'concept', id },
          id: 'id-repaired',
          expected: object?.version ?? '',
        },
        modelId,
      );
      // The object is read by its address, and every reference follows it.
      const actor = await app().inject({ url: `/api/models/${modelId}/concepts/id-repaired` });
      expect(actor.statusCode, actor.body.slice(0, 300)).toBe(200);
      expect(actor.json<{ name: string; properties: unknown[] }>()).toMatchObject({
        name: 'Actor',
        properties: [{ key: 'owner', value: 'someone' }],
      });
      expect(repaired.versions).toEqual(
        expect.arrayContaining([
          {
            target: { kind: 'concept', id: 'id-repaired' },
            version: actor.json<{ version: string }>().version,
          },
          expect.objectContaining({ target: { kind: 'concept', id: 'assignment' } }),
          expect.objectContaining({ target: { kind: 'component', id: 'actor-object' } }),
        ]),
      );
      expect((await validation(modelId)).invalidIds).toEqual([]);
      const view = await app().inject({ url: `/api/models/${modelId}/views/view` });
      expect(view.body).toContain('"id-repaired"');
      expect(view.body).not.toContain(JSON.stringify(id));

      // The export answers, and imports again.
      const exported = await exportOf(modelId);
      expect(exported.statusCode, exported.body.slice(0, 300)).toBe(200);
      const file = new Uint8Array(exported.rawPayload);
      expect(idsIn(file, 'BusinessActor')).toEqual(['id-repaired']);
      expect(loadArchimateFile(file).modelCheck).toEqual([]);
      const again = await importAgain(exported.rawPayload);
      expect(again.statusCode, again.body.slice(0, 300)).toBe(201);

      // The inverse gives the ID back: the model is as it was.
      expect(repaired.inverse).toEqual({
        type: 'changeId',
        target: { kind: 'concept', id: 'id-repaired' },
        id,
        expected: actor.json<{ version: string }>().version,
        restore: true,
      });
      await done(repaired.inverse, modelId);
      expect((await validation(modelId)).invalidIds).toEqual(named.invalidIds);
      expect(
        (await app().inject({ url: `/api/models/${modelId}/concepts/id-repaired` })).statusCode,
      ).toBe(404);
      await expectSameExport(modelId, before);
    },
  );

  it('of every kind is named, given a new ID, and given its ID back', async () => {
    const named = await validation(EVERY_KIND);
    expect(
      named.invalidIds.map(({ kind, id, name, problem }) => ({ kind, id, name, problem })),
    ).toEqual([
      { kind: 'folder', id: '.', name: 'Kept', problem: 'DotSegment' },
      { kind: 'view', id: 'the view', name: 'View', problem: 'WhiteSpace' },
      // A diagram object stores no name: it has that of the concept that it shows.
      { kind: 'component', id: '..', name: 'Actor', problem: 'DotSegment' },
      { kind: 'profile', id: 'p'.repeat(201), name: 'Supplier', problem: 'TooLong' },
    ]);
    const before = await exportOf(EVERY_KIND);
    // One after another, as a client sends them: a new ID changes the version of what refers to
    // the object, such as the objects of a view, so each expects the version that the answers
    // before it give, as the client follows its own changes.
    const versions = new Map(
      named.invalidIds.map(({ kind, id, version }) => [`${kind}:${id}`, version]),
    );
    const inverses: Operation[] = [];
    for (const [index, { kind, id }] of named.invalidIds.entries()) {
      const answer = await done(
        {
          type: 'changeId',
          target: { kind, id },
          id: `id-new-${String(index)}`,
          expected: versions.get(`${kind}:${id}`) ?? '',
        },
        EVERY_KIND,
      );
      for (const { target, version } of answer.versions) {
        if (target.kind !== 'model') {
          versions.set(`${target.kind}:${target.id}`, version);
        }
      }
      inverses.unshift(answer.inverse);
    }
    expect((await validation(EVERY_KIND)).invalidIds).toEqual([]);
    for (const url of ['tree/id-new-0', 'views/id-new-1']) {
      expect((await app().inject({ url: `/api/models/${EVERY_KIND}/${url}` })).statusCode).toBe(
        200,
      );
    }
    const exported = await exportOf(EVERY_KIND);
    expect(exported.statusCode, exported.body.slice(0, 300)).toBe(200);
    const file = new Uint8Array(exported.rawPayload);
    expect(idsIn(file, 'Profile')).toEqual(['id-new-3']);
    expect(idsIn(file, 'DiagramModelArchimateObject')).toEqual(['id-new-2', 'role-object']);
    expect((await importAgain(exported.rawPayload)).statusCode).toBe(201);

    // Undone in the reverse order, as one compound.
    await done(
      {
        type: 'compound',
        operations: inverses.flatMap((each) =>
          each.type === 'compound' ? each.operations : [each],
        ),
      },
      EVERY_KIND,
    );
    expect((await validation(EVERY_KIND)).invalidIds).toEqual(named.invalidIds);
    await expectSameExport(EVERY_KIND, before);
  });

  it('with white space is refused at the export, which names the ID and the repair', async () => {
    const exported = await exportOf('stored-space');
    expect(exported.statusCode).toBe(500);
    expect(exported.json<{ code: string; message: string }>()).toMatchObject({
      code: 'StoredModelInvalid',
      message: expect.stringContaining("the ID 'a b' contains white space") as string,
    });
    expect(exported.json<{ message: string }>().message).toContain('changeId');
  });
});

describe('a new ID', { timeout: 60_000 }, () => {
  const refused = async (operation: Operation) => {
    const response = await operate(app(), operation, { modelId: REFUSALS });
    return { status: response.statusCode, code: response.json<{ code: string }>().code };
  };
  const actor = { kind: 'concept', id: '.' } as const;
  // An address cannot name the actor, so its version is the one that the validation gives.
  const version = async () =>
    (await validation(REFUSALS)).invalidIds.find(({ id }) => id === '.')?.version ?? '';

  it('is refused when no new object may have it, before the model is read', async () => {
    const expected = await version();
    const calls = context?.healthyData.calls() ?? 0;
    for (const id of ['..', 'a b', 'a'.repeat(201)]) {
      expect(await refused({ type: 'changeId', target: actor, id, expected }), id).toEqual({
        status: 400,
        code: 'InvalidObject',
      });
    }
    for (const id of ['a\u0001', 'a\u000Bb']) {
      expect(await refused({ type: 'changeId', target: actor, id, expected }), id).toEqual({
        status: 400,
        code: 'InvalidText',
      });
    }
    expect(context?.healthyData.calls()).toBe(calls);
  });

  it('is refused by the contract beyond the most characters that it takes', async () => {
    const expected = await version();
    const calls = context?.healthyData.calls() ?? 0;
    const longest = 'a'.repeat(MAX_STORED_ARCHI_ID_LENGTH);
    const beyond = `${longest}a`;
    for (const operation of [
      { type: 'changeId', target: actor, id: beyond, expected, restore: true },
      { type: 'changeId', target: { kind: 'concept', id: beyond }, id: 'x', expected },
    ] as const) {
      const response = await operate(app(), operation, { modelId: REFUSALS });
      expect(response.statusCode, response.body.slice(0, 300)).toBe(400);
      expect(response.json<{ code: string }>().code).toBe('InvalidRequest');
    }
    expect(context?.healthyData.calls()).toBe(calls);
    // The inverse gives back an ID of the most characters, as a stored one can be that long.
    const role = { kind: 'concept', id: 'role' } as const;
    const before = await versionOf(app(), role, REFUSALS);
    const restored = await done(
      { type: 'changeId', target: role, id: longest, expected: before, restore: true },
      REFUSALS,
    );
    expect(restored.inverse).toMatchObject({ target: { kind: 'concept', id: longest } });
    await done(restored.inverse, REFUSALS);
    expect(await versionOf(app(), role, REFUSALS)).toBe(before);
  });

  it('is refused when an object of the model has it, of any kind', async () => {
    const expected = await version();
    for (const id of ['role', 'view', 'supplier', 'stored-model']) {
      expect(await refused({ type: 'changeId', target: actor, id, expected }), id).toEqual({
        status: 409,
        code: 'ObjectExists',
      });
    }
  });

  it('is refused for an object that the model lacks, or that changed since it was read', async () => {
    const expected = await version();
    expect(
      await refused({ type: 'changeId', target: { kind: 'folder', id: '.' }, id: 'x', expected }),
    ).toEqual({ status: 404, code: 'ObjectNotFound' });
    const conflict = await operate(
      app(),
      { type: 'changeId', target: actor, id: 'x', expected: 'stale' },
      { modelId: REFUSALS },
    );
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json<{ conflicts: unknown[] }>().conflicts).toEqual([
      { target: actor, expected: 'stale', version: expected },
    ]);
  });

  it('is given only to an object whose ID no new object may have, but by an inverse', async () => {
    const role = { kind: 'concept', id: 'role' } as const;
    const expected = await versionOf(app(), role, REFUSALS);
    expect(await refused({ type: 'changeId', target: role, id: 'x', expected })).toEqual({
      status: 400,
      code: 'NotApplicable',
    });
    const restored = await done(
      { type: 'changeId', target: role, id: 'a b', expected, restore: true },
      REFUSALS,
    );
    await done(restored.inverse, REFUSALS);
    expect(await versionOf(app(), role, REFUSALS)).toBe(expected);
  });

  it('that restores still refuses every character that a file cannot hold but U+000B and U+000C', async () => {
    const role = { kind: 'concept', id: 'role' } as const;
    const expected = await versionOf(app(), role, REFUSALS);
    const calls = context?.healthyData.calls() ?? 0;
    for (const id of ['a\u0001', 'a\uD800b', 'a\u000Bb\u0001']) {
      expect(
        await refused({ type: 'changeId', target: role, id, expected, restore: true }),
        JSON.stringify(id),
      ).toEqual({ status: 400, code: 'InvalidText' });
    }
    expect(context?.healthyData.calls()).toBe(calls);
    expect(await versionOf(app(), role, REFUSALS)).toBe(expected);
  });
});
