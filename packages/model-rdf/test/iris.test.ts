// The identity helpers of a model's content (development agreements §6): what the app-api reads
// from an IRI and builds as one, against the IRIs that the mapping writes (ADR-0007), so that no
// service slices or builds them itself.

import { createModel, createObject, visitModel } from '@webarchi/core';
import { archimateModel } from '@webarchi/core/testing';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  ModelRdfError,
  archiIdOwnerOf,
  classMapping,
  decodeIriSegment,
  encodeIriSegment,
  featureIri,
  imageIri,
  isIriOfKind,
  isModelId,
  modelIdOf,
  isPropertyOf,
  metadataIri,
  modelIri,
  modelOfImage,
  modelToTriples,
  ownedIri,
  ownerOfFeature,
  ownersOf,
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

describe('the owners of a resource (issue #359)', () => {
  it('are the resource and every resource above it that owns it, nearest first', () => {
    const line = resourceIri(M, 'component', 'line');
    const feature = ownedIri(line, 'feature', 1);
    expect(ownersOf(ownedIri(feature, 'property', 2))).toEqual([
      ownedIri(feature, 'property', 2),
      feature,
      line,
    ]);
    expect(ownersOf(ownedIri(metadataIri(M), 'entry', 0))).toEqual([
      ownedIri(metadataIri(M), 'entry', 0),
      metadataIri(M),
      M,
    ]);
  });

  it('are the resource alone for an object with an Archi ID, which nothing owns', () => {
    const concept = resourceIri(M, 'concept', 'a/b c');
    expect(ownersOf(concept)).toEqual([concept]);
    expect(ownersOf(M)).toEqual([M]);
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
    features: [
      createObject('Feature', { name: 'a', value: '1' }),
      createObject('Feature', { name: 'b', value: '2' }),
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
    expect(subjects).toContain(featureIri(M, 0));
    expect(subjects).toContain(featureIri(M, 1));
    expect(subjects).toContain(imageIri(M, 'images/a b.png'));
  });

  it("tell an object's own properties from everything else", () => {
    expect(isPropertyOf(propertyIri(M, 1), M)).toBe(true);
    expect(isPropertyOf(ownedIri(metadataIri(M), 'entry', 0), M)).toBe(false);
    expect(isPropertyOf(propertyIri(resourceIri(M, 'concept', 'a'), 0), M)).toBe(false);
  });

  it('give the object of a feature, and nothing for another IRI (issue #645)', () => {
    const line = resourceIri(M, 'component', 'line');
    expect(ownerOfFeature(featureIri(line, 12))).toBe(line);
    expect(ownerOfFeature(featureIri(M, 0))).toBe(M);
    // Also those of a model and an object whose ID is the name of the list.
    const named = modelIri(BASE, 'feature');
    expect(ownerOfFeature(featureIri(named, 0))).toBe(named);
    for (const iri of [
      M,
      line,
      propertyIri(line, 0),
      resourceIri(M, 'component', 'feature'),
      propertyIri(resourceIri(M, 'component', 'feature'), 0),
      metadataIri(named),
      ownedIri(metadataIri(named), 'entry', 0),
    ]) {
      expect(ownerOfFeature(iri), iri).toBeUndefined();
    }
  });

  it('give the model of an image, and nothing for another IRI', () => {
    expect(modelOfImage(imageIri(M, 'images/a b.png'))).toBe(M);
    expect(modelOfImage(imageIri(M, 'image/x.png'))).toBe(M);
    expect(modelOfImage(resourceIri(M, 'concept', 'a'))).toBeUndefined();
  });
});

describe('an ID that needs escaping (issue #326)', () => {
  const IDS = ['a/b', '%2E', '%2F..%2F', '...', '.a', 'é😀', '<&">', '#?=+ :@', "!'()*", '~_-.'];

  it('is one segment of the IRI, and read back from it as it was', () => {
    for (const id of IDS) {
      const iri = resourceIri(M, 'concept', id);
      expect(iri.slice(`${M}/concept/`.length), id).toMatch(/^(?:[A-Za-z0-9._~-]|%[0-9A-F]{2})+$/);
      expect(refOf(M, iri), id).toEqual({ kind: 'concept', id });
    }
    expect(new Set(IDS.map((id) => resourceIri(M, 'concept', id))).size).toBe(IDS.length);
  });

  it('keeps an ID that looks like a path within its model and its kind', () => {
    for (const id of ['../../m2/concept/x', '/x', 'x/property/0', '..%2F..']) {
      const iri = resourceIri(M, 'concept', id);
      expect(iri.startsWith(`${M}/concept/`)).toBe(true);
      expect(iri.slice(`${M}/concept/`.length)).not.toContain('/');
      expect(archiIdOwnerOf(M, iri)).toBe(iri);
    }
  });
});

describe('an ID with an unpaired surrogate (issue #326)', () => {
  // encodeURIComponent throws URIError on these; the IRI of a request that names one is still
  // built, so that the request finds nothing instead of failing.
  const IDS = ['a\ud800', '\udc00', 'a\ud800b\udfffc', '\ud83d\ud83d\ude00'];

  it('gets an IRI of its own, which is that of no ID of characters', () => {
    for (const id of IDS) {
      const segment = encodeIriSegment(id);
      expect(segment, JSON.stringify(id)).toMatch(/^(?:[A-Za-z0-9._~-]|%[0-9A-F]{2})+$/);
      // Not the segment of the replacement character, which an object may have as its ID.
      expect(segment).not.toBe(encodeIriSegment(id.replace(/\p{Cs}/gu, '\ufffd')));
      expect(() => decodeIriSegment(segment)).toThrow(URIError);
      expect(refOf(M, resourceIri(M, 'concept', id))).toBeUndefined();
      expect(imageIri(M, id)).toBe(`${M}/image/${segment}`);
    }
    expect(encodeIriSegment('a\ud800')).toBe('a%ED%A0%80');
    expect(encodeIriSegment('\ud83d\ud83d\ude00')).toBe('%ED%A0%BD%F0%9F%98%80');
    expect(new Set(IDS.map(encodeIriSegment)).size).toBe(IDS.length);
  });
});

describe('an ID that an object cannot have (issue #326)', () => {
  it.each([['.'], ['..'], ['a'.repeat(201)], ['a\ud800'], ['a b']])(
    'is refused by the mapping of a whole model with a reason code: %j',
    (id) => {
      const empty = createModel('M', { newId: () => 'm' });
      const model = {
        ...empty,
        folders: [createObject('Folder', { id, name: 'F', type: 'business' })],
      };
      let thrown: unknown;
      try {
        modelToTriples(model, { baseIri: BASE, modelId: 'm1' });
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(ModelRdfError);
      expect(thrown).toMatchObject({ code: 'InvalidValue', subject: id });
    },
  );
});

describe('an ID of an object that is stored already (issue #326)', () => {
  const modelWith = (id: string) => {
    const empty = createModel('M', { newId: () => 'm' });
    return { ...empty, folders: [createObject('Folder', { id, name: 'F', type: 'business' })] };
  };

  it('is not asked the rules of an address by the mapping of the model that replaces it', () => {
    for (const id of ['.', '..', 'a'.repeat(201)]) {
      const options = { baseIri: BASE, modelId: 'm1' };
      const triples = modelToTriples(modelWith(id), { ...options, isStoredId: () => true });
      expect(triples.some((triple) => triple.subject === resourceIri(M, 'folder', id))).toBe(true);
      expect(() =>
        modelToTriples(modelWith(id), { ...options, isStoredId: (stored) => stored !== id }),
      ).toThrow(expect.objectContaining({ code: 'InvalidValue' }) as Error);
    }
  });

  it('is still refused when no file can hold it', () => {
    for (const id of ['a b', 'a\ud800']) {
      expect(() =>
        modelToTriples(modelWith(id), { baseIri: BASE, modelId: 'm1', isStoredId: () => true }),
      ).toThrow(expect.objectContaining({ code: 'InvalidValue' }) as Error);
    }
  });
});

describe('the IRIs of the objects of a generated model (issue #326)', () => {
  // The round trips of the stored form read every ID from `mdl:archiId`, never from the IRI, so
  // they pass whatever the escaping does. This property reads the IDs back from the IRIs.
  it('read back to the kind and the ID of their object, below the model, one IRI for one object', () => {
    let escaped = 0;
    fc.assert(
      fc.property(archimateModel, (model) => {
        const iris = new Map<string, string>();
        visitModel(model, (object) => {
          const { id } = object as { readonly id?: unknown };
          // An object without an ID, such as the bounds of a component, has no IRI of its own.
          if (typeof id !== 'string') {
            return;
          }
          const kind = classMapping(object.eClass).iriKind;
          if (kind === undefined || kind === 'model') {
            return;
          }
          const iri = resourceIri(M, kind, id);
          const segment = iri.slice(`${M}/${kind}/`.length);
          expect(iri.startsWith(`${M}/${kind}/`), iri).toBe(true);
          // One segment of unreserved characters and percent-encoded bytes.
          expect(segment, JSON.stringify(id)).toMatch(/^(?:[A-Za-z0-9._~-]|%[0-9A-F]{2})+$/);
          expect(decodeIriSegment(segment)).toBe(id);
          expect(refOf(M, iri), JSON.stringify(id)).toEqual({ kind, id });
          expect(archiIdOwnerOf(M, propertyIri(iri, 0))).toBe(iri);
          // The IDs of a model differ, so no IRI is that of two objects.
          expect(iris.get(iri) ?? id, iri).toBe(id);
          iris.set(iri, id);
          escaped += segment === id ? 0 : 1;
        });
      }),
      { numRuns: 100 },
    );
    // The generator draws IDs that the escaping changes; without them this property says nothing.
    expect(escaped).toBeGreaterThan(100);
  }, 30_000);

  it('differ for IDs that differ, also when one is the escaped form of the other', () => {
    const ids = [
      'a/b',
      'a%2Fb',
      'a%252Fb',
      '%',
      '%25',
      '%2E',
      '.a',
      '%2e',
      'é',
      '%C3%A9',
      'a+b',
      'a b',
    ];
    expect(new Set(ids.map((id) => resourceIri(M, 'concept', id))).size).toBe(ids.length);
    for (const id of ids) {
      expect(refOf(M, resourceIri(M, 'concept', id))).toEqual({ kind: 'concept', id });
    }
  });
});

describe('a model ID (issue #326)', () => {
  it('is not a step in a path, and no longer than the contracts take', () => {
    for (const id of ['.', '..', 'a'.repeat(201), '', 'a/b', 'a b', 'é']) {
      expect(isModelId(id), id).toBe(false);
      expect(modelIdOf(BASE, `${BASE}model/${id}`), id).toBeUndefined();
      expect(() => modelIri(BASE, id)).toThrow(
        expect.objectContaining({ code: 'InvalidModelIri' }) as Error,
      );
    }
    for (const id of ['m1', '...', '.a', 'a.b', '~', 'a'.repeat(200), 'demo-archisurance']) {
      expect(isModelId(id), id).toBe(true);
      expect(modelIdOf(BASE, modelIri(BASE, id))).toBe(id);
    }
  });
});
