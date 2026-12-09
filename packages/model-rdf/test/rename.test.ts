// A stored object under a new Archi ID (issue #372): the triples that `idChangeOf` gives are those
// that the mapping gives the model in which the object has the new ID and every reference follows
// it, for an object of every class with an ID in the reference models; and the IDs that no new
// object may have, which a model stored before the rule of issue #326 holds, are renamed both ways.

import {
  ARCHI_MODEL_VERSION,
  compareModels,
  visitModel,
  withIdsRenamed,
  type ArchimateModel,
} from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import {
  classMapping,
  idChangeOf,
  modelIri,
  modelToTriples,
  triplesToModel,
  type ArchiIdKind,
  type RdfTriple,
} from '../src/index.ts';
import { REFERENCE_FILES, loadReferenceModel } from './reference-models.ts';

const BASE_IRI = 'https://synarch.nl/id/';
const MODEL_ID = 'm1';
const MODEL_IRI = modelIri(BASE_IRI, MODEL_ID);

const key = (triple: RdfTriple) => JSON.stringify(triple);
const sorted = (triples: readonly RdfTriple[]) => triples.map(key).sort();

const triplesOf = (model: ArchimateModel) =>
  modelToTriples(model, { baseIri: BASE_IRI, modelId: MODEL_ID });

/** The first object of every class with an ID, but the model, each with the kind of its IRI. */
function oneOfEachClass(model: ArchimateModel): { id: string; kind: ArchiIdKind }[] {
  const found = new Map<string, { id: string; kind: ArchiIdKind }>();
  visitModel(model, (object) => {
    const { id } = object as { id?: unknown };
    if (typeof id !== 'string') {
      return;
    }
    const { iriKind } = classMapping(object.eClass);
    if (iriKind !== undefined && iriKind !== 'model' && !found.has(object.eClass)) {
      found.set(object.eClass, { id, kind: iriKind });
    }
  });
  return [...found.values()];
}

describe('an object under a new ID', () => {
  it.each(REFERENCE_FILES)(
    'has the triples of the model in which it has the new ID: %s',
    (_name, url) => {
      const { model } = loadReferenceModel(url);
      const before = triplesOf(model);
      const objects = oneOfEachClass(model);
      expect(objects.length).toBeGreaterThan(0);
      for (const { id, kind } of objects) {
        const to = `id-renamed-${id}`;
        const change = idChangeOf(MODEL_IRI, { kind, from: id, to });
        const renamed = before.map(change.triple);
        const expected = triplesOf(withIdsRenamed(model, new Map([[id, to]])));
        expect(sorted(renamed), id).toEqual(sorted(expected));
        // Nothing names the object by its old IRI any more.
        expect(
          renamed.filter(
            ({ subject, object }) =>
              subject.startsWith(`${change.from}/`) ||
              subject === change.from ||
              object.value === change.from ||
              object.value.startsWith(`${change.from}/`),
          ),
          id,
        ).toEqual([]);
      }
    },
  );

  const archisurance = loadReferenceModel(REFERENCE_FILES[0]?.[1] ?? new URL('file:///')).model;

  it.each(['.', '..', 'a'.repeat(201), 'a b', 'a/b', '%2E'])(
    'takes an ID that no new object may have, and gives it back: %j',
    (stored) => {
      const before = triplesOf(archisurance);
      for (const { id, kind } of oneOfEachClass(archisurance)) {
        const away = idChangeOf(MODEL_IRI, { kind, from: id, to: stored }).triple;
        const odd = before.map(away);
        // What the triples read as is the model with the ID, as a model stored before the rule.
        const read = triplesToModel(odd, MODEL_IRI).model;
        expect(
          compareModels(read, {
            ...withIdsRenamed(archisurance, new Map([[id, stored]])),
            version: ARCHI_MODEL_VERSION,
          }),
          id,
        ).toEqual([]);
        const back = idChangeOf(MODEL_IRI, { kind, from: stored, to: id }).triple;
        expect(sorted(odd.map(back)), id).toEqual(sorted(before));
      }
    },
  );

  it('leaves a triple that names no object of the change as it is', () => {
    const triple: RdfTriple = {
      subject: `${MODEL_IRI}/concept/ab`,
      predicate: 'https://synarch.nl/ns/modelling#name',
      object: { termType: 'literal', value: 'a', datatype: 'x' },
    };
    const change = idChangeOf(MODEL_IRI, { kind: 'concept', from: 'a', to: 'b' });
    expect(change.triple(triple)).toBe(triple);
    // An object of another kind with the same ID is another IRI.
    const folder = { ...triple, subject: `${MODEL_IRI}/folder/a` };
    expect(change.triple(folder)).toBe(folder);
  });
});
