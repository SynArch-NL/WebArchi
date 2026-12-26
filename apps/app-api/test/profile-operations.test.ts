// The specializations of a model as Archi's Specializations Manager edits them (iteration 15,
// workset 4; ProfilesManagerDialog with its ChangeProfileCommand, AddListMemberCommand, and
// DeleteProfileCommand): createProfile, setProfile, and deleteProfile, each with its inverse, a
// specialization as an object with a version of its own, and the specializations read with their
// usage.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { visitModel, type ArchimateModel, type ModelObject } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  Operation,
  OperationErrorResponse,
  OperationResult,
} from '../src/models/operations-contract.ts';
import type {
  ConceptDetails,
  ProfilesResponse,
  VersionsResponse,
} from '../src/models/read-contract.ts';
import { operate, operationsApp, versionOf } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
const IMAGE = new Uint8Array(
  readFileSync(
    new URL(
      '../../../archi-master/tests/com.archimatetool.editor.tests/testdata/img/img3.png',
      import.meta.url,
    ),
  ),
);
const IMAGE_PATH = 'images/_customerCustomerCustomerC.png';

function allOf(className: string): string[] {
  const found: string[] = [];
  visitModel(archisurance, (object: ModelObject) => {
    if (object.eClass === className) {
      found.push((object as unknown as { id: string }).id);
    }
  });
  return found;
}

const [ACTOR = '', OTHER_ACTOR = ''] = allOf('BusinessActor');
const [ROLE = ''] = allOf('BusinessRole');

/** Archisurance with specializations, the customer's given to two actors. */
function testModel(): ArchimateModel {
  const model = structuredClone(archisurance) as unknown as {
    profiles: unknown[];
  } & ArchimateModel;
  model.profiles = [
    {
      eClass: 'Profile',
      id: 'p-customer',
      name: 'Customer',
      conceptType: 'BusinessActor',
      specialization: true,
      imagePath: IMAGE_PATH,
      features: [],
    },
    {
      eClass: 'Profile',
      id: 'p-partner',
      name: 'Partner',
      conceptType: 'BusinessActor',
      specialization: true,
      features: [],
    },
    {
      eClass: 'Profile',
      id: 'p-uses',
      name: 'Uses',
      conceptType: 'ServingRelationship',
      specialization: true,
      features: [],
    },
  ];
  visitModel(model, (object) => {
    const { id } = object as { id?: string };
    if (id === ACTOR || id === OTHER_ACTOR) {
      (object as unknown as { profiles: string[] }).profiles = ['p-customer'];
    }
  });
  return model;
}

async function app(): Promise<AppInstance> {
  return (
    await operationsApp([['m1', testModel()]], {
      images: { m1: new Map([[IMAGE_PATH, IMAGE]]) },
      grantedButGone: ['none'],
    })
  ).app;
}

const profile = (id: string) => ({ kind: 'profile' as const, id });

async function profiles(instance: AppInstance): Promise<ProfilesResponse['items']> {
  const response = await instance.inject({ url: '/api/models/m1/profiles' });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<ProfilesResponse>().items;
}

async function versionOfProfile(instance: AppInstance, id: string): Promise<string> {
  const response = await instance.inject({ url: `/api/models/m1/versions?ids=${id}` });
  const [item] = response.json<VersionsResponse>().items;
  if (item === undefined) {
    throw new Error(`no version of ${id}`);
  }
  return item.version;
}

async function ok(instance: AppInstance, operation: Operation): Promise<OperationResult> {
  const response = await operate(instance, operation);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<OperationResult>();
}

async function refused(instance: AppInstance, operation: Operation, status: number) {
  const response = await operate(instance, operation);
  expect(response.statusCode, response.body).toBe(status);
  return response.json<OperationErrorResponse>().code;
}

async function specializationOf(instance: AppInstance, id: string): Promise<string[]> {
  const details = (
    await instance.inject({ url: `/api/models/m1/concepts/${id}` })
  ).json<ConceptDetails>();
  return details.specializations.map(({ id: profileId }) => profileId);
}

describe('the specializations read', { timeout: 30_000 }, () => {
  it('lists the specializations in the model order, with their usage and versions', async () => {
    const instance = await app();
    const items = await profiles(instance);
    expect(items.map(({ id, name, conceptType, usage }) => [id, name, conceptType, usage])).toEqual(
      [
        ['p-customer', 'Customer', 'BusinessActor', 2],
        ['p-partner', 'Partner', 'BusinessActor', 0],
        ['p-uses', 'Uses', 'ServingRelationship', 0],
      ],
    );
    expect(items[0]).toMatchObject({ imagePath: IMAGE_PATH, specialization: true });
    expect(items[1]?.imagePath).toBeUndefined();
    // The versions route answers a specialization as its read does.
    expect(await versionOfProfile(instance, 'p-customer')).toBe(items[0]?.version);
    const versions = (
      await instance.inject({ url: '/api/models/m1/versions?ids=p-partner' })
    ).json<VersionsResponse>();
    expect(versions.items[0]?.target).toEqual(profile('p-partner'));
    expect((await instance.inject({ url: '/api/models/none/profiles' })).statusCode).toBe(404);
  });
});

describe('createProfile', { timeout: 30_000 }, () => {
  it('creates a specialization at the end, and its inverse deletes it', async () => {
    const instance = await app();
    const created = await ok(instance, {
      type: 'createProfile',
      id: 'p-new',
      name: 'Specialization 1',
      conceptType: 'BusinessRole',
    });
    expect(created.lastChange?.operation).toBe('createProfile');
    const [version] = created.versions;
    expect(version?.target).toEqual(profile('p-new'));
    expect((await profiles(instance)).map(({ id }) => id)).toEqual([
      'p-customer',
      'p-partner',
      'p-uses',
      'p-new',
    ]);
    expect(created.inverse).toEqual({
      type: 'deleteProfile',
      target: profile('p-new'),
      expected: version?.version,
    });
    await ok(instance, created.inverse);
    expect((await profiles(instance)).map(({ id }) => id)).toEqual([
      'p-customer',
      'p-partner',
      'p-uses',
    ]);
    // The redo creates the same specialization again.
    await ok(instance, {
      type: 'createProfile',
      id: 'p-new',
      name: 'Again',
      conceptType: 'BusinessRole',
    });
    expect((await profiles(instance)).at(-1)).toMatchObject({ id: 'p-new', name: 'Again' });
  });

  it("refuses what Archi's Specializations Manager refuses", async () => {
    const instance = await app();
    const create = (values: Record<string, unknown>): Operation => ({
      type: 'createProfile',
      id: 'p-new',
      conceptType: 'BusinessActor',
      name: 'New',
      ...values,
    });
    expect(await refused(instance, create({ name: '  ' }), 400)).toBe('InvalidName');
    expect(await refused(instance, create({ name: 'CUSTOMER' }), 400)).toBe('InvalidName');
    expect(await refused(instance, create({ conceptType: 'Folder' }), 400)).toBe('UnknownType');
    expect(
      await refused(
        instance,
        create({ conceptType: 'FlowRelationship', imagePath: IMAGE_PATH }),
        400,
      ),
    ).toBe('NotApplicable');
    expect(
      await refused(instance, create({ conceptType: 'Junction', imagePath: IMAGE_PATH }), 400),
    ).toBe('NotApplicable');
    expect(await refused(instance, create({ imagePath: 'images/none.png' }), 404)).toBe(
      'ObjectNotFound',
    );
    expect(await refused(instance, create({ id: 'p-partner' }), 409)).toBe('ObjectExists');
    expect(await refused(instance, create({ id: ACTOR }), 409)).toBe('ObjectExists');
    // A property of a specialization is text that the export writes as XML, as every other.
    expect(await refused(instance, create({ features: [{ name: 'icon', value: 'a' }] }), 400)).toBe(
      'InvalidText',
    );
    // The same name for another type, and an image of an element type, are fine.
    await ok(
      instance,
      create({ name: 'Customer', conceptType: 'BusinessRole', imagePath: IMAGE_PATH }),
    );
  });
});

describe('setProfile', { timeout: 30_000 }, () => {
  it('renames a specialization, also in case only, and its inverse renames it back', async () => {
    const instance = await app();
    const before = await versionOfProfile(instance, 'p-customer');
    const renamed = await ok(instance, {
      type: 'setProfile',
      target: profile('p-customer'),
      name: 'CUSTOMER',
      expected: before,
    });
    expect(renamed.inverse).toMatchObject({
      type: 'setProfile',
      target: profile('p-customer'),
      name: 'Customer',
    });
    expect((await profiles(instance))[0]?.name).toBe('CUSTOMER');
    await ok(instance, renamed.inverse);
    expect(await versionOfProfile(instance, 'p-customer')).toBe(before);
    expect(
      await refused(
        instance,
        { type: 'setProfile', target: profile('p-customer'), name: 'partner', expected: before },
        400,
      ),
    ).toBe('InvalidName');
    expect(
      await refused(
        instance,
        { type: 'setProfile', target: profile('p-customer'), name: 'Client', expected: 'stale' },
        409,
      ),
    ).toBe('ConflictingChange');
  });

  it('changes the type of a specialization that no concept has, with its image', async () => {
    const instance = await app();
    const partner = await versionOfProfile(instance, 'p-partner');
    const changed = await ok(instance, {
      type: 'setProfile',
      target: profile('p-partner'),
      conceptType: 'BusinessRole',
      imagePath: IMAGE_PATH,
      expected: partner,
    });
    expect((await profiles(instance))[1]).toMatchObject({
      conceptType: 'BusinessRole',
      imagePath: IMAGE_PATH,
    });
    expect(changed.inverse).toMatchObject({ conceptType: 'BusinessActor', imagePath: null });
    await ok(instance, changed.inverse);
    expect(await versionOfProfile(instance, 'p-partner')).toBe(partner);
  });

  it('refuses a type for a specialization in use, a taken name, and an image of a relationship', async () => {
    const instance = await app();
    const customer = await versionOfProfile(instance, 'p-customer');
    expect(
      await refused(
        instance,
        {
          type: 'setProfile',
          target: profile('p-customer'),
          conceptType: 'BusinessRole',
          expected: customer,
        },
        400,
      ),
    ).toBe('ProfileInUse');
    await ok(instance, {
      type: 'createProfile',
      id: 'p-role',
      name: 'Partner',
      conceptType: 'BusinessRole',
    });
    const partner = await versionOfProfile(instance, 'p-partner');
    expect(
      await refused(
        instance,
        {
          type: 'setProfile',
          target: profile('p-partner'),
          conceptType: 'BusinessRole',
          expected: partner,
        },
        400,
      ),
    ).toBe('InvalidName');
    const uses = await versionOfProfile(instance, 'p-uses');
    expect(
      await refused(
        instance,
        { type: 'setProfile', target: profile('p-uses'), imagePath: IMAGE_PATH, expected: uses },
        400,
      ),
    ).toBe('NotApplicable');
    // A type that has no image while the specialization keeps one is refused; with the image
    // removed, it is fine.
    const unused = await ok(instance, {
      type: 'createProfile',
      id: 'p-pictured',
      name: 'Pictured',
      conceptType: 'Node',
      imagePath: IMAGE_PATH,
    });
    const pictured = unused.versions[0]?.version ?? '';
    expect(
      await refused(
        instance,
        {
          type: 'setProfile',
          target: profile('p-pictured'),
          conceptType: 'Junction',
          expected: pictured,
        },
        400,
      ),
    ).toBe('NotApplicable');
    await ok(instance, {
      type: 'setProfile',
      target: profile('p-pictured'),
      conceptType: 'Junction',
      imagePath: null,
      expected: pictured,
    });
  });

  it('changes nothing when every value stays', async () => {
    const instance = await app();
    const result = await ok(instance, {
      type: 'setProfile',
      target: profile('p-partner'),
      name: 'Partner',
      conceptType: 'BusinessActor',
      expected: await versionOfProfile(instance, 'p-partner'),
    });
    expect(result.changed).toBe(false);
  });
});

describe('deleteProfile', { timeout: 30_000 }, () => {
  it('takes the specialization from its concepts, and its inverse gives it back at its place', async () => {
    const instance = await app();
    const before = {
      profile: await versionOfProfile(instance, 'p-customer'),
      actor: await versionOf(instance, { kind: 'concept', id: ACTOR }),
      other: await versionOf(instance, { kind: 'concept', id: OTHER_ACTOR }),
    };
    const deleted = await ok(instance, {
      type: 'deleteProfile',
      target: profile('p-customer'),
      expected: before.profile,
    });
    expect(deleted.versions.map(({ target }) => target)).toEqual(
      expect.arrayContaining([
        { kind: 'concept', id: ACTOR },
        { kind: 'concept', id: OTHER_ACTOR },
      ]),
    );
    expect(await specializationOf(instance, ACTOR)).toEqual([]);
    expect((await profiles(instance)).map(({ id }) => id)).toEqual(['p-partner', 'p-uses']);
    expect(deleted.inverse).toMatchObject({
      type: 'createProfile',
      id: 'p-customer',
      name: 'Customer',
      conceptType: 'BusinessActor',
      imagePath: IMAGE_PATH,
      position: 0,
    });

    await ok(instance, deleted.inverse);
    expect((await profiles(instance)).map(({ id, usage }) => [id, usage])).toEqual([
      ['p-customer', 2],
      ['p-partner', 0],
      ['p-uses', 0],
    ]);
    expect(await specializationOf(instance, ACTOR)).toEqual(['p-customer']);
    expect(await versionOfProfile(instance, 'p-customer')).toBe(before.profile);
    expect(await versionOf(instance, { kind: 'concept', id: ACTOR })).toBe(before.actor);
    expect(await versionOf(instance, { kind: 'concept', id: OTHER_ACTOR })).toBe(before.other);
  });

  it('refuses a stale version, and gives a concept back only as it was left', async () => {
    const instance = await app();
    const version = await versionOfProfile(instance, 'p-customer');
    expect(
      await refused(
        instance,
        { type: 'deleteProfile', target: profile('p-customer'), expected: 'stale' },
        409,
      ),
    ).toBe('ConflictingChange');
    const deleted = await ok(instance, {
      type: 'deleteProfile',
      target: profile('p-customer'),
      expected: version,
    });
    // Someone renames the actor meanwhile: the undo conflicts on it and changes nothing.
    await ok(instance, {
      type: 'rename',
      target: { kind: 'concept', id: ACTOR },
      name: 'Renamed',
      expected: await versionOf(instance, { kind: 'concept', id: ACTOR }),
    });
    expect(await refused(instance, deleted.inverse, 409)).toBe('ConflictingChange');
    expect((await profiles(instance)).map(({ id }) => id)).toEqual(['p-partner', 'p-uses']);
    // A concept of another class does not take it.
    const createWithRole: Operation = {
      type: 'createProfile',
      id: 'p-x',
      name: 'X',
      conceptType: 'BusinessActor',
      concepts: [{ id: ROLE, expected: await versionOf(instance, { kind: 'concept', id: ROLE }) }],
    };
    expect(await refused(instance, createWithRole, 400)).toBe('NotApplicable');
  });

  it('gives a concept with another specialization this one back beside it', async () => {
    const model = testModel();
    visitModel(model, (object) => {
      if ((object as { id?: string }).id === ACTOR) {
        (object as unknown as { profiles: string[] }).profiles = ['p-customer', 'p-partner'];
      }
    });
    const { app: instance } = await operationsApp([['m1', model]], {
      images: { m1: new Map([[IMAGE_PATH, IMAGE]]) },
    });
    const deleted = await ok(instance, {
      type: 'deleteProfile',
      target: profile('p-customer'),
      expected: await versionOfProfile(instance, 'p-customer'),
    });
    expect(await specializationOf(instance, ACTOR)).toEqual(['p-partner']);
    await ok(instance, deleted.inverse);
    // A concept's specializations are stored without an order (ADR-0007).
    expect((await specializationOf(instance, ACTOR)).sort()).toEqual(['p-customer', 'p-partner']);
    // A new specialization comes beside the ones that a concept has.
    await ok(instance, {
      type: 'createProfile',
      id: 'p-more',
      name: 'More',
      conceptType: 'BusinessActor',
      concepts: [
        { id: ACTOR, expected: await versionOf(instance, { kind: 'concept', id: ACTOR }) },
      ],
    });
    expect((await specializationOf(instance, ACTOR)).sort()).toEqual([
      'p-customer',
      'p-more',
      'p-partner',
    ]);
  });
});

describe("the Specializations Manager's changes", { timeout: 30_000 }, () => {
  it('are one compound of changes, new specializations, and deletes, undone as one', async () => {
    const instance = await app();
    const start = await profiles(instance);
    const result = await ok(instance, {
      type: 'compound',
      operations: [
        {
          type: 'setProfile',
          target: profile('p-partner'),
          name: 'Supplier',
          expected: start[1]?.version ?? '',
        },
        { type: 'createProfile', id: 'p-new', name: 'Specialization 1', conceptType: 'Node' },
        { type: 'deleteProfile', target: profile('p-customer'), expected: start[0]?.version ?? '' },
      ],
    });
    expect(result.lastChange?.operation).toBe('compound');
    expect((await profiles(instance)).map(({ id, name }) => [id, name])).toEqual([
      ['p-partner', 'Supplier'],
      ['p-uses', 'Uses'],
      ['p-new', 'Specialization 1'],
    ]);
    await ok(instance, result.inverse);
    expect(await profiles(instance)).toEqual(start);
  });

  it('puts back an imported specialization with a blank name or without a concept type', async () => {
    // Archi's checker and the import take both; a new specialization could be neither.
    const model = testModel() as unknown as {
      profiles: Record<string, unknown>[];
    } & ArchimateModel;
    model.profiles.push(
      {
        eClass: 'Profile',
        id: 'p-blank',
        name: '',
        conceptType: 'BusinessActor',
        specialization: true,
        features: [],
      },
      {
        eClass: 'Profile',
        id: 'p-untyped',
        name: 'Unrestricted',
        specialization: true,
        features: [],
      },
      {
        eClass: 'Profile',
        id: 'p-shared',
        name: 'customer',
        conceptType: 'BusinessActor',
        specialization: true,
        features: [],
      },
    );
    const { app: instance } = await operationsApp([['m1', model]], {
      images: { m1: new Map([[IMAGE_PATH, IMAGE]]) },
    });
    const exported = async () =>
      new Uint8Array((await instance.inject({ url: '/api/models/m1/export' })).rawPayload);
    const before = await exported();
    expect(loadArchimateFile(before).modelCheck).toEqual([]);
    const start = await profiles(instance);
    for (const id of ['p-blank', 'p-untyped', 'p-shared']) {
      const deleted = await ok(instance, {
        type: 'deleteProfile',
        target: profile(id),
        expected: await versionOfProfile(instance, id),
      });
      expect(deleted.inverse, id).toMatchObject({ type: 'createProfile', restore: true });
      await ok(instance, deleted.inverse);
    }
    expect(await profiles(instance)).toEqual(start);
    expect(await exported()).toEqual(before);
    // A change of each, and its undo, give the stored values back too.
    for (const [id, change] of [
      ['p-blank', { name: 'Named' }],
      ['p-untyped', { conceptType: 'Node' }],
      ['p-shared', { name: 'Other' }],
    ] as const) {
      const changed = await ok(instance, {
        type: 'setProfile',
        target: profile(id),
        ...change,
        expected: await versionOfProfile(instance, id),
      });
      await ok(instance, changed.inverse);
    }
    expect(await profiles(instance)).toEqual(start);
    expect(await exported()).toEqual(before);
    // Without a restore, a new specialization is still checked.
    expect(
      await refused(
        instance,
        { type: 'createProfile', id: 'p-x', name: 'X', conceptType: '' },
        400,
      ),
    ).toBe('UnknownType');
    expect(
      await refused(
        instance,
        { type: 'createProfile', id: 'p-x', name: ' ', conceptType: 'BusinessActor' },
        400,
      ),
    ).toBe('InvalidName');
  });

  it('refuses an edit whose undo the contract would not take, and writes nothing', async () => {
    // An imported concept type longer than the contract takes: the delete could not answer its
    // inverse, so it is refused before anything is written.
    const model = testModel() as unknown as {
      profiles: Record<string, unknown>[];
    } & ArchimateModel;
    model.profiles.push({
      eClass: 'Profile',
      id: 'p-long',
      name: 'Long',
      conceptType: 'X'.repeat(300),
      specialization: true,
      features: [],
    });
    const { app: instance } = await operationsApp([['m1', model]], {
      images: { m1: new Map([[IMAGE_PATH, IMAGE]]) },
    });
    const start = await profiles(instance);
    expect(
      await refused(
        instance,
        {
          type: 'deleteProfile',
          target: profile('p-long'),
          expected: await versionOfProfile(instance, 'p-long'),
        },
        500,
      ),
    ).toBe('StoredModelInvalid');
    expect(await profiles(instance)).toEqual(start);
  });

  it('exports the specialization with its image, which counts as used', async () => {
    const instance = await app();
    const exported = await instance.inject({ url: '/api/models/m1/export' });
    const file = loadArchimateFile(new Uint8Array(exported.rawPayload));
    expect(file.modelCheck).toEqual([]);
    expect([...file.images.keys()]).toEqual([IMAGE_PATH]);
    expect(file.model.profiles.map(({ id }) => id)).toEqual(['p-customer', 'p-partner', 'p-uses']);
  });
});
