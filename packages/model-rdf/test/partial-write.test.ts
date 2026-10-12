// Writing a part of a model (ADR-0014): an object written alone, at its container and position,
// gives exactly the triples that the whole model gives for it and what it contains; and the change
// between stored and next triples deletes and inserts only what differs.

import {
  ACCESS_TYPES,
  JUNCTION_TYPES,
  RDF_FEATURES,
  RDF_TERMS,
  mapModel,
  visitModel,
  type ArchimateModel,
  type ModelObject,
} from '@webarchi/core';
import { archimateModel } from '@webarchi/core/testing';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  XSD_STRING,
  classMapping,
  literal,
  modelIri,
  modelToTriples,
  objectsToTriples,
  resourceIri,
  tripleChange,
  type RdfTriple,
  type StoredRdfTriple,
} from '../src/index.ts';
import { REFERENCE_FILES, loadReferenceModel } from './reference-models.ts';

const BASE_IRI = 'https://synarch.nl/id/';
const MODEL_ID = 'm1';
const MODEL_IRI = modelIri(BASE_IRI, MODEL_ID);
const OPTIONS = { baseIri: BASE_IRI, modelId: MODEL_ID };
const NAME = 'http://www.w3.org/2000/01/rdf-schema#label';

/** The predicate of a stored feature, such as `Property.key`. */
function predicateOf(feature: string): string {
  const mapping = RDF_FEATURES[feature];
  if (mapping === undefined || !('predicate' in mapping)) {
    throw new Error(`${feature} has no predicate`);
  }
  return mapping.predicate;
}

/** Property-based tests run many models; they get more than the default 5 seconds. */
const PROPERTY_TIMEOUT = 60_000;

const sorted = (triples: readonly RdfTriple[]) => triples.map((t) => JSON.stringify(t)).sort();

function idOf(object: ModelObject): string | undefined {
  const { id } = object as { readonly id?: unknown };
  return typeof id === 'string' ? id : undefined;
}

/** The objects of a model with an Archi ID, but the model itself, by their IRI. */
function objectsByIri(model: ArchimateModel): Map<string, ModelObject> {
  const objects = new Map<string, ModelObject>();
  visitModel(model, (object) => {
    const id = idOf(object);
    const kind = id === undefined ? undefined : classMapping(object.eClass).iriKind;
    if (id !== undefined && kind !== undefined && kind !== 'model') {
      objects.set(resourceIri(MODEL_IRI, kind, id), object);
    }
  });
  return objects;
}

/** The triples of a resource and of everything it contains, found by `mdl:container`. */
function triplesOfTree(all: readonly RdfTriple[], subject: string): RdfTriple[] {
  const tree = new Set([subject]);
  let grown = true;
  while (grown) {
    grown = false;
    for (const triple of all) {
      if (
        triple.predicate === RDF_TERMS.container &&
        tree.has(triple.object.value) &&
        !tree.has(triple.subject)
      ) {
        tree.add(triple.subject);
        grown = true;
      }
    }
  }
  return all.filter((triple) => tree.has(triple.subject));
}

/** The object at its stored container and position, from the triples of the whole model. */
function placedAt(all: readonly RdfTriple[], subject: string, object: ModelObject) {
  const value = (predicate: string) =>
    all.find((triple) => triple.subject === subject && triple.predicate === predicate)?.object
      .value;
  const container = value(RDF_TERMS.container);
  const position = value(RDF_TERMS.position);
  return {
    object,
    ...(container === undefined ? {} : { container }),
    ...(position === undefined ? {} : { position: Number(position) }),
  };
}

/**
 * Every object written alone gives what the whole model gives for its tree, with the stored places
 * of the connections among those of their targets, as an edit reads them.
 */
function expectPartsAsWhole(model: ArchimateModel): void {
  const all = modelToTriples(model, OPTIONS);
  const objects = objectsByIri(model);
  const targetPositions = new Map<string, number>();
  for (const triple of all) {
    const object = objects.get(triple.subject);
    const id = object === undefined ? undefined : idOf(object);
    if (triple.predicate === RDF_TERMS.targetPosition && id !== undefined) {
      targetPositions.set(id, Number(triple.object.value));
    }
  }
  for (const [subject, object] of objects) {
    const part = objectsToTriples([placedAt(all, subject, object)], {
      ...OPTIONS,
      targetPositions,
    });
    expect(sorted(part), subject).toEqual(sorted(triplesOfTree(all, subject)));
  }
}

/** Access and junction types from their value lists, which storage requires (ADR-0007). */
function withListedValues(model: ArchimateModel): ArchimateModel {
  return mapModel(model, (object): ModelObject => {
    if (object.eClass === 'AccessRelationship') {
      const values = ACCESS_TYPES.map(({ value }) => value);
      return values.includes(object.accessType as (typeof values)[number])
        ? object
        : { ...object, accessType: Math.abs(object.accessType) % 4 };
    }
    if (object.eClass === 'Junction') {
      const values: readonly string[] = JUNCTION_TYPES.map(({ value }) => value);
      return values.includes(object.type) ? object : { ...object, type: 'or' };
    }
    return object;
  }) as ArchimateModel;
}

describe('writing a part of a model', () => {
  it.each(REFERENCE_FILES)(
    '%s: every object written alone gives the triples of its tree',
    (_, url) => {
      expectPartsAsWhole(loadReferenceModel(url).model);
    },
    PROPERTY_TIMEOUT,
  );

  it(
    'gives the triples of its tree for every object of generated models',
    () => {
      fc.assert(
        fc.property(archimateModel, (model) => {
          expectPartsAsWhole(withListedValues(model));
        }),
        { numRuns: 25 },
      );
    },
    PROPERTY_TIMEOUT,
  );

  it('writes the model itself, without a container, as the whole model', () => {
    const { model } = loadReferenceModel(REFERENCE_FILES[0]?.[1] ?? new URL('file:'));
    expect(sorted(objectsToTriples([{ object: model }], OPTIONS))).toEqual(
      sorted(modelToTriples(model, OPTIONS)),
    );
  });

  it('resolves a reference outside the part by the kind of its type, or through resolve', () => {
    const relationship = {
      eClass: 'AssignmentRelationship',
      id: 'r1',
      source: 'a1',
      target: 'b1',
    } as unknown as ModelObject;
    const placed = [{ object: relationship, container: `${MODEL_IRI}/folder/f`, position: 0 }];
    const ends = (triples: readonly RdfTriple[]) =>
      triples
        .filter(
          (t) =>
            t.predicate === predicateOf('ArchimateRelationship.source') ||
            t.predicate === predicateOf('ArchimateRelationship.target'),
        )
        .map((t) => t.object.value);

    expect(ends(objectsToTriples(placed, OPTIONS))).toEqual([
      resourceIri(MODEL_IRI, 'concept', 'a1'),
      resourceIri(MODEL_IRI, 'concept', 'b1'),
    ]);
    const resolve = (id: string) => (id === 'a1' ? 'https://example.org/elsewhere' : undefined);
    expect(ends(objectsToTriples(placed, { ...OPTIONS, resolve }))).toEqual([
      'https://example.org/elsewhere',
      resourceIri(MODEL_IRI, 'concept', 'b1'),
    ]);
  });

  it('names properties by their position, so a move renumbers them', () => {
    const concept = {
      eClass: 'BusinessActor',
      id: 'a1',
      name: 'Actor',
      properties: [
        { eClass: 'Property', key: 'second', value: '2' },
        { eClass: 'Property', key: 'first', value: '1' },
      ],
    } as unknown as ModelObject;
    const triples = objectsToTriples(
      [{ object: concept, container: `${MODEL_IRI}/folder/f`, position: 0 }],
      OPTIONS,
    );
    const actor = resourceIri(MODEL_IRI, 'concept', 'a1');
    const key = (index: number) =>
      triples.find(
        (t) =>
          t.subject === `${actor}/property/${String(index)}` &&
          t.predicate === predicateOf('Property.key'),
      )?.object.value;
    expect([key(0), key(1)]).toEqual(['second', 'first']);
  });

  it('writes the objects within at their stored places when given, with the gaps of a list', () => {
    const view = {
      eClass: 'ArchimateDiagramModel',
      id: 'v1',
      name: 'View',
      children: [
        { eClass: 'DiagramModelNote', id: 'n1', content: 'one' },
        { eClass: 'DiagramModelNote', id: 'n2', content: 'two' },
      ],
    } as unknown as ModelObject;
    const placeOf = (triples: readonly RdfTriple[], id: string) =>
      triples.find(
        (t) =>
          t.subject === resourceIri(MODEL_IRI, 'component', id) &&
          t.predicate === RDF_TERMS.position,
      )?.object.value;
    const placed = [{ object: view, container: `${MODEL_IRI}/folder/f`, position: 0 }];
    const byIndex = objectsToTriples(placed, OPTIONS);
    expect([placeOf(byIndex, 'n1'), placeOf(byIndex, 'n2')]).toEqual(['0', '1']);
    const stored = objectsToTriples(placed, {
      ...OPTIONS,
      positions: new Map([
        ['n1', 1],
        ['n2', 4],
      ]),
    });
    expect([placeOf(stored, 'n1'), placeOf(stored, 'n2')]).toEqual(['1', '4']);
  });
});

describe('editing a part of a model', () => {
  it('deletes a value that is set back to its default, which is not stored', () => {
    const access = (accessType: number) =>
      ({
        eClass: 'AccessRelationship',
        id: 'r1',
        source: 'a1',
        target: 'b1',
        accessType,
      }) as unknown as ModelObject;
    const placed = (accessType: number) => [
      { object: access(accessType), container: `${MODEL_IRI}/folder/relations`, position: 3 },
    ];
    const stored = objectsToTriples(placed(1), OPTIONS).map((triple, index) => ({
      id: String(index + 1),
      triple,
    }));
    const accessTriple = stored.find(
      ({ triple }) => triple.predicate === predicateOf('AccessRelationship.accessType'),
    );
    expect(accessTriple).toBeDefined();

    // Write (0) is Archi's default, so no triple holds it.
    expect(tripleChange(stored, objectsToTriples(placed(0), OPTIONS))).toEqual({
      deleteIds: [accessTriple?.id],
      insert: [],
    });
  });
});

describe('the change between stored and next triples', () => {
  const S = 'https://example.org/s';
  const named = (value: string): RdfTriple => ({
    subject: S,
    predicate: NAME,
    object: literal(value, XSD_STRING),
  });
  const typed: RdfTriple = {
    subject: S,
    predicate: RDF_TERMS.type,
    object: { termType: 'iri', value: 'https://example.org/Class' },
  };
  const stored = (...triples: RdfTriple[]): StoredRdfTriple[] =>
    triples.map((triple, index) => ({ id: String(index + 1), triple }));

  it('changes nothing for the same triples', () => {
    expect(tripleChange(stored(typed, named('a')), [named('a'), typed])).toEqual({
      deleteIds: [],
      insert: [],
    });
  });

  it('deletes and inserts only the triples that differ', () => {
    expect(tripleChange(stored(typed, named('a')), [typed, named('b')])).toEqual({
      deleteIds: ['2'],
      insert: [named('b')],
    });
  });

  it('deletes what the part no longer has, and inserts what it gets', () => {
    expect(tripleChange(stored(typed, named('a')), [typed])).toEqual({
      deleteIds: ['2'],
      insert: [],
    });
    expect(tripleChange(stored(typed), [typed, named('a')])).toEqual({
      deleteIds: [],
      insert: [named('a')],
    });
  });

  it('tells literals apart by their datatype', () => {
    const asInt: RdfTriple = {
      ...named('1'),
      object: literal('1', 'http://www.w3.org/2001/XMLSchema#int'),
    };
    expect(tripleChange(stored(named('1')), [asInt])).toEqual({
      deleteIds: ['1'],
      insert: [asInt],
    });
  });

  it('keeps one of a triple stored twice, and inserts a triple listed twice once', () => {
    expect(tripleChange(stored(named('a'), named('a')), [named('a')])).toEqual({
      deleteIds: ['2'],
      insert: [],
    });
    expect(tripleChange([], [named('a'), named('a')])).toEqual({
      deleteIds: [],
      insert: [named('a')],
    });
  });
});
