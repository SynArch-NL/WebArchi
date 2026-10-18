// A template in the stored form (iteration 17): the model with its images and thumbnails, and the
// mark of the template on its model resource, read back as they were written.

import { describe, expect, it } from 'vitest';

import { ARCHI_MODEL_VERSION, RDF_TERMS, compareModels } from '@webarchi/core';

import {
  TEMPLATE_TERMS,
  XSD_STRING,
  isTemplate,
  literal,
  modelIri,
  templateMarkOf,
  templateObject,
  templateToTriples,
  triplesToModel,
} from '../src/index.ts';
import { REFERENCE_FILES, loadReferenceModel } from './reference-models.ts';

const BASE_IRI = 'https://synarch.nl/id/';
const MODEL_IRI = modelIri(BASE_IRI, 't1');
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function reference(name: string) {
  const url = REFERENCE_FILES.find(([file]) => file === name)?.[1];
  if (url === undefined) {
    throw new Error(`No reference model ${name}`);
  }
  return loadReferenceModel(url);
}

describe('templateToTriples', () => {
  it('stores the model, its images, the thumbnails, and the mark, and reads them back', () => {
    const { model, usedImages } = reference('model_zipped');
    const images = new Map([...usedImages, ['Thumbnails/1.png', PNG], ['Thumbnails/2.png', PNG]]);
    const mark = {
      name: 'My template',
      description: 'Line 1\nLine 2',
      keyThumbnail: 'Thumbnails/1.png',
    };
    const triples = templateToTriples(model, { baseIri: BASE_IRI, modelId: 't1', images }, mark);
    const own = triples.filter((triple) => triple.subject === MODEL_IRI);
    expect(own).toContainEqual({
      subject: MODEL_IRI,
      predicate: RDF_TERMS.type,
      object: { termType: 'iri', value: RDF_TERMS.modelClass },
    });
    expect(own).toContainEqual({
      subject: MODEL_IRI,
      predicate: RDF_TERMS.type,
      object: { termType: 'iri', value: TEMPLATE_TERMS.templateClass },
    });
    expect(isTemplate(own)).toBe(true);
    expect(templateMarkOf(own)).toEqual(mark);

    // The second class leaves the model as it is; the thumbnails are images of it.
    const stored = triplesToModel(triples, MODEL_IRI);
    expect(compareModels({ ...model, version: ARCHI_MODEL_VERSION }, stored.model)).toEqual([]);
    expect([...stored.images.keys()]).toEqual([...images.keys()].sort());
    expect(stored.images.get('Thumbnails/2.png')).toEqual(PNG);
  });

  it('leaves an empty name and description out, and reads them back as empty', () => {
    const { model } = reference('Archisurance');
    const triples = templateToTriples(
      model,
      { baseIri: BASE_IRI, modelId: 't1' },
      { name: '', description: '' },
    );
    const own = triples.filter((triple) => triple.subject === MODEL_IRI);
    expect(own.some((triple) => triple.predicate === TEMPLATE_TERMS.name)).toBe(false);
    expect(own.some((triple) => triple.predicate === TEMPLATE_TERMS.keyThumbnail)).toBe(false);
    expect(templateMarkOf(own)).toEqual({ name: '', description: '' });
  });

  it('reads the mark from raw stored values, and a model without it as no template', () => {
    const raw = [
      { predicate: RDF_TERMS.type, object: RDF_TERMS.modelClass },
      { predicate: RDF_TERMS.type, object: TEMPLATE_TERMS.templateClass },
      { predicate: TEMPLATE_TERMS.name, object: 'T' },
    ];
    expect(templateMarkOf(raw)).toEqual({ name: 'T', description: '' });
    expect(templateMarkOf(raw.slice(0, 1))).toBeUndefined();
    expect(templateObject(TEMPLATE_TERMS.description, 'D')).toEqual(literal('D', XSD_STRING));
    expect(templateObject(RDF_TERMS.imagePath, 'x')).toBeUndefined();
  });
});
