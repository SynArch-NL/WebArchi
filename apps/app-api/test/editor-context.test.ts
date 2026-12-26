// What every operation of the editor goes through, whichever module builds it (ADR-0014; #315): the
// checks of the request before anything is read, with their words; the places in a list; and the
// last change of the model.

import { RDF_TERMS, createModel, createObject, type Folder } from '@webarchi/core';
import { modelIri, modelToTriples } from '@webarchi/model-rdf';
import { describe, expect, it } from 'vitest';

import { ListPlaces } from '../src/models/editor/list-places.ts';
import { ARCHI_ID } from '../src/models/mapping.ts';
import type { Operation, OperationErrorResponse } from '../src/models/operations-contract.ts';
import { BASE_IRI, OWNER, operate, operationsApp, versionOf } from './operations-app.ts';

const MODEL = modelIri(BASE_IRI, 'm1');
const actor = { kind: 'concept', id: 'actor' } as const;

/** A model with one actor. */
function smallModel() {
  const model = createModel('Small');
  const elements = [createObject('BusinessActor', { id: 'actor', name: 'Actor' })];
  return {
    ...model,
    folders: model.folders.map((folder): Folder =>
      folder.type === 'business' ? { ...folder, elements } : folder,
    ),
  };
}

describe('what the editor refuses of a request before it reads anything', () => {
  const restoreOf = (object: Record<string, unknown>): Operation => ({
    type: 'restore',
    targets: [{ kind: 'concept', id: 'new' }],
    objects: [
      { container: { kind: 'folder', id: 'f' }, object: { eClass: 'BusinessActor', id: 'other' } },
      { container: { kind: 'folder', id: 'f' }, object: { eClass: 'BusinessActor', ...object } },
    ],
    targetPositions: {},
  });
  const component = { kind: 'component', id: 'd' } as const;

  it.each<[string, Operation, string, string]>([
    [
      'a text in a list of an object that it restores',
      restoreOf({
        id: 'new',
        properties: [
          { eClass: 'Property', key: 'k', value: 'v' },
          { eClass: 'Property', key: 'k', value: 'a\u0001' },
        ],
      }),
      'InvalidText',
      'The restored object 1.properties[1].value holds the character U+0001, which an .archimate file cannot hold',
    ],
    [
      'an object in it that names no class',
      restoreOf({ id: 'new', properties: [{ eClass: 'Prop', key: 'k', value: 'v' }] }),
      'InvalidObject',
      'restored object 1.properties[0] names no class of the metamodel',
    ],
    [
      'a diagram component among the objects to move in the model tree',
      {
        type: 'move',
        moves: [
          { target: actor, expected: 'any', folder: 'f' },
          { target: component, expected: 'any', folder: 'f' },
        ],
      },
      'NotApplicable',
      'component d is a diagram component, which is moved within its view by a view operation',
    ],
    [
      'an object that a move names twice',
      {
        type: 'move',
        moves: [
          { target: actor, expected: 'any', folder: 'f' },
          { target: actor, expected: 'any', folder: 'g' },
        ],
      },
      'InvalidObject',
      'The move names concept actor twice',
    ],
  ])('%s', async (_what, operation, code, message) => {
    const { app, healthyData } = await operationsApp([['m1', smallModel()]]);
    // The first request looks the user and the user's roles up, which are kept from then on.
    await operate(app, operation);
    const before = healthyData.calls();
    const response = await operate(app, operation);
    expect(response.statusCode, response.body).toBe(400);
    expect(response.json<OperationErrorResponse>()).toMatchObject({ code, message });
    expect(healthyData.calls()).toBe(before);
    await app.close();
  });
});

describe('the last change of the model', () => {
  const LAST_CHANGE: readonly string[] = [
    RDF_TERMS.lastChangedBy,
    RDF_TERMS.lastChangedAt,
    RDF_TERMS.lastOperation,
  ];

  it('is that of the latest edit alone', async () => {
    const { app, healthyData } = await operationsApp([['m1', smallModel()]], {
      now: () => new Date('2026-10-11T12:00:00.000Z'),
    });
    const lastChange = () =>
      healthyData
        .stored()
        .map(({ triple }) => triple)
        .filter(({ subject, predicate }) => subject === MODEL && LAST_CHANGE.includes(predicate))
        .map(({ predicate, object }) => [predicate, object.value]);
    for (const operation of [
      { type: 'rename', target: actor, name: 'New' },
      { type: 'setDocumentation', target: actor, documentation: 'New' },
    ] as const) {
      const response = await operate(app, { ...operation, expected: await versionOf(app, actor) });
      expect(response.statusCode, response.body).toBe(200);
      expect(lastChange().sort()).toEqual(
        [
          [RDF_TERMS.lastChangedBy, OWNER],
          [RDF_TERMS.lastChangedAt, '2026-10-11T12:00:00.000Z'],
          [RDF_TERMS.lastOperation, operation.type],
        ].sort(),
      );
    }
    await app.close();
  });

  it('replaces the class of a model without an Archi ID at its first edit, so that a second write meets it', async () => {
    const stored = modelToTriples(smallModel(), { baseIri: BASE_IRI, modelId: 'm1' }).filter(
      ({ subject, predicate }) => subject !== MODEL || predicate !== ARCHI_ID,
    );
    const { app, healthyData } = await operationsApp([], { stored });
    const classes = () =>
      healthyData
        .stored()
        .filter(({ triple }) => triple.subject === MODEL && triple.predicate === RDF_TERMS.type);
    const [before] = classes();
    const response = await operate(app, {
      type: 'rename',
      target: actor,
      name: 'New',
      expected: await versionOf(app, actor),
    });
    expect(response.statusCode, response.body).toBe(200);
    const after = classes();
    expect(after.map(({ triple }) => triple)).toEqual([before?.triple]);
    expect(after[0]?.id).not.toBe(before?.id);
    await app.close();
  });
});

describe('the places of a list', () => {
  it('gives the place that is wanted when it is free, and the end of the list when it is not', () => {
    const places = new ListPlaces(new Map([['list', new Set([0, 1, 4])]]));
    expect(places.claim('list', 2)).toBe(2);
    expect(places.claim('list', 2)).toBe(5);
    expect(places.claim('list')).toBe(6);
    expect(places.claim('other')).toBe(0);
  });

  it('takes a place only when it is free, and says whether it did', () => {
    const places = new ListPlaces(new Map([['list', new Set([0, 1])]]));
    expect(places.claimIfFree('list', 1)).toBe(false);
    expect(places.claimIfFree('list', 3)).toBe(true);
    expect(places.claimIfFree('list', 3)).toBe(false);
    // The refused places took none: the end is after the place taken.
    expect(places.claim('list')).toBe(4);
  });

  it('gives a freed place again, and ends the list after the highest place that remains', () => {
    const places = new ListPlaces(new Map([['list', new Set([0, 1, 7])]]));
    places.release('list', 7);
    expect(places.claim('list')).toBe(2);
    expect(places.claimIfFree('list', 7)).toBe(true);
  });
});
