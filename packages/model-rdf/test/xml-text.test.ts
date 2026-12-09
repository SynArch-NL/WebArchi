// The texts that a model file can hold (issue #445): the mapping of a whole model refuses a text
// that XML 1.0 cannot hold, naming the object and the field, of the features that it stores only.

import { describe, expect, it } from 'vitest';

import {
  createModel,
  createObject,
  type AnyArchimateConcept,
  type ArchimateModel,
} from '@webarchi/core';

import { ModelRdfError, firstNonXmlText, modelToTriples } from '../src/index.ts';

const BASE_IRI = 'https://synarch.nl/id/';

function modelWith(element: AnyArchimateConcept): ArchimateModel {
  let n = 0;
  const empty = createModel('Model', { newId: () => `id-${String(++n)}` });
  return {
    ...empty,
    folders: empty.folders.map((folder) =>
      folder.type === 'business' ? { ...folder, elements: [element] } : folder,
    ),
  };
}

function refusal(model: ArchimateModel, images?: ReadonlyMap<string, Uint8Array>): ModelRdfError {
  try {
    modelToTriples(model, { baseIri: BASE_IRI, modelId: 'm1', ...(images ? { images } : {}) });
  } catch (error: unknown) {
    if (error instanceof ModelRdfError) {
      return error;
    }
    throw error;
  }
  throw new Error('The model was mapped');
}

describe('firstNonXmlText', () => {
  it('names the object and the field of every text that the mapping stores', () => {
    const cases: [AnyArchimateConcept, string, string][] = [
      [createObject('BusinessActor', { id: 'a1', name: 'a\u0001b' }), 'a1', 'name'],
      [createObject('BusinessActor', { id: 'a1', documentation: '\u000b' }), 'a1', 'documentation'],
      [
        createObject('BusinessActor', {
          id: 'a1',
          properties: [
            createObject('Property', { key: 'k', value: 'v' }),
            createObject('Property', { key: 'k', value: '\ud800' }),
          ],
        }),
        'a1',
        'properties[1].value',
      ],
      [
        createObject('BusinessActor', {
          id: 'a1',
          features: [createObject('Feature', { name: '\uffff', value: 'v' })],
        }),
        'a1',
        'features[0].name',
      ],
    ];
    for (const [element, objectId, field] of cases) {
      expect(firstNonXmlText(modelWith(element)), field).toMatchObject({ objectId, field });
      const error = refusal(modelWith(element));
      expect(error.code).toBe('InvalidText');
      expect(error.subject).toBe(objectId);
      expect(error.message).toMatch(
        new RegExp(
          `^The ${field.replace(/[[\].]/g, '\\$&')} of object a1 holds the character U\\+`,
        ),
      );
    }
    expect(
      firstNonXmlText({ ...modelWith(createObject('BusinessActor')), purpose: 'x\u001f' }),
    ).toEqual({ objectId: undefined, field: 'purpose', character: 'U+001F' });
    // The model's metadata is the one contained feature that is no list, and no operation edits
    // it, so a text there would stay.
    const metadata = {
      ...modelWith(createObject('BusinessActor')),
      metadata: createObject('Metadata', {
        entries: [
          createObject('Property', { key: 'k', value: 'v' }),
          createObject('Property', { key: 'k\u0001', value: 'v' }),
        ],
      }),
    };
    expect(firstNonXmlText(metadata)).toEqual({
      objectId: undefined,
      field: 'metadata.entries[1].key',
      character: 'U+0001',
    });
    expect(refusal(metadata).message).toBe(
      'The metadata.entries[1].key of the model holds the character U+0001, which an .archimate file cannot hold',
    );
  });

  it('asks no value that the mapping does not store, and bounds the ID that it shows', () => {
    // A key that no feature of the class has is not stored, so it is not asked either, and the
    // field that a refusal names is a feature's name, whatever keys the model holds.
    const extra = { ...createObject('BusinessActor', { id: 'a1' }), ['x'.repeat(1000)]: '\u0001' };
    expect(firstNonXmlText(modelWith(extra))).toBeUndefined();
    // An ID that an object may have, longer than a message shows.
    const longId = 'b'.repeat(150);
    const error = refusal(modelWith(createObject('BusinessActor', { id: longId, name: '\u0001' })));
    expect(error.subject).toBe(longId);
    expect(error.message).toBe(
      `The name of object ${'b'.repeat(60)}… holds the character U+0001, which an .archimate file cannot hold`,
    );
  });

  it('refuses the path of an image that a model file cannot hold', () => {
    const error = refusal(
      modelWith(createObject('BusinessActor', { id: 'a1' })),
      new Map([['images/\u0001.png', new Uint8Array([1])]]),
    );
    expect(error.code).toBe('InvalidText');
    expect(error.message).toBe(
      'The path of an image holds the character U+0001, which an .archimate file cannot hold',
    );
  });

  it('takes every character that XML 1.0 holds', () => {
    const text = '\t\n\r \ud7ff\ue000\ufffd\u{10000}\u{10ffff}';
    expect(
      firstNonXmlText(modelWith(createObject('BusinessActor', { id: 'a1', name: text }))),
    ).toBeUndefined();
  });
});
