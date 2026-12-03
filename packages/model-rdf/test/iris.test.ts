// The identity helpers of a model's content (development agreements §6): what the app-api reads
// from an IRI and builds as one, against the IRIs that the mapping writes (ADR-0007), so that no
// service slices or builds them itself.

import { createModel, createObject } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import {
  archiIdOwnerOf,
  imageIri,
  isIriOfKind,
  isPropertyOf,
  metadataIri,
  modelIri,
  modelOfImage,
  modelToTriples,
  ownedIri,
  propertyIri,
  refOf,
  resourceIri,
} from '../src/index.ts';

const BASE = 'https://synarch.nl/id/';
const M = modelIri(BASE, 'm1');

describe('the kind and Archi ID of an IRI', () => {
  it('are read from the IRI of every kind of resource with an Archi ID', () => {
    for (const kind of ['profile', 'folder', 'concept', 'component', 'view'] as const) {
      expect(refOf(M, resourceIri(M, kind, 'a/b c'))).toEqual({ kind, id: 'a/b c' });
      expect(isIriOfKind(M, resourceIri(M, kind, 'x'), kind)).toBe(true);
    }
    expect(isIriOfKind(M, resourceIri(M, 'view', 'x'), 'folder')).toBe(false);
  });

  it('are nothing for the model, another model, an owned object, an image, or a bad segment', () => {
    for (const iri of [
      M,
      `${modelIri(BASE, 'm2')}/concept/x`,
      `${M}/folder/x/property/0`,
      `${M}/metadata`,
      imageIri(M, 'images/a.png'),
      `${M}/concept/`,
      `${M}/concept/%E0%A4%A`,
      `${M}/other/x`,
    ]) {
      expect(refOf(M, iri), iri).toBeUndefined();
    }
    // A folder's property is not a folder, though its IRI starts with the folder's.
    expect(isIriOfKind(M, `${M}/folder/x/property/0`, 'folder')).toBe(false);
  });
});

describe('the owner of an object without an Archi ID', () => {
  it('is the nearest IRI above it with an Archi ID, or the resource itself', () => {
    const line = resourceIri(M, 'component', 'line');
    expect(archiIdOwnerOf(M, ownedIri(line, 'bendpoint', 0))).toBe(line);
    expect(archiIdOwnerOf(M, ownedIri(ownedIri(line, 'feature', 1), 'x', 2))).toBe(line);
    expect(archiIdOwnerOf(M, line)).toBe(line);
  });

  it('is nothing for what the model holds without an Archi ID, or another model', () => {
    expect(archiIdOwnerOf(M, ownedIri(metadataIri(M), 'entry', 0))).toBeUndefined();
    expect(archiIdOwnerOf(M, M)).toBeUndefined();
    expect(
      archiIdOwnerOf(M, propertyIri(resourceIri(modelIri(BASE, 'm2'), 'concept', 'a'), 0)),
    ).toBeUndefined();
  });
});

describe('the IRIs of owned objects and images', () => {
  let next = 0;
  const model = {
    ...createModel('Identity', { newId: () => `id-${String(++next)}` }),
    metadata: createObject('Metadata', {
      entries: [createObject('Property', { key: 'author', value: 'WebArchi' })],
    }),
    properties: [
      createObject('Property', { key: 'a', value: '1' }),
      createObject('Property', { key: 'b', value: '2' }),
    ],
  };
  const triples = modelToTriples(model, {
    baseIri: BASE,
    modelId: 'm1',
    images: new Map([['images/a b.png', new Uint8Array([1])]]),
  });
  const subjects = new Set(triples.map((triple) => triple.subject));

  it('are those that the mapping writes', () => {
    expect(metadataIri(M)).toBe(`${M}/metadata`);
    expect(subjects).toContain(metadataIri(M));
    expect(subjects).toContain(ownedIri(metadataIri(M), 'entry', 0));
    expect(subjects).toContain(propertyIri(M, 0));
    expect(subjects).toContain(propertyIri(M, 1));
    expect(subjects).toContain(imageIri(M, 'images/a b.png'));
  });

  it("tell an object's own properties from everything else", () => {
    expect(isPropertyOf(propertyIri(M, 1), M)).toBe(true);
    expect(isPropertyOf(ownedIri(metadataIri(M), 'entry', 0), M)).toBe(false);
    expect(isPropertyOf(propertyIri(resourceIri(M, 'concept', 'a'), 0), M)).toBe(false);
  });

  it('give the model of an image, and nothing for another IRI', () => {
    expect(modelOfImage(imageIri(M, 'images/a b.png'))).toBe(M);
    expect(modelOfImage(imageIri(M, 'image/x.png'))).toBe(M);
    expect(modelOfImage(resourceIri(M, 'concept', 'a'))).toBeUndefined();
  });
});
