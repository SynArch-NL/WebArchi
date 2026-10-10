// Reads of part of a stored model (ADR-0011), against the read of the whole model as the oracle:
// every folder, concept, and view of every reference model reads, from its own triples and those
// of what it contains, to the same object as in the whole model.

import { RDF_TERMS, isSubtypeOf, type ModelObject } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import {
  ModelRdfError,
  archiIdOf,
  modelIri,
  modelToTriples,
  resourceIri,
  triplesToModel,
  triplesToObjects,
  type RdfTriple,
} from '../src/index.ts';
import { REFERENCE_FILES, loadReferenceModel } from './reference-models.ts';

const BASE_IRI = 'https://synarch.nl/id/';
const MODEL_IRI = modelIri(BASE_IRI, 'm1');

/** The objects with an Archi ID in a model, by ID. */
function objectsById(model: unknown): Map<string, ModelObject> {
  const result = new Map<string, ModelObject>();
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (typeof value !== 'object' || value === null) {
      return;
    }
    const object = value as Record<string, unknown>;
    if (typeof object.eClass === 'string' && typeof object.id === 'string') {
      result.set(object.id, object as unknown as ModelObject);
    }
    Object.values(object).forEach(visit);
  };
  visit(model);
  return result;
}

/** The triples of a resource and of everything that it contains, through `mdl:container`. */
function subtree(triples: readonly RdfTriple[], root: string): RdfTriple[] {
  const bySubject = new Map<string, RdfTriple[]>();
  const contents = new Map<string, string[]>();
  for (const triple of triples) {
    bySubject.set(triple.subject, [...(bySubject.get(triple.subject) ?? []), triple]);
    if (triple.predicate === RDF_TERMS.container && triple.object.termType === 'iri') {
      contents.set(triple.object.value, [
        ...(contents.get(triple.object.value) ?? []),
        triple.subject,
      ]);
    }
  }
  const result: RdfTriple[] = [];
  const pending = [root];
  for (let subject = pending.pop(); subject !== undefined; subject = pending.pop()) {
    result.push(...(bySubject.get(subject) ?? []));
    pending.push(...(contents.get(subject) ?? []));
  }
  return result;
}

const READ_ALONE = ['Folder', 'ArchimateConcept', 'DiagramModel'];

describe('triplesToObjects', () => {
  it.each(REFERENCE_FILES)(
    'reads every folder, concept, and view of %s alone as the whole model has it',
    (_name, url) => {
      const reference = loadReferenceModel(url);
      const triples = modelToTriples(reference.model, {
        baseIri: BASE_IRI,
        modelId: 'm1',
        images: reference.usedImages,
      });
      const whole = objectsById(triplesToModel(triples, MODEL_IRI).model);
      let read = 0;
      for (const [id, object] of whole) {
        if (!READ_ALONE.some((type) => isSubtypeOf(object.eClass, type))) {
          continue;
        }
        const kind = isSubtypeOf(object.eClass, 'Folder')
          ? 'folder'
          : isSubtypeOf(object.eClass, 'DiagramModel')
            ? 'view'
            : 'concept';
        const iri = resourceIri(MODEL_IRI, kind, id);
        const objects = triplesToObjects(subtree(triples, iri), MODEL_IRI, [iri]);
        expect(objects.get(iri), `${object.eClass} ${id}`).toEqual(object);
        read++;
      }
      expect(read).toBeGreaterThan(0);
    },
  );

  it('reads several resources at once, and links connections within the part only', () => {
    const reference = loadReferenceModel(REFERENCE_FILES[0]?.[1] ?? new URL('none:'));
    const triples = modelToTriples(reference.model, { baseIri: BASE_IRI, modelId: 'm1' });
    const whole = objectsById(triplesToModel(triples, MODEL_IRI).model);
    const views = [...whole.values()].filter((object) => object.eClass === 'ArchimateDiagramModel');
    const iris = views.slice(0, 2).map((view) => resourceIri(MODEL_IRI, 'view', view.id));
    const objects = triplesToObjects(
      iris.flatMap((iri) => subtree(triples, iri)),
      MODEL_IRI,
      iris,
    );
    expect([...objects.values()]).toEqual(views.slice(0, 2));
  });

  it('reads the contents of a folder without what they contain in turn', () => {
    const reference = loadReferenceModel(REFERENCE_FILES[0]?.[1] ?? new URL('none:'));
    const triples = modelToTriples(reference.model, { baseIri: BASE_IRI, modelId: 'm1' });
    const whole = objectsById(triplesToModel(triples, MODEL_IRI).model);
    const contents = new Map<string, string[]>();
    for (const triple of triples) {
      if (triple.predicate === RDF_TERMS.container && triple.object.termType === 'iri') {
        contents.set(triple.object.value, [
          ...(contents.get(triple.object.value) ?? []),
          triple.subject,
        ]);
      }
    }
    // Every folder: its children with only their own triples, as the model tree reads them.
    for (const folder of [...whole.values()].filter((object) => object.eClass === 'Folder')) {
      const children = contents.get(resourceIri(MODEL_IRI, 'folder', folder.id)) ?? [];
      const own = triples.filter((triple) => children.includes(triple.subject));
      const objects = triplesToObjects(own, MODEL_IRI, children, { withContents: false });
      for (const [iri, object] of objects) {
        const expected = whole.get(String((object as { id?: unknown }).id)) as
          Record<string, unknown> | undefined;
        expect(expected, iri).toBeDefined();
        // The same object without the lists of what it contains.
        const withoutContents = Object.fromEntries(
          Object.entries(expected ?? {}).map(([key, value]) => [
            key,
            [
              'properties',
              'folders',
              'elements',
              'children',
              'sourceConnections',
              'features',
            ].includes(key)
              ? (object as unknown as Record<string, unknown>)[key]
              : value,
          ]),
        );
        expect(object, iri).toEqual(withoutContents);
        for (const key of ['properties', 'folders', 'elements', 'children']) {
          const list = (object as unknown as Record<string, unknown>)[key];
          expect(list === undefined || (Array.isArray(list) && list.length === 0), key).toBe(true);
        }
      }
    }
  });

  it('fails for a requested resource without triples', () => {
    const missing = resourceIri(MODEL_IRI, 'concept', 'nobody');
    expect(() => triplesToObjects([], MODEL_IRI, [missing])).toThrow(ModelRdfError);
    expect(() => triplesToObjects([], MODEL_IRI, [missing])).toThrow(
      expect.objectContaining({ code: 'ResourceNotFound', subject: missing }),
    );
  });
});

describe('archiIdOf', () => {
  it('is the decoded Archi ID in the IRI of a resource of the model', () => {
    expect(archiIdOf(MODEL_IRI, resourceIri(MODEL_IRI, 'concept', 'id-1'))).toBe('id-1');
    expect(archiIdOf(MODEL_IRI, resourceIri(MODEL_IRI, 'view', 'a/b c'))).toBe('a/b c');
    expect(archiIdOf(MODEL_IRI, resourceIri(MODEL_IRI, 'component', '2'))).toBe('2');
  });

  it('is undefined for the model, another model, and objects without an Archi ID', () => {
    expect(archiIdOf(MODEL_IRI, MODEL_IRI)).toBeUndefined();
    expect(archiIdOf(MODEL_IRI, `${modelIri(BASE_IRI, 'm2')}/concept/x`)).toBeUndefined();
    expect(archiIdOf(MODEL_IRI, `${MODEL_IRI}/concept/x/property/0`)).toBeUndefined();
    expect(archiIdOf(MODEL_IRI, `${MODEL_IRI}/image/a.png`)).toBeUndefined();
    expect(archiIdOf(MODEL_IRI, `${MODEL_IRI}/concept/`)).toBeUndefined();
    expect(archiIdOf(MODEL_IRI, `${MODEL_IRI}/concept/%E0%A4%A`)).toBeUndefined();
  });
});
