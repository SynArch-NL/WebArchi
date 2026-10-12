// Relationships (ADR-0014): creating one under the installed relationship rules, as Archi's
// ArchimateModelUtils.isValidRelationship decides (mirrors ArchimateModelUtilsTests and the junction
// cases of core's rule tests, here against stored relationships), and changing the attributes of
// relationships and junctions as Archi's property sections do, with the defaults stored as absent.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { RDF_FEATURES, RelationshipsMatrix } from '@webarchi/core';
import { modelIri, resourceIri } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  ConceptTarget,
  Operation,
  OperationErrorResponse,
  OperationResult,
} from '../src/models/operations-contract.ts';
import type { ConceptDetails } from '../src/models/read-contract.ts';
import { BASE_IRI, exists, operate, operationsApp, versionOf } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
const M1 = modelIri(BASE_IRI, 'm1');

const topFolder = (type: string) =>
  (archisurance.folders.find((folder) => folder.type === type) as { id: string } | undefined)?.id ??
  '';

const FOLDER_OF: Readonly<Record<string, string>> = {
  BusinessActor: 'business',
  BusinessRole: 'business',
  BusinessObject: 'business',
  BusinessProcess: 'business',
  Goal: 'motivation',
  Junction: 'other',
};

async function apply(app: AppInstance, operation: Operation): Promise<OperationResult> {
  const response = await operate(app, operation);
  expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
  return response.json<OperationResult>();
}

async function created(app: AppInstance, operation: Operation): Promise<ConceptTarget> {
  const [first] = (await apply(app, operation)).versions;
  if (first?.target.kind !== 'concept') {
    throw new Error('The create answered no concept');
  }
  return { kind: 'concept', id: first.target.id };
}

const element = (app: AppInstance, elementType: string) =>
  created(app, {
    type: 'createElement',
    folder: topFolder(FOLDER_OF[elementType] ?? ''),
    elementType,
  });

const relate = (
  app: AppInstance,
  relationshipType: string,
  source: ConceptTarget,
  target: ConceptTarget,
) =>
  operate(app, {
    type: 'createRelationship',
    relationshipType,
    source: source.id,
    target: target.id,
  });

const related = async (
  app: AppInstance,
  relationshipType: string,
  source: ConceptTarget,
  target: ConceptTarget,
) => {
  const response = await relate(app, relationshipType, source, target);
  expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
  const [first] = response.json<OperationResult>().versions;
  return { kind: 'concept', id: first?.target.kind === 'concept' ? first.target.id : '' } as const;
};

async function details(app: AppInstance, target: ConceptTarget): Promise<ConceptDetails> {
  return (await app.inject({ url: `/api/models/m1/concepts/${target.id}` })).json<ConceptDetails>();
}

function expectRejected(
  response: Awaited<ReturnType<typeof operate>>,
  status: number,
  code: string,
): void {
  expect(response.statusCode, JSON.stringify(response.json())).toBe(status);
  expect(response.json<OperationErrorResponse>().code).toBe(code);
}

describe('creating relationships', { timeout: 20_000 }, () => {
  it('creates a relationship without a name at the end of the Relations folder', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const actor = await element(app, 'BusinessActor');
    const role = await element(app, 'BusinessRole');

    const response = await relate(app, 'AssignmentRelationship', actor, role);
    expect(response.statusCode).toBe(200);
    const result = response.json<OperationResult>();
    const [first] = result.versions;
    const relationship = {
      kind: 'concept',
      id: first?.target.kind === 'concept' ? first.target.id : '',
    } as const;

    expect(await details(app, relationship)).toMatchObject({
      kind: 'relationship',
      type: 'AssignmentRelationship',
      name: '',
      folderId: topFolder('relations'),
      source: { id: actor.id },
      target: { id: role.id },
      version: first?.version,
    });
    expect(result.inverse).toEqual({
      type: 'delete',
      targets: [{ target: relationship, expected: first?.version }],
    });
    expect(result.lastChange?.operation).toBe('createRelationship');
  });

  it("undoes a create, and a redo with the client's ID creates it again", async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const actor = await element(app, 'BusinessActor');
    const role = await element(app, 'BusinessRole');
    const operation: Operation = {
      type: 'createRelationship',
      relationshipType: 'ServingRelationship',
      source: actor.id,
      target: role.id,
      id: 'id-serving',
      name: 'Serves',
    };
    const first = await apply(app, operation);
    await apply(app, first.inverse);
    expect(await exists(app, { kind: 'concept', id: 'id-serving' })).toBe(false);
    const again = await apply(app, operation);
    expect(again.versions).toEqual(first.versions);
    expectRejected(await operate(app, operation), 409, 'ObjectExists');
  });

  it('allows several relationships of one type between the same concepts', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const actor = await element(app, 'BusinessActor');
    const role = await element(app, 'BusinessRole');
    await related(app, 'FlowRelationship', actor, role);
    await related(app, 'FlowRelationship', actor, role);
  });

  it('answers 400 InvalidRelationship with the types the matrix allows', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const actor = await element(app, 'BusinessActor');
    const role = await element(app, 'BusinessRole');
    const response = await relate(app, 'CompositionRelationship', actor, role);
    expectRejected(response, 400, 'InvalidRelationship');
    // ArchimateModelUtilsTests.testGetValidRelationships, in Archi's order.
    expect(response.json<OperationErrorResponse>().message).toContain(
      'AssignmentRelationship, ServingRelationship, TriggeringRelationship, FlowRelationship, AssociationRelationship',
    );
  });

  it('checks the concepts that lead into a source junction against the target', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const junction = await element(app, 'Junction');
    await related(app, 'AssignmentRelationship', await element(app, 'BusinessActor'), junction);

    await related(app, 'AssignmentRelationship', junction, await element(app, 'BusinessRole'));
    // BusinessActor to BusinessActor allows no assignment, although Junction to BusinessActor does.
    expectRejected(
      await relate(app, 'AssignmentRelationship', junction, await element(app, 'BusinessActor')),
      400,
      'InvalidRelationship',
    );
  });

  it('checks the source against the concepts that a target junction leads to', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const junction = await element(app, 'Junction');
    await related(app, 'AssignmentRelationship', junction, await element(app, 'BusinessRole'));

    await related(app, 'AssignmentRelationship', await element(app, 'BusinessActor'), junction);
    // BusinessObject to BusinessRole allows association only.
    expectRejected(
      await relate(app, 'AssignmentRelationship', await element(app, 'BusinessObject'), junction),
      400,
      'InvalidRelationship',
    );
  });

  it('requires one type of relationship at a junction', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const junction = await element(app, 'Junction');
    await related(app, 'FlowRelationship', await element(app, 'BusinessActor'), junction);
    const role = await element(app, 'BusinessRole');

    expectRejected(
      await relate(app, 'TriggeringRelationship', junction, role),
      400,
      'InvalidRelationship',
    );
    await related(app, 'FlowRelationship', junction, role);
  });

  it('never connects a relationship to one of its own ends (hasDirectRelationship)', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const actor = await element(app, 'BusinessActor');
    const role = await element(app, 'BusinessRole');
    const association = await related(app, 'AssociationRelationship', actor, role);

    for (const [source, target] of [
      [actor, association],
      [association, actor],
      [role, association],
    ] as const) {
      expectRejected(
        await relate(app, 'AssociationRelationship', source, target),
        400,
        'InvalidRelationship',
      );
    }
    // Another concept may have a relationship to it.
    await related(
      app,
      'AssociationRelationship',
      await element(app, 'BusinessObject'),
      association,
    );
  });

  it('creates a relationship in a folder below the Relations folder, never elsewhere', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const actor = await element(app, 'BusinessActor');
    const role = await element(app, 'BusinessRole');
    const folder = await apply(app, {
      type: 'createFolder',
      parent: topFolder('relations'),
      name: 'Below',
    });
    const folderId =
      folder.versions[0]?.target.kind === 'folder' ? folder.versions[0].target.id : '';
    const inFolder = await apply(app, {
      type: 'createRelationship',
      relationshipType: 'ServingRelationship',
      source: actor.id,
      target: role.id,
      folder: folderId,
    });
    const [first] = inFolder.versions;
    const id = first?.target.kind === 'concept' ? first.target.id : '';
    expect((await details(app, { kind: 'concept', id })).folderId).toBe(folderId);

    expectRejected(
      await operate(app, {
        type: 'createRelationship',
        relationshipType: 'ServingRelationship',
        source: actor.id,
        target: role.id,
        folder: topFolder('business'),
      }),
      400,
      'WrongFolder',
    );
  });

  it('answers 404 for a missing end and 400 UnknownType for an element type', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const actor = await element(app, 'BusinessActor');
    expectRejected(
      await relate(app, 'ServingRelationship', actor, { kind: 'concept', id: 'id-missing' }),
      404,
      'ObjectNotFound',
    );
    expectRejected(await relate(app, 'BusinessRole', actor, actor), 400, 'UnknownType');
    expectRejected(
      await operate(app, {
        type: 'createElement',
        folder: topFolder('relations'),
        elementType: 'ServingRelationship',
      }),
      400,
      'UnknownType',
    );
  });

  it('decides with the installed rules, and answers 503 while they are not loaded', async () => {
    const servingOnly = new RelationshipsMatrix(
      { BusinessActor: { BusinessRole: 'v' } },
      { v: 'ServingRelationship' },
    );
    const installed = await operationsApp([['m1', archisurance]], {
      rules: () => Promise.resolve(servingOnly),
    });
    const actor = await element(installed.app, 'BusinessActor');
    const role = await element(installed.app, 'BusinessRole');
    expectRejected(
      await relate(installed.app, 'AssignmentRelationship', actor, role),
      400,
      'InvalidRelationship',
    );
    await related(installed.app, 'ServingRelationship', actor, role);

    const loading = await operationsApp([['m1', archisurance]], {
      rules: () => Promise.reject(new Error('loading')),
    });
    const from = await element(loading.app, 'BusinessActor');
    const to = await element(loading.app, 'BusinessRole');
    expectRejected(
      await relate(loading.app, 'ServingRelationship', from, to),
      503,
      'MetamodelUnavailable',
    );
  });
});

describe('relationship attributes', { timeout: 20_000 }, () => {
  async function setUp() {
    const setup = await operationsApp([['m1', archisurance]]);
    const { app } = setup;
    const actor = await element(app, 'BusinessActor');
    const role = await element(app, 'BusinessRole');
    const goal = await element(app, 'Goal');
    return {
      ...setup,
      access: await related(
        app,
        'AccessRelationship',
        await element(app, 'BusinessProcess'),
        await element(app, 'BusinessObject'),
      ),
      association: await related(app, 'AssociationRelationship', actor, role),
      influence: await related(app, 'InfluenceRelationship', goal, await element(app, 'Goal')),
      junction: await element(app, 'Junction'),
    };
  }

  it('changes each attribute, and its inverse gives the earlier version back', async () => {
    const { app, access, association, influence, junction } = await setUp();
    const cases: [ConceptTarget, (expected: string) => Operation, Partial<ConceptDetails>][] = [
      [
        access,
        (expected) => ({ type: 'setAccessType', target: access, accessType: 'read', expected }),
        { accessType: 'read' },
      ],
      [
        access,
        (expected) => ({ type: 'setAccessType', target: access, accessType: 'access', expected }),
        { accessType: 'access' },
      ],
      [
        association,
        (expected) => ({ type: 'setDirected', target: association, directed: true, expected }),
        { directed: true },
      ],
      [
        influence,
        (expected) => ({ type: 'setStrength', target: influence, strength: '++', expected }),
        { strength: '++' },
      ],
      [
        junction,
        (expected) => ({ type: 'setJunctionType', target: junction, junctionType: 'or', expected }),
        { junctionType: 'or' },
      ],
    ];
    for (const [target, build, expected] of cases) {
      const before = await versionOf(app, target);
      const result = await apply(app, build(before));
      expect(result.changed).toBe(true);
      expect(await details(app, target)).toMatchObject(expected);
      await apply(app, result.inverse);
      expect(await versionOf(app, target)).toBe(before);
    }
  });

  it('stores the default values as absent', async () => {
    const { app, healthyData, access, junction } = await setUp();
    const predicateOf = (feature: string) =>
      (RDF_FEATURES[feature] as { readonly predicate: string }).predicate;
    const stored = (target: ConceptTarget, feature: string) =>
      healthyData
        .stored()
        .some(
          ({ triple }) =>
            triple.subject === resourceIri(M1, 'concept', target.id) &&
            triple.predicate === predicateOf(feature),
        );
    await apply(app, {
      type: 'setAccessType',
      target: access,
      accessType: 'readWrite',
      expected: await versionOf(app, access),
    });
    expect(stored(access, 'AccessRelationship.accessType')).toBe(true);
    await apply(app, {
      type: 'setAccessType',
      target: access,
      accessType: 'write',
      expected: await versionOf(app, access),
    });
    expect(stored(access, 'AccessRelationship.accessType')).toBe(false);
    expect((await details(app, access)).accessType).toBe('write');

    await apply(app, {
      type: 'setJunctionType',
      target: junction,
      junctionType: 'or',
      expected: await versionOf(app, junction),
    });
    await apply(app, {
      type: 'setJunctionType',
      target: junction,
      junctionType: 'and',
      expected: await versionOf(app, junction),
    });
    expect(stored(junction, 'Junction.type')).toBe(false);
  });

  it('answers 400 NotApplicable for an attribute that the class does not have', async () => {
    const { app, access, junction } = await setUp();
    expectRejected(
      await operate(app, {
        type: 'setStrength',
        target: access,
        strength: '+',
        expected: await versionOf(app, access),
      }),
      400,
      'NotApplicable',
    );
    expectRejected(
      await operate(app, {
        type: 'setAccessType',
        target: junction,
        accessType: 'read',
        expected: await versionOf(app, junction),
      }),
      400,
      'NotApplicable',
    );
  });
});
