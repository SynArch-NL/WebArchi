// Specializations (ADR-0014): giving a concept an existing profile, or none, as Archi's
// SetProfileCommand does: only a specialization of exactly the class of the concept, at most one,
// and the same profile again changes nothing.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { visitModel, type ArchimateModel, type ModelObject } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  ConceptTarget,
  Operation,
  OperationErrorResponse,
  OperationResult,
} from '../src/models/operations-contract.ts';
import type { ConceptDetails } from '../src/models/read-contract.ts';
import { operate, operationsApp, versionOf } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

/** Archisurance with profiles, as Archi's Specializations Manager makes them. */
const model = {
  ...archisurance,
  profiles: [
    { eClass: 'Profile', id: 'p-customer', name: 'Customer', conceptType: 'BusinessActor' },
    { eClass: 'Profile', id: 'p-partner', name: 'Partner', conceptType: 'BusinessActor' },
    { eClass: 'Profile', id: 'p-role', name: 'Plain', conceptType: 'BusinessRole' },
    { eClass: 'Profile', id: 'p-uses', name: 'Uses', conceptType: 'ServingRelationship' },
    {
      eClass: 'Profile',
      id: 'p-other',
      name: 'No specialization',
      conceptType: 'BusinessActor',
      specialization: false,
    },
  ],
} as unknown as ArchimateModel;

function firstOf(className: string): string {
  let found = '';
  visitModel(archisurance, (object: ModelObject) => {
    if (found === '' && object.eClass === className) {
      found = (object as unknown as { id: string }).id;
    }
  });
  return found;
}

const actor: ConceptTarget = { kind: 'concept', id: firstOf('BusinessActor') };

const specialize =
  (profile?: string) =>
  (expected: string): Operation => ({
    type: 'setSpecialization',
    target: actor,
    ...(profile === undefined ? {} : { profile }),
    expected,
  });

async function apply(
  app: AppInstance,
  build: (expected: string) => Operation,
): Promise<OperationResult> {
  const response = await operate(app, build(await versionOf(app, actor)));
  expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
  return response.json<OperationResult>();
}

async function specializationsOf(app: AppInstance): Promise<string[]> {
  const details = (
    await app.inject({ url: `/api/models/m1/concepts/${actor.id}` })
  ).json<ConceptDetails>();
  return details.specializations.map((specialization) => specialization.id);
}

describe('specializations', { timeout: 20_000 }, () => {
  it('gives a concept a specialization of its class, and the inverse takes it away', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const before = await versionOf(app, actor);
    const result = await apply(app, specialize('p-customer'));
    expect(result.changed).toBe(true);
    expect(await specializationsOf(app)).toEqual(['p-customer']);
    expect(result.inverse).toMatchObject({ type: 'setSpecialization', target: actor });
    expect(result.inverse).not.toHaveProperty('profile');
    await apply(app, () => result.inverse);
    expect(await specializationsOf(app)).toEqual([]);
    expect(await versionOf(app, actor)).toBe(before);
  });

  it('replaces a specialization by another and by none, each undone by its inverse', async () => {
    const { app } = await operationsApp([['m1', model]]);
    await apply(app, specialize('p-customer'));
    const start = await versionOf(app, actor);
    for (const profile of ['p-partner', undefined]) {
      const result = await apply(app, specialize(profile));
      expect(await specializationsOf(app)).toEqual(profile === undefined ? [] : [profile]);
      await apply(app, () => result.inverse);
      expect(await specializationsOf(app)).toEqual(['p-customer']);
      expect(await versionOf(app, actor)).toBe(start);
    }
  });

  it('changes nothing for the specialization the concept has, or none when it has none', async () => {
    const { app } = await operationsApp([['m1', model]]);
    expect((await apply(app, specialize())).changed).toBe(false);
    await apply(app, specialize('p-customer'));
    expect((await apply(app, specialize('p-customer'))).changed).toBe(false);
  });

  it('answers 404 for a missing profile, and 400 NotApplicable for one that does not fit', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const cases: [string, number, string][] = [
      ['p-missing', 404, 'ObjectNotFound'],
      ['p-role', 400, 'NotApplicable'],
      ['p-other', 400, 'NotApplicable'],
    ];
    for (const [profile, status, code] of cases) {
      const response = await operate(app, specialize(profile)(await versionOf(app, actor)));
      expect(response.statusCode, profile).toBe(status);
      expect(response.json<OperationErrorResponse>().code).toBe(code);
    }
    expect(await specializationsOf(app)).toEqual([]);
  });

  it('answers 409 when the concept changed since it was read', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const read = await versionOf(app, actor);
    await apply(app, specialize('p-customer'));
    const response = await operate(app, specialize('p-partner')(read));
    expect(response.statusCode).toBe(409);
  });

  it("creates an element of a specialization, named after it, as Archi's New menu does", async () => {
    const { app } = await operationsApp([['m1', model]]);
    const business = archisurance.folders.find((folder) => folder.type === 'business');
    const created = await operate(app, {
      type: 'createElement',
      folder: business?.id ?? '',
      elementType: 'BusinessActor',
      id: 'id-new-customer',
      profile: 'p-customer',
    });
    expect(created.statusCode, created.body).toBe(200);
    const details = (
      await app.inject({ url: '/api/models/m1/concepts/id-new-customer' })
    ).json<ConceptDetails>();
    expect(details).toMatchObject({
      name: 'Customer',
      type: 'BusinessActor',
      specializations: [{ id: 'p-customer', name: 'Customer' }],
    });
    // A name of its own wins, and the inverse deletes the new element.
    const named = await operate(app, {
      type: 'createElement',
      folder: business?.id ?? '',
      elementType: 'BusinessActor',
      id: 'id-new-partner',
      name: 'Acme',
      profile: 'p-partner',
    });
    expect(
      (await app.inject({ url: '/api/models/m1/concepts/id-new-partner' })).json<ConceptDetails>(),
    ).toMatchObject({ name: 'Acme', specializations: [{ id: 'p-partner' }] });
    const undone = await operate(app, named.json<OperationResult>().inverse);
    expect(undone.statusCode).toBe(200);
    expect((await app.inject({ url: '/api/models/m1/concepts/id-new-partner' })).statusCode).toBe(
      404,
    );
  });

  it('creates a relationship of a specialization, without its name, as the palette does', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const role = firstOf('BusinessRole');
    const created = await operate(app, {
      type: 'createRelationship',
      relationshipType: 'ServingRelationship',
      source: role,
      target: actor.id,
      id: 'id-new-uses',
      profile: 'p-uses',
    });
    expect(created.statusCode, created.body).toBe(200);
    expect(
      (await app.inject({ url: '/api/models/m1/concepts/id-new-uses' })).json<ConceptDetails>(),
    ).toMatchObject({
      name: '',
      type: 'ServingRelationship',
      specializations: [{ id: 'p-uses', name: 'Uses' }],
    });
    const wrong = await operate(app, {
      type: 'createRelationship',
      relationshipType: 'AssociationRelationship',
      source: role,
      target: actor.id,
      id: 'id-wrong-uses',
      profile: 'p-uses',
    });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json<OperationErrorResponse>().code).toBe('NotApplicable');
  });

  it('refuses a new element of a profile that is missing or of another class', async () => {
    const { app } = await operationsApp([['m1', model]]);
    const business = archisurance.folders.find((folder) => folder.type === 'business');
    const cases: [string, number, string][] = [
      ['p-missing', 404, 'ObjectNotFound'],
      ['p-role', 400, 'NotApplicable'],
      ['p-other', 400, 'NotApplicable'],
    ];
    for (const [profile, status, code] of cases) {
      const response = await operate(app, {
        type: 'createElement',
        folder: business?.id ?? '',
        elementType: 'BusinessActor',
        id: `id-${profile}`,
        profile,
      });
      expect(response.statusCode, profile).toBe(status);
      expect(response.json<OperationErrorResponse>().code).toBe(code);
      expect((await app.inject({ url: `/api/models/m1/concepts/id-${profile}` })).statusCode).toBe(
        404,
      );
    }
  });

  it('exports the concept with its specialization', async () => {
    const { app } = await operationsApp([['m1', model]]);
    await apply(app, specialize('p-partner'));
    const exported = await app.inject({ url: '/api/models/m1/export' });
    expect(exported.statusCode).toBe(200);
    const saved = loadArchimateFile(new Uint8Array(exported.rawPayload)).model;
    let profiles: unknown;
    visitModel(saved, (object) => {
      if ((object as { id?: string }).id === actor.id) {
        profiles = (object as { profiles?: unknown }).profiles;
      }
    });
    expect(profiles).toEqual(['p-partner']);
  });
});
