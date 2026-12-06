// The versions of many objects in one pass (issue #359): each is the version that the object
// alone gets, also for the model with its metadata, for objects that own properties, features,
// and bendpoints, and for an object that the triples do not hold.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { archiIdOwnerOf, modelIri, modelToTriples } from '@webarchi/model-rdf';
import { createObject, type ArchimateModel } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import { objectVersion, objectVersions } from '../src/models/versions.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const BASE_IRI = 'https://example.org/id/';

describe('the versions of many objects', () => {
  it('are those of each object alone', () => {
    const loaded = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
    // Archisurance with metadata, and an element with properties and a feature.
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
