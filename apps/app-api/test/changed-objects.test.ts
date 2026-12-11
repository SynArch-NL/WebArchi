// The objects that a change of the whole content of a model changed (`changedObjects`, issue
// #365): computed only for the objects that a deleted or inserted triple belongs to, they are the
// objects whose versions differ when the versions of every object of the model are compared, for
// any change of the triples: of an object's own triples, of those of its properties, features, and
// bendpoints, of the model's metadata, a triple stored twice, and an object added or taken away.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { createObject, type ArchimateModel } from '@webarchi/core';
import {
  modelIri,
  modelToTriples,
  refOf,
  tripleChange,
  type RdfTriple,
  type StoredRdfTriple,
} from '@webarchi/model-rdf';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { changedObjects } from '../src/models/model-replacement.ts';
import type { TargetVersion, VersionedTarget } from '../src/models/operations-contract.ts';
import { objectVersions } from '../src/models/versions.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const BASE_IRI = 'https://example.org/id/';
const MODEL = modelIri(BASE_IRI, 'm1');

/** Archisurance with metadata, and an element with properties and a feature. */
function triplesOfTheModel(): RdfTriple[] {
  const loaded = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
  const model = {
    ...loaded,
    metadata: createObject('Metadata', {
      entries: [createObject('Property', { key: 'k', value: 'v' })],
    }),
    folders: loaded.folders.map((folder) =>
      folder.type === 'business'
        ? {
            ...folder,
            elements: [
              ...folder.elements,
              createObject('BusinessActor', {
                id: 'with-properties',
                properties: [
                  createObject('Property', { key: 'a', value: '1' }),
                  createObject('Property', { key: 'b', value: '2' }),
                ],
                features: [createObject('Feature', { name: 'f', value: 'x' })],
              }),
            ],
          }
        : folder,
    ),
  } as ArchimateModel;
  return modelToTriples(model, { baseIri: BASE_IRI, modelId: 'm1' });
}

/**
 * The same, from the versions of every object of the model, as the answer was computed before
 * the change was followed: every object that the model holds before and after the change, whose
 * version differs.
 */
function byEveryObject(before: readonly RdfTriple[], after: readonly RdfTriple[]): TargetVersion[] {
  const targets = new Map<string, VersionedTarget>([[MODEL, { kind: 'model' }]]);
  for (const { subject } of before) {
    const ref = refOf(MODEL, subject);
    if (ref !== undefined) {
      targets.set(subject, ref);
    }
  }
  const kept = [...new Set(after.map(({ subject }) => subject))].filter((subject) =>
    targets.has(subject),
  );
  const was = objectVersions(kept, before);
  const is = objectVersions(kept, after);
  return kept.flatMap((subject) => {
    const target = targets.get(subject);
    const previous = was.get(subject);
    const version = is.get(subject);
    return target === undefined ||
      previous === undefined ||
      version === undefined ||
      previous === version
      ? []
      : [{ target, version, previous }];
  });
}

const sorted = (versions: readonly TargetVersion[]) =>
  [...versions].sort((one, other) =>
    JSON.stringify(one.target).localeCompare(JSON.stringify(other.target)),
  );

/** A triple with another object: a literal with another value, or another IRI. */
const changed = (triple: RdfTriple): RdfTriple => ({
  ...triple,
  object: { ...triple.object, value: `${triple.object.value}-changed` },
});

describe('the objects that a change of the whole content changed', () => {
  const triples = triplesOfTheModel();

  it('are those whose versions differ among every object of the model', { timeout: 60_000 }, () => {
    // The model holds what the cases need.
    for (const segment of ['/property/', '/feature/', '/bendpoint/', '/metadata']) {
      expect(
        triples.some(({ subject }) => subject.includes(segment)),
        segment,
      ).toBe(true);
    }
    const subjects = [...new Set(triples.map(({ subject }) => subject))];
    const index = (length: number) => fc.nat({ max: length - 1 });
    fc.assert(
      fc.property(
        fc.record({
          deleted: fc.uniqueArray(index(triples.length), { maxLength: 6 }),
          changed: fc.uniqueArray(index(triples.length), { maxLength: 6 }),
          twice: fc.uniqueArray(index(triples.length), { maxLength: 3 }),
          // A triple more of a subject that the model holds, or of a new object.
          added: fc.array(fc.option(index(subjects.length), { nil: undefined }), { maxLength: 3 }),
        }),
        (change) => {
          const stored: StoredRdfTriple[] = [
            ...triples.map((triple, at) => ({ id: `t${String(at)}`, triple })),
            ...change.twice.flatMap((at) => {
              const triple = triples[at];
              return triple === undefined ? [] : [{ id: `twice${String(at)}`, triple }];
            }),
          ];
          const gone = new Set(change.deleted);
          const altered = new Set(change.changed);
          const next: RdfTriple[] = [
            ...triples.flatMap((triple, at) =>
              gone.has(at) ? [] : [altered.has(at) ? changed(triple) : triple],
            ),
            ...change.added.map((at, number) => ({
              subject: at === undefined ? `${MODEL}/concept/id-new` : (subjects[at] ?? MODEL),
              predicate: `${BASE_IRI}added`,
              object: { termType: 'literal' as const, value: String(number), datatype: 'x' },
            })),
          ];
          const before = stored.map(({ triple }) => triple);
          expect(sorted(changedObjects(MODEL, stored, next, tripleChange(stored, next)))).toEqual(
            sorted(byEveryObject(before, next)),
          );
        },
      ),
      { numRuns: 40 },
    );
  });

  it('names an object whose property, feature, or bendpoint changed, and not one added or taken away', () => {
    const property = triples.find(({ subject }) => subject.includes('/property/'));
    const bendpoint = triples.find(({ subject }) => subject.includes('/bendpoint/'));
    const concept = triples.find(({ subject }) => refOf(MODEL, subject)?.kind === 'concept');
    if (property === undefined || bendpoint === undefined || concept === undefined) {
      throw new Error('The model lacks what the case needs');
    }
    const stored = triples.map((triple, at) => ({ id: `t${String(at)}`, triple }));
    const next = [
      ...triples.flatMap((triple) =>
        triple === property || triple === bendpoint
          ? [changed(triple)]
          : triple.subject === concept.subject
            ? []
            : [triple],
      ),
      { ...concept, subject: `${MODEL}/concept/id-new` },
    ];
    const answer = changedObjects(MODEL, stored, next, tripleChange(stored, next));
    expect(sorted(answer)).toEqual(sorted(byEveryObject(triples, next)));
    expect(answer.map(({ target }) => target)).toEqual(
      expect.arrayContaining([
        refOf(MODEL, property.subject.slice(0, property.subject.indexOf('/property/'))),
        refOf(MODEL, bendpoint.subject.slice(0, bendpoint.subject.indexOf('/bendpoint/'))),
      ]),
    );
    expect(answer.map(({ target }) => target)).not.toContainEqual(refOf(MODEL, concept.subject));
    expect(answer.map(({ target }) => target)).not.toContainEqual({
      kind: 'concept',
      id: 'id-new',
    });
  });
});
