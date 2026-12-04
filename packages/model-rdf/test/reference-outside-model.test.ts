// A reference from a model to a resource of another model (issue #325). The mapping refuses it as
// it refuses a reference to a resource that is not stored at all, but by another check: that the
// resource belongs to the model. The test that was titled for this case pointed at a resource
// that is absent, so it could not tell the two apart, and the check could go unnoticed. Here two
// models are stored side by side, and the reference points at a concept that the other one has.

import { createModel, createObject, type ArchimateModel, type Folder } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import { ModelRdfError, modelToTriples, triplesToModel, type RdfTriple } from '../src/index.ts';

const BASE = 'https://synarch.nl/id/';
const M1 = `${BASE}model/m1`;
const M2 = `${BASE}model/m2`;
const MDL = 'https://synarch.nl/ns/modelling#';

/** A model with one actor, shown in one view; the IDs are the same in every model made. */
function smallModel(name: string): ArchimateModel {
  let next = 0;
  const model = createModel(name, { newId: () => `id${String(next++)}` });
  const actor = createObject('BusinessActor', { id: 'actor', name: `Actor of ${name}` });
  const view = createObject('ArchimateDiagramModel', {
    id: 'view',
    name: 'Main',
    children: [
      createObject('DiagramModelArchimateObject', {
        id: 'figure',
        archimateElement: 'actor',
        bounds: createObject('Bounds', { x: 10, y: 20, width: 120, height: 55 }),
      }),
    ],
  });
  const fill = (type: Folder['type'], elements: Folder['elements']) => (folder: Folder) =>
    folder.type === type ? { ...folder, elements } : folder;
  return {
    ...model,
    id: 'model',
    folders: model.folders.map(fill('business', [actor])).map(fill('diagrams', [view])),
  };
}

const stored: readonly RdfTriple[] = [
  ...modelToTriples(smallModel('First'), { baseIri: BASE, modelId: 'm1' }),
  ...modelToTriples(smallModel('Second'), { baseIri: BASE, modelId: 'm2' }),
];

/** The triples with the figure of the first model showing another resource. */
const showing = (resource: string): RdfTriple[] =>
  stored.map((triple) =>
    triple.subject.startsWith(`${M1}/`) && triple.predicate === `${MDL}archimateElement`
      ? { ...triple, object: { termType: 'iri', value: resource } }
      : triple,
  );

function refusal(run: () => unknown): { code: string; subject: string | undefined } | undefined {
  try {
    run();
  } catch (error: unknown) {
    if (error instanceof ModelRdfError) {
      return { code: error.code, subject: error.subject };
    }
    throw error;
  }
  return undefined;
}

describe('a reference from a model to a resource outside it', () => {
  it('reads each of two models stored side by side by itself', () => {
    expect(triplesToModel(stored, M1).model.name).toBe('First');
    expect(triplesToModel(stored, M2).model.name).toBe('Second');
    // What the references below replace: the figure shows the actor of its own model.
    expect(
      stored.filter(
        (triple) => triple.predicate === `${MDL}archimateElement` && triple.subject.startsWith(M1),
      ),
    ).toMatchObject([{ object: { termType: 'iri', value: `${M1}/concept/actor` } }]);
    expect(stored.some((triple) => triple.subject === `${M2}/concept/actor`)).toBe(true);
  });

  it('refuses a reference to a concept that another model has', () => {
    expect(refusal(() => triplesToModel(showing(`${M2}/concept/actor`), M1))).toEqual({
      code: 'UnresolvedReference',
      subject: `${M1}/component/figure`,
    });
    // The other model is not touched by it.
    expect(triplesToModel(showing(`${M2}/concept/actor`), M2).model.name).toBe('Second');
  });

  it('refuses a reference to the other model itself', () => {
    expect(refusal(() => triplesToModel(showing(M2), M1))?.code).toBe('UnresolvedReference');
  });

  it('refuses a reference to a resource that is not stored', () => {
    expect(refusal(() => triplesToModel(showing(`${M1}/concept/gone`), M1))?.code).toBe(
      'UnresolvedReference',
    );
    expect(refusal(() => triplesToModel(showing(`${BASE}model/m3/concept/actor`), M1))?.code).toBe(
      'UnresolvedReference',
    );
  });
});
