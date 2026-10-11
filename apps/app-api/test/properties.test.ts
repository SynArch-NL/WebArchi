// The properties of concepts, folders, views, and the model (ADR-0014), as Archi's
// UserPropertiesSection edits them: add at an index or at the end, change key and value, remove,
// move, and sort by key, each with its inverse; keys may repeat, and properties are named by their
// place in the list.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { RDF_FEATURES, visitModel, type ModelObject } from '@webarchi/core';
import { modelIri, resourceIri } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  Operation,
  OperationErrorResponse,
  OperationResult,
  Target,
} from '../src/models/operations-contract.ts';
import type { KeyValue } from '../src/models/read-contract.ts';
import { BASE_IRI, operate, operationsApp, routeOf, versionOf } from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

function firstOf(className: string): string {
  let found = '';
  visitModel(archisurance, (object: ModelObject) => {
    if (found === '' && object.eClass === className) {
      found = (object as unknown as { id: string }).id;
    }
  });
  return found;
}

const concept: Target = { kind: 'concept', id: firstOf('BusinessActor') };

async function propertiesOf(app: AppInstance, target: Target): Promise<KeyValue[]> {
  const body = (await app.inject({ url: routeOf(target) })).json<{
    properties?: KeyValue[];
    view?: { properties?: Partial<KeyValue>[] };
  }>();
  // A view's read model holds them in the view object, in the form of the in-memory model.
  return (
    body.properties ??
    (body.view?.properties ?? []).map(({ key, value }) => ({ key: key ?? '', value: value ?? '' }))
  );
}

/** Applies an operation that the test expects to succeed, with the version read just before. */
async function apply(
  app: AppInstance,
  build: (expected: string) => Operation,
  target: Target = concept,
): Promise<OperationResult> {
  const response = await operate(app, build(await versionOf(app, target)));
  expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
  return response.json<OperationResult>();
}

const add =
  (key: string, value: string, index?: number, target: Target = concept) =>
  (expected: string) =>
    ({
      type: 'addProperty',
      target,
      key,
      value,
      ...(index === undefined ? {} : { index }),
      expected,
    }) as const;

describe('properties', { timeout: 20_000 }, () => {
  it('adds properties at the end and at an index, and keys may repeat', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const before = await propertiesOf(app, concept);
    await apply(app, add('b', '2'));
    await apply(app, add('a', '1', before.length));
    await apply(app, add('b', 'again'));
    expect((await propertiesOf(app, concept)).slice(before.length)).toEqual([
      { key: 'a', value: '1' },
      { key: 'b', value: '2' },
      { key: 'b', value: 'again' },
    ]);
  });

  it('undoes each property operation with its inverse, back to the earlier version', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    await apply(app, add('one', '1'));
    await apply(app, add('two', '2'));
    await apply(app, add('three', '3'));
    const start = await propertiesOf(app, concept);
    const startVersion = await versionOf(app, concept);
    const last = start.length - 1;
    const operations: ((expected: string) => Operation)[] = [
      add('four', '4', 0),
      (expected) => ({
        type: 'setProperty',
        target: concept,
        index: last,
        key: 'drie',
        value: 'III',
        expected,
      }),
      (expected) => ({ type: 'removeProperty', target: concept, index: last, expected }),
      (expected) => ({ type: 'moveProperty', target: concept, from: last, to: 0, expected }),
      (expected) => ({ type: 'sortProperties', target: concept, expected }),
      (expected) => ({
        type: 'setProperties',
        target: concept,
        properties: [{ key: 'only', value: 'one' }],
        expected,
      }),
    ];
    for (const build of operations) {
      const result = await apply(app, build);
      expect(result.changed).toBe(true);
      const undone = await operate(app, result.inverse);
      expect(undone.statusCode, JSON.stringify(result.inverse)).toBe(200);
      expect(await propertiesOf(app, concept)).toEqual(start);
      expect(await versionOf(app, concept)).toBe(startVersion);
    }
  });

  it('sorts by key, and a list in order changes nothing', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    await apply(app, (expected) => ({
      type: 'setProperties',
      target: concept,
      properties: [
        { key: 'beta', value: '2' },
        { key: 'Alpha', value: '1' },
        { key: 'gamma', value: '3' },
      ],
      expected,
    }));
    await apply(app, (expected) => ({ type: 'sortProperties', target: concept, expected }));
    expect((await propertiesOf(app, concept)).map(({ key }) => key)).toEqual([
      'Alpha',
      'beta',
      'gamma',
    ]);
    const again = await apply(app, (expected) => ({
      type: 'sortProperties',
      target: concept,
      expected,
    }));
    expect(again.changed).toBe(false);
  });

  it('names properties by their place, also after a move', async () => {
    const { app, healthyData } = await operationsApp([['m1', archisurance]]);
    await apply(app, (expected) => ({
      type: 'setProperties',
      target: concept,
      properties: [
        { key: 'first', value: '1' },
        { key: 'second', value: '2' },
      ],
      expected,
    }));
    await apply(app, (expected) => ({
      type: 'moveProperty',
      target: concept,
      from: 1,
      to: 0,
      expected,
    }));
    const keyPredicate = (RDF_FEATURES['Property.key'] as { predicate: string }).predicate;
    const owner = resourceIri(modelIri(BASE_IRI, 'm1'), 'concept', concept.id);
    const keyAt = (index: number) =>
      healthyData
        .stored()
        .find(
          ({ triple }) =>
            triple.subject === `${owner}/property/${String(index)}` &&
            triple.predicate === keyPredicate,
        )?.triple.object.value;
    expect([keyAt(0), keyAt(1)]).toEqual(['second', 'first']);
  });

  it('edits the properties of a folder, a view, and the model', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    for (const target of [
      { kind: 'folder', id: firstOf('Folder') },
      { kind: 'view', id: firstOf('ArchimateDiagramModel') },
      { kind: 'model' },
    ] as const) {
      const before = await propertiesOf(app, target);
      await apply(app, add('edited', 'yes', undefined, target), target);
      expect(await propertiesOf(app, target), target.kind).toEqual([
        ...before,
        { key: 'edited', value: 'yes' },
      ]);
    }
  });

  it('answers 400 InvalidIndex for a place beyond the list', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const size = (await propertiesOf(app, concept)).length;
    for (const operation of [
      add('x', 'y', size + 1),
      (expected: string) => ({ type: 'removeProperty', target: concept, index: size, expected }),
      (expected: string) => ({
        type: 'moveProperty',
        target: concept,
        from: 0,
        to: size + 5,
        expected,
      }),
    ] as ((expected: string) => Operation)[]) {
      const response = await operate(app, operation(await versionOf(app, concept)));
      expect(response.statusCode).toBe(400);
      expect(response.json<OperationErrorResponse>().code).toBe('InvalidIndex');
    }
  });

  it('answers 409 when the properties changed since they were read', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const read = await versionOf(app, concept);
    await apply(app, add('first', 'writer'));
    const response = await operate(app, add('second', 'writer')(read));
    expect(response.statusCode).toBe(409);
    expect(response.json<OperationErrorResponse>().code).toBe('ConflictingChange');
  });
});
