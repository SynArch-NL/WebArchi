// A relationship that moves to other ends is judged without itself at its old ends (issue #325).
// The rules of a junction look at the relationships that it has already: every concept that leads
// into it must be able to have the relationship to where it leads. A relationship that moves away
// from one side of a junction to the other is no longer at its old side, so the rules must not
// hold it against itself. The model has `from-junction` (junction -> process) and `to-junction`
// (object -> junction-2), both triggering; an object cannot trigger a process. `to-junction` is
// the only relationship of its junction, and `from-junction` leaves a junction that `into-junction`
// (object -> junction) enters, which breaks that rule already, as an imported model can.

import { relationshipsMatrix } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type { OperationErrorResponse, OperationResult } from '../src/models/operations-contract.ts';
import { operate, operationsApp, versionOf } from './operations-app.ts';
import { rulesModel } from './rules-model.ts';

const TRIGGERING = 'TriggeringRelationship';

async function endsOf(app: AppInstance, id: string) {
  const response = await app.inject({ url: `/api/models/m1/concepts/${id}` });
  expect(response.statusCode).toBe(200);
  const { source, target } = response.json<{ source: { id: string }; target: { id: string } }>();
  return { source: source.id, target: target.id };
}

async function move(app: AppInstance, id: string, ends: { source: string; target: string }) {
  const target = { kind: 'concept', id } as const;
  return operate(app, {
    type: 'setConnectionEnds',
    relationships: [{ target, expected: await versionOf(app, target), ends }],
    connections: [],
  });
}

describe('a relationship that moves to other ends', { timeout: 30_000 }, () => {
  it('rests on these rules of the matrix', () => {
    expect(relationshipsMatrix.isValidRelationship('Junction', 'BusinessProcess', TRIGGERING)).toBe(
      true,
    );
    expect(relationshipsMatrix.isValidRelationship('BusinessObject', 'Junction', TRIGGERING)).toBe(
      true,
    );
    expect(
      relationshipsMatrix.isValidRelationship('BusinessObject', 'BusinessProcess', TRIGGERING),
    ).toBe(false);
  });

  it('may move from leaving a junction to entering it: it no longer leads from the junction to its old target', async () => {
    const { app } = await operationsApp([['m1', rulesModel()]]);
    expect(await endsOf(app, 'from-junction')).toEqual({ source: 'junction', target: 'process' });
    // With itself still leaving the junction, the object would have to trigger the process.
    const response = await move(app, 'from-junction', { source: 'object', target: 'junction' });
    expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
    expect(response.json<OperationResult>().changed).toBe(true);
    expect(await endsOf(app, 'from-junction')).toEqual({ source: 'object', target: 'junction' });
  });

  it('may move from entering a junction to leaving it: it no longer leads from its old source into the junction', async () => {
    const { app } = await operationsApp([['m1', rulesModel()]]);
    expect(await endsOf(app, 'to-junction')).toEqual({ source: 'object', target: 'junction-2' });
    // With itself still entering the junction, the object would have to trigger the process.
    const response = await move(app, 'to-junction', { source: 'junction-2', target: 'process' });
    expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
    expect(await endsOf(app, 'to-junction')).toEqual({ source: 'junction-2', target: 'process' });
  });

  it('is still held to the relationships of the junction that stay', async () => {
    const { app } = await operationsApp([['m1', rulesModel()]]);
    // A relationship elsewhere, from one actor to another.
    const created = await operate(app, {
      type: 'createRelationship',
      relationshipType: TRIGGERING,
      source: 'actor-0',
      target: 'actor-1',
      id: 'elsewhere',
    });
    expect(created.statusCode, JSON.stringify(created.json())).toBe(200);
    // The junction keeps `from-junction`, which leads on to the process: an object does not
    // trigger a process, so nothing may lead from the object into the junction. An actor does.
    const refused = await move(app, 'elsewhere', { source: 'object', target: 'junction' });
    expect(refused.statusCode).toBe(400);
    expect(refused.json<OperationErrorResponse>().code).toBe('InvalidRelationship');
    expect(await endsOf(app, 'elsewhere')).toEqual({ source: 'actor-0', target: 'actor-1' });
    const allowed = await move(app, 'elsewhere', { source: 'actor-0', target: 'junction' });
    expect(allowed.statusCode, JSON.stringify(allowed.json())).toBe(200);
    expect(await endsOf(app, 'elsewhere')).toEqual({ source: 'actor-0', target: 'junction' });
  });
});
