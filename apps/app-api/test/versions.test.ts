// The versions of many objects in one pass (issue #359): each is the version that the object
// alone gets, also for the model with its metadata, for objects that own properties, features,
// and bendpoints, and for an object that the triples do not hold. And what the version of an
// object says of the order of its lists: nothing for its features, all for the others (issue #645).

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import {
  archiIdOwnerOf,
  modelIri,
  modelToTriples,
  objectsToTriples,
  resourceIri,
  type RdfTriple,
} from '@webarchi/model-rdf';
import { createObject, type ArchimateModel, type ModelObject } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import { contentVersion, objectVersion, objectVersions } from '../src/models/versions.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const BASE_IRI = 'https://example.org/id/';

describe('the versions of many objects', () => {
  it('are those of each object alone', () => {
    const loaded = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
    // Archisurance with metadata, and an element with properties and features.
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
                  features: [
                    createObject('Feature', { name: 'f', value: 'x' }),
                    createObject('Feature', { name: 'e', value: 'y' }),
                  ],
                }),
              ],
            }
          : folder,
      ),
    } as ArchimateModel;
    const triples = modelToTriples(model, { baseIri: BASE_IRI, modelId: 'm1' });
    const iri = modelIri(BASE_IRI, 'm1');
    const owners = [
      iri,
      ...new Set(triples.flatMap(({ subject }) => archiIdOwnerOf(iri, subject) ?? [])),
      `${iri}/concept/none`,
    ];
    // Objects that own resources without an Archi ID are among them.
    expect(triples.some(({ subject }) => subject.includes('/property/'))).toBe(true);
    expect(triples.some(({ subject }) => subject.includes('/feature/'))).toBe(true);
    expect(triples.some(({ subject }) => subject.includes('/bendpoint/'))).toBe(true);
    expect(triples.some(({ subject }) => subject.startsWith(`${iri}/metadata`))).toBe(true);

    const versions = objectVersions(owners, triples);

    expect(versions.size).toBe(owners.length);
    for (const owner of owners) {
      expect(versions.get(owner), owner).toBe(objectVersion(owner, triples));
    }
  });
});

describe('the version of an object with lists', () => {
  const element = resourceIri(modelIri(BASE_IRI, 'm1'), 'concept', 'a');
  const line = resourceIri(modelIri(BASE_IRI, 'm1'), 'component', 'line');
  type Pair = readonly [string, string];
  const written = (object: ModelObject) =>
    objectsToTriples([{ object }], { baseIri: BASE_IRI, modelId: 'm1' });
  const withFeatures = (...features: Pair[]) =>
    written(
      createObject('BusinessActor', {
        id: 'a',
        name: 'A',
        features: features.map(([name, value]) => createObject('Feature', { name, value })),
      }),
    );
  const withProperties = (...properties: Pair[]) =>
    written(
      createObject('BusinessActor', {
        id: 'a',
        name: 'A',
        properties: properties.map(([key, value]) => createObject('Property', { key, value })),
      }),
    );
  /** The version by each of the functions that give one, which agree on an object alone. */
  const versionsOf = (owner: string, triples: readonly RdfTriple[]) => {
    const version = objectVersion(owner, triples);
    expect(objectVersions([owner], triples).get(owner)).toBe(version);
    expect(contentVersion(triples)).toBe(version);
    return version;
  };
  const featuresVersion = (...features: Pair[]) => versionsOf(element, withFeatures(...features));

  const [A, B, C]: Pair[] = [
    ['a', '1'],
    ['b', '2'],
    ['c', '3'],
  ] as const;

  it('is the same whatever the order of its features', () => {
    const version = featuresVersion(A, B, C);
    for (const order of [
      [A, C, B],
      [B, A, C],
      [B, C, A],
      [C, A, B],
      [C, B, A],
    ]) {
      expect(featuresVersion(...order), order.map(([name]) => name).join()).toBe(version);
    }
  });

  it('differs when a feature has another value or name, goes, or comes', () => {
    const versions = [
      featuresVersion(),
      featuresVersion(A),
      featuresVersion(B),
      featuresVersion(A, B),
      featuresVersion(B, A, C),
      // The values of two features exchanged, and a value that is the name of the other.
      featuresVersion(['a', '2'], ['b', '1']),
      featuresVersion(['a', 'b'], ['b', 'a']),
    ];
    expect(new Set(versions).size).toBe(versions.length);
  });

  it('tells which of two features of one name comes first, as the first one counts', () => {
    const first: Pair = ['a', '1'];
    const second: Pair = ['a', '2'];
    const version = featuresVersion(first, second, B);
    expect(featuresVersion(second, first, B)).not.toBe(version);
    expect(featuresVersion(B, first, second)).toBe(version);
    expect(featuresVersion(first, B, second)).toBe(version);
  });

  it('goes by the places of two features of one name, and not by the order in which the triples come', () => {
    const triples = withFeatures(['a', '1'], ['a', '2'], B);
    expect(versionsOf(element, triples.toReversed())).toBe(versionsOf(element, triples));
  });

  it('keeps the order of more than ten features of one name', () => {
    const many = Array.from({ length: 12 }, (_, index): Pair => ['a', String(index)]);
    expect(featuresVersion(B, ...many)).toBe(featuresVersion(...many, B));
  });

  it('follows the order of its properties and its bendpoints, which the user sees', () => {
    expect(versionsOf(element, withProperties(A, B))).not.toBe(
      versionsOf(element, withProperties(B, A)),
    );
    const bent = (...xs: number[]) =>
      versionsOf(
        line,
        written(
          createObject('DiagramModelConnection', {
            id: 'line',
            bendpoints: xs.map((startX) => createObject('DiagramModelBendpoint', { startX })),
          }),
        ),
      );
    expect(bent(1, 2)).not.toBe(bent(2, 1));
  });

  it('is the hash of its triples as stored when its features stand in the order of their names', () => {
    // So a client that read the object before the features had an order in a version (#645) still
    // names its version, but for an object with features in another order.
    const plain = (triples: readonly RdfTriple[]) =>
      createHash('sha256')
        .update(
          triples
            .map(({ subject, predicate, object }) =>
              JSON.stringify([
                subject,
                predicate,
                object.termType,
                object.value,
                object.termType === 'literal' ? object.datatype : null,
              ]),
            )
            .sort()
            .join('\n'),
        )
        .digest('hex')
        .slice(0, 32);
    for (const triples of [
      withFeatures(),
      withFeatures(B),
      withFeatures(A, B, C),
      withProperties(B, A),
    ]) {
      expect(versionsOf(element, triples)).toBe(plain(triples));
    }
    expect(versionsOf(element, withFeatures(B, A))).not.toBe(plain(withFeatures(B, A)));
  });
});
