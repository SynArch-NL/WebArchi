// Every predicate that the mapping writes has one kind of object, so raw stored values can be
// turned back into the exact triples.

import { describe, expect, it } from 'vitest';

import { modelToTriples, objectKindOf, storedObject } from '../src/index.ts';
import { REFERENCE_FILES, loadReferenceModel } from './reference-models.ts';

describe('object kinds', () => {
  it.each(REFERENCE_FILES)('%s: rebuild every object from its raw value', (_, url) => {
    const file = loadReferenceModel(url);
    const triples = modelToTriples(file.model, {
      baseIri: 'https://synarch.nl/id/',
      modelId: 'm1',
      images: file.usedImages,
    });
    for (const triple of triples) {
      expect(storedObject(triple.predicate, triple.object.value), triple.predicate).toEqual(
        triple.object,
      );
    }
  });

  it('turn numbers and booleans into their lexical form, and know no other predicates', () => {
    const position = 'https://synarch.nl/ns/modelling#position';
    const directed = 'https://synarch.nl/ns/archimate#directed';
    expect(storedObject(position, 3)).toEqual({
      termType: 'literal',
      value: '3',
      datatype: 'http://www.w3.org/2001/XMLSchema#int',
    });
    expect(storedObject(directed, true)).toEqual({
      termType: 'literal',
      value: 'true',
      datatype: 'http://www.w3.org/2001/XMLSchema#boolean',
    });
    expect(storedObject('https://synarch.nl/ns/modelling#imageSvg', '<svg/>')).toEqual({
      termType: 'literal',
      value: '<svg/>',
      datatype: 'http://www.w3.org/2001/XMLSchema#string',
    });
    expect(objectKindOf('http://www.w3.org/ns/prov#generatedAtTime')).toBeUndefined();
    expect(storedObject('http://www.w3.org/ns/prov#generatedAtTime', 'x')).toBeUndefined();
  });
});
