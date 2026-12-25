// The validation route (iteration 16): the issues of Archi's Validator in a stored model, read as
// the export reads the model, with the installed relationship rules, the asked checks, the model's
// last change, and its error paths. The checks themselves are tested in packages/core.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import {
  RELATIONSHIP_KEY_LETTERS,
  RelationshipsMatrix,
  VALIDATION_CHECKS,
  validateModel,
  visitModel,
  type ArchimateModel,
} from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { ValidationResponse } from '../src/models/read-contract.ts';
import type { ConceptTarget } from '../src/models/operations-contract.ts';
import { lookUpOwner } from './fixed-owner.ts';
import { operate, operationsApp, pastAuthorization, versionOf } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

function firstOf(model: ArchimateModel, className: string): string {
  let found = '';
  visitModel(model, (object) => {
    if (found === '' && object.eClass === className) {
      found = (object as unknown as { id: string }).id;
    }
  });
  return found;
}

function reportedCalls(header: unknown): number {
  const match = /healthydata;dur=[\d.]+;desc="(\d+) calls"/.exec(String(header));
  return match === null ? Number.NaN : Number(match[1]);
}

describe('the validation route', { timeout: 20_000 }, () => {
  it("answers the issues of Archi's Validator, as the checks find them in the model", async () => {
    const at = new Date('2026-10-17T10:00:00.000Z');
    const { app } = await operationsApp([['m1', archisurance]], { now: () => at });
    const response = await app.inject({ url: '/api/models/m1/validation' });
    expect(response.statusCode).toBe(200);
    const body = response.json<ValidationResponse>();
    expect(body.checks).toEqual([...VALIDATION_CHECKS]);
    expect(body.validatedAt).toBe(at.toISOString());
    // The same issues as the checks find in the file, the stored model being the file's.
    expect(body.issues).toEqual(JSON.parse(JSON.stringify(validateModel(archisurance))));
    expect(body.issues.filter((issue) => issue.check === 'nesting')).toHaveLength(64);
    expect(body.issues.filter((issue) => issue.check === 'duplicateElements')).toHaveLength(8);
    // An imported model has no last change.
    expect(body.lastChange).toBeUndefined();
  });

  it('runs only the asked checks, in their order', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const response = await app.inject({
      url: '/api/models/m1/validation?checks=duplicateElements&checks=nesting',
    });
    expect(response.statusCode).toBe(200);
    const body = response.json<ValidationResponse>();
    expect(body.checks).toEqual(['nesting', 'duplicateElements']);
    expect(new Set(body.issues.map((issue) => issue.check))).toEqual(
      new Set(['nesting', 'duplicateElements']),
    );

    const one = await app.inject({ url: '/api/models/m1/validation?checks=emptyViews' });
    expect(one.json<ValidationResponse>()).toMatchObject({ checks: ['emptyViews'], issues: [] });
  });

  it('checks the relationships with the installed rules', async () => {
    const empty = new RelationshipsMatrix({}, RELATIONSHIP_KEY_LETTERS);
    const { app } = await operationsApp([['m1', archisurance]], {
      rules: () => Promise.resolve(empty),
    });
    const response = await app.inject({ url: '/api/models/m1/validation?checks=invalidRelations' });
    const body = response.json<ValidationResponse>();
    // No relationship is allowed by an empty matrix.
    expect(body.issues).toHaveLength(176);
    expect(body.issues[0]).toMatchObject({ check: 'invalidRelations', level: 'error' });
  });

  it('answers 503 when the rules are not loaded', async () => {
    const { app } = await operationsApp([['m1', archisurance]], {
      rules: () => Promise.reject(new Error('not loaded')),
      grantedButGone: ['no-such-model'],
    });
    const response = await app.inject({ url: '/api/models/m1/validation' });
    expect(response.statusCode).toBe(503);
    expect(response.json<{ code: string }>().code).toBe('MetamodelUnavailable');
    // A model that is not there is not found, also while the rules are not loaded.
    const unknown = await app.inject({ url: '/api/models/no-such-model/validation' });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json<{ code: string }>().code).toBe('ModelNotFound');
  });

  it('answers the last change of the model that it validated', async () => {
    const at = new Date('2026-10-17T11:00:00.000Z');
    const { app } = await operationsApp([['m1', archisurance]], { now: () => at });
    const actor: ConceptTarget = { kind: 'concept', id: firstOf(archisurance, 'BusinessActor') };
    const renamed = await operate(app, {
      type: 'rename',
      target: actor,
      name: 'Renamed',
      expected: await versionOf(app, actor),
    });
    expect(renamed.statusCode).toBe(200);
    const body = (
      await app.inject({ url: '/api/models/m1/validation' })
    ).json<ValidationResponse>();
    expect(body.lastChange).toMatchObject({ at: at.toISOString(), operation: 'rename' });
  });

  it('only reads, in a bounded number of Trilibre calls', async () => {
    const { app, healthyData } = await operationsApp([['m1', archisurance]]);
    await lookUpOwner(app);
    const before = healthyData.stored().length;
    const calls = healthyData.calls();
    const response = await app.inject({ url: '/api/models/m1/validation' });
    expect(response.statusCode).toBe(200);
    expect(healthyData.stored()).toHaveLength(before);
    // The model's own triples, its subjects in pages of 1000, and its own triples again.
    const subjects = new Set(healthyData.stored().map(({ triple }) => triple.subject)).size;
    const bound = 2 + Math.ceil(subjects / 1000);
    const reported = reportedCalls(response.headers['server-timing']);
    expect(reported).toBe(healthyData.calls() - calls);
    expect(reported).toBeLessThanOrEqual(bound);
  });

  it('answers 404 for an unknown model and 400 for an unknown check or ID', async () => {
    const built = await operationsApp([['m1', archisurance]], {
      grantedButGone: ['no-such-model'],
    });
    const { app } = built;
    const unknown = await app.inject({ url: '/api/models/no-such-model/validation' });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json<{ code: string }>().code).toBe('ModelNotFound');

    const check = await app.inject({ url: '/api/models/m1/validation?checks=spelling' });
    expect(check.statusCode).toBe(400);
    expect(check.json<{ code: string }>().code).toBe('InvalidRequest');

    // Nobody has a role on an ID that cannot be one: the authorization refuses it before the
    // contract does.
    const url = '/api/models/a%20b/validation';
    expect((await app.inject({ url })).statusCode).toBe(403);
    await pastAuthorization(built, async () => {
      const id = await app.inject({ url });
      expect(id.statusCode).toBe(400);
      expect(id.json<{ code: string }>().code).toBe('InvalidRequest');
    });
  });
});
