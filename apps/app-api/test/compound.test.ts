// Compound operations and concurrent edits (ADR-0014): several operations as one edit in one
// transaction, as Archi's CompoundCommand, each seeing the ones before it; and two edits at the same
// moment, of which only a conflict on the client's own versions reaches the client.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { RDF_TERMS, isElementType, visitModel, type ModelObject } from '@webarchi/core';
import { modelIri } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  ConceptTarget,
  Operation,
  OperationErrorResponse,
  OperationResult,
  SingleOperation,
} from '../src/models/operations-contract.ts';
import type { ConceptDetails, FolderResponse } from '../src/models/read-contract.ts';
import { BASE_IRI, exists, operate, operationsApp, routeOf, versionOf } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

const actors: ConceptTarget[] = [];
visitModel(archisurance, (object: ModelObject) => {
  if (object.eClass === 'BusinessActor' && actors.length < 3) {
    actors.push({ kind: 'concept', id: (object as unknown as { id: string }).id });
  }
});
const [first, second, third] = actors as [ConceptTarget, ConceptTarget, ConceptTarget];
const business =
  (archisurance.folders.find((folder) => folder.type === 'business') as { id: string } | undefined)
    ?.id ?? '';

async function apply(app: AppInstance, operation: Operation): Promise<OperationResult> {
  const response = await operate(app, operation);
  expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
  return response.json<OperationResult>();
}

async function nameOf(app: AppInstance, target: ConceptTarget): Promise<string> {
  return (await app.inject({ url: routeOf(target) })).json<ConceptDetails>().name;
}

const rename = async (
  app: AppInstance,
  target: ConceptTarget,
  name: string,
): Promise<SingleOperation> => ({
  type: 'rename',
  target,
  name,
  expected: await versionOf(app, target),
});

describe('compound operations', { timeout: 20_000 }, () => {
  it('applies several operations in one edit, with one last change', async () => {
    const { app, healthyData } = await operationsApp([['m1', archisurance]]);
    const result = await apply(app, {
      type: 'compound',
      operations: [await rename(app, first, 'One'), await rename(app, second, 'Two')],
    });
    expect([await nameOf(app, first), await nameOf(app, second)]).toEqual(['One', 'Two']);
    expect(result.versions.map(({ target }) => target)).toEqual([first, second]);
    expect(result.lastChange?.operation).toBe('compound');
    const model = modelIri(BASE_IRI, 'm1');
    const operations = healthyData
      .stored()
      .filter(
        ({ triple }) => triple.subject === model && triple.predicate === RDF_TERMS.lastOperation,
      );
    expect(operations.map(({ triple }) => triple.object.value)).toEqual(['compound']);
  });

  it('undoes a compound with its inverse, in reverse order, back to the earlier versions', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const before = await Promise.all(actors.map((target) => versionOf(app, target)));
    const result = await apply(app, {
      type: 'compound',
      operations: [
        await rename(app, first, 'Renamed'),
        { type: 'createFolder', parent: business, id: 'id-folder', name: 'Moved here' },
        {
          type: 'move',
          moves: [{ target: second, expected: await versionOf(app, second), folder: 'id-folder' }],
        },
        {
          type: 'addProperty',
          target: third,
          key: 'k',
          value: 'v',
          expected: await versionOf(app, third),
        },
      ],
    });
    expect(result.inverse).toMatchObject({
      type: 'compound',
      operations: [
        { type: 'removeProperty' },
        { type: 'move' },
        { type: 'delete' },
        { type: 'rename' },
      ],
    });
    await apply(app, result.inverse);
    expect(await Promise.all(actors.map((target) => versionOf(app, target)))).toEqual(before);
    expect(await exists(app, { kind: 'folder', id: 'id-folder' })).toBe(false);
  });

  it('builds each operation on the ones before it', async () => {
    const { app, healthyData } = await operationsApp([['m1', archisurance]]);
    await apply(app, {
      type: 'compound',
      operations: [
        { type: 'createFolder', parent: business, id: 'id-target', name: 'Target' },
        { type: 'createElement', folder: 'id-target', elementType: 'BusinessActor', id: 'id-a' },
        { type: 'createElement', folder: 'id-target', elementType: 'BusinessRole', id: 'id-b' },
        {
          type: 'move',
          moves: [{ target: first, expected: await versionOf(app, first), folder: 'id-target' }],
        },
      ],
    });
    const items = (
      await app.inject({ url: routeOf({ kind: 'folder', id: 'id-target' }) })
    ).json<FolderResponse>().items;
    expect(items.map((item) => item.id).sort()).toEqual(['id-a', 'id-b', first.id].sort());
    // Every create and move took the next place of the folder.
    const model = modelIri(BASE_IRI, 'm1');
    const positions = healthyData
      .stored()
      .filter(
        ({ triple }) =>
          triple.predicate === RDF_TERMS.position &&
          ['id-a', 'id-b', first.id].some((id) => triple.subject === `${model}/concept/${id}`),
      )
      .map(({ triple }) => triple.object.value)
      .sort();
    expect(positions).toEqual(['0', '1', '2']);
  });

  it('reads every stored subject once, however many operations see it', async () => {
    const { app, healthyData } = await operationsApp([['m1', archisurance]]);
    const targets: ConceptTarget[] = [];
    visitModel(archisurance, (object: ModelObject) => {
      if (isElementType(object.eClass) && targets.length < 10) {
        targets.push({ kind: 'concept', id: (object as unknown as { id: string }).id });
      }
    });
    const operations = await Promise.all(
      targets.map((target, index) => rename(app, target, `Renamed ${String(index)}`)),
    );
    const before = healthyData.calls();
    await apply(app, { type: 'compound', operations });
    // Per rename its own triples and what it owns; the model once; the dry run and the commit.
    expect(healthyData.calls() - before).toBeLessThanOrEqual(2 * targets.length + 3);
  });

  it('changes nothing when one of its operations fails', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const stale = await rename(app, second, 'Stale');
    await apply(app, await rename(app, second, 'In between'));
    const response = await operate(app, {
      type: 'compound',
      operations: [await rename(app, first, 'Not kept'), stale],
    });
    expect(response.statusCode).toBe(409);
    expect(response.json<OperationErrorResponse>().conflicts?.[0]?.target).toEqual(second);
    expect(await nameOf(app, first)).not.toBe('Not kept');
  });

  it('writes nothing on a dry run, and changes nothing when nothing changes', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const name = await nameOf(app, first);
    const dryRun = await operate(
      app,
      { type: 'compound', operations: [await rename(app, first, 'Dry')] },
      { dryRun: true },
    );
    expect(dryRun.json<OperationResult>()).toMatchObject({ dryRun: true, changed: true });
    expect(await nameOf(app, first)).toBe(name);
    const unchanged = await apply(app, {
      type: 'compound',
      operations: [await rename(app, first, name)],
    });
    expect(unchanged.changed).toBe(false);
  });
});

describe('concurrent edits', { timeout: 20_000 }, () => {
  it('lets one of two edits of the same version through, and answers the other 409', async () => {
    const { app } = await operationsApp([['m1', archisurance]], { latencyMs: 5 });
    const expected = await versionOf(app, first);
    const responses = await Promise.all(
      ['Left', 'Right'].map((name) =>
        operate(app, { type: 'rename', target: first, name, expected }),
      ),
    );
    expect(responses.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    const winner = responses.findIndex((response) => response.statusCode === 200);
    const loser = responses.find((response) => response.statusCode === 409);
    expect(loser?.json<OperationErrorResponse>().code).toBe('ConflictingChange');
    // The stored name is the one of the edit that went through.
    expect(await nameOf(app, first)).toBe(['Left', 'Right'][winner]);
  });

  it('serialises the first edits of a model without a last change, such as a new import', async () => {
    // A commits between the reads of B and the dry run of B: only a triple that B read and deletes
    // can tell B that its reads are stale. A new import has no last change to delete.
    const create = (id: string): Operation => ({
      type: 'createElement',
      folder: business,
      elementType: 'BusinessActor',
      id,
    });
    let between: Promise<number> | undefined;
    const late: { app?: AppInstance } = {};
    const { app, healthyData } = await operationsApp([['m1', archisurance]], {
      beforeDryRun: async () => {
        if (between === undefined && late.app !== undefined) {
          between = operate(late.app, create('id-first')).then((response) => response.statusCode);
          await between;
        }
      },
    });
    late.app = app;
    const model = modelIri(BASE_IRI, 'm1');
    const second = await operate(app, create('id-second'));
    expect([await between, second.statusCode]).toEqual([200, 200]);
    const positionOf = (id: string) =>
      healthyData
        .stored()
        .find(
          ({ triple }) =>
            triple.subject === `${model}/concept/${id}` && triple.predicate === RDF_TERMS.position,
        )?.triple.object.value;
    expect(positionOf('id-first')).not.toBe(positionOf('id-second'));
    const lastChanges = healthyData
      .stored()
      .filter(
        ({ triple }) => triple.subject === model && triple.predicate === RDF_TERMS.lastOperation,
      );
    expect(lastChanges).toHaveLength(1);
    const classes = healthyData
      .stored()
      .filter(
        ({ triple }) =>
          triple.subject === model &&
          triple.predicate === RDF_TERMS.type &&
          triple.object.value === RDF_TERMS.modelClass,
      );
    expect(classes).toHaveLength(1);
  });

  it('lets two edits of different objects through, although both change the model', async () => {
    const { app } = await operationsApp([['m1', archisurance]], { latencyMs: 5 });
    const responses = await Promise.all([
      operate(app, await rename(app, first, 'First at once')),
      operate(app, await rename(app, second, 'Second at once')),
    ]);
    expect(responses.map((response) => response.statusCode)).toEqual([200, 200]);
    expect([await nameOf(app, first), await nameOf(app, second)]).toEqual([
      'First at once',
      'Second at once',
    ]);
  });
});
