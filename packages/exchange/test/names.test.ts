// The names of the exchange format against the generated metamodel (#330, #332): the concept
// names and the viewpoint names of globals.ts are typed out from Archi's XMLTypeMapper, so a class
// or viewpoint that the metamodel gains or renames would be exported without a name, or imported
// as nothing, without this test.

import { describe, expect, it } from 'vitest';

import { ELEMENT_TYPES, JUNCTION_TYPES, RELATIONSHIP_TYPES, VIEWPOINTS } from '@webarchi/core';

import {
  conceptClassOf,
  conceptNameOf,
  viewpointIdOf,
  viewpointNameOf,
} from '../src/exchange/globals.ts';

/** Every class of a concept of the metamodel: the elements, the relationships, and the junction. */
const CONCEPT_CLASSES = [...ELEMENT_TYPES, ...RELATIONSHIP_TYPES, 'Junction'];

describe('the names of the exchange format', () => {
  it('name every concept class of the metamodel, and back', () => {
    const unnamed: string[] = [];
    for (const eClass of CONCEPT_CLASSES) {
      const name = conceptNameOf(eClass);
      if (name === undefined || conceptClassOf(name) !== eClass) {
        unnamed.push(eClass);
      }
    }
    expect(unnamed).toEqual([]);
  });

  it('name a junction by its type', () => {
    expect(JUNCTION_TYPES.map(({ name }) => conceptNameOf('Junction', name))).toEqual([
      'AndJunction',
      'OrJunction',
    ]);
  });

  it('give every name a class of the metamodel', () => {
    // The names are the classes' own but for the relationships, whose names drop "Relationship",
    // and the junctions.
    const names = [...CONCEPT_CLASSES.map((eClass) => conceptNameOf(eClass)), 'OrJunction'];
    for (const name of names) {
      expect(CONCEPT_CLASSES, name).toContain(conceptClassOf(name ?? ''));
    }
    expect(conceptClassOf('NoSuchConcept')).toBeUndefined();
  });

  it('name every viewpoint of the metamodel with its own name, and back', () => {
    const differing = VIEWPOINTS.filter(
      ({ id, name }) => viewpointNameOf(id) !== name || viewpointIdOf(name) !== id,
    ).map(({ id }) => id);
    expect(differing).toEqual([]);
    expect(viewpointNameOf('')).toBe('');
    expect(viewpointIdOf('No Such Viewpoint')).toBe('');
  });
});
