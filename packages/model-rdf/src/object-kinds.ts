// The kind of object that each predicate of the mapping has: an IRI, or a literal of one datatype.
// A store that returns raw values without RDF metadata (HealthyData stores IRIs and text in the
// same table) can turn them back into exact triples with it, as the semantic installation does
// for its assets.

import { RDF_FEATURES, RDF_TERMS } from '@webarchi/core';

import { XSD_HEX_BINARY, XSD_INT, XSD_STRING, iri, literal, type RdfObject } from './triples.ts';

export type ObjectKind =
  { readonly termType: 'iri' } | { readonly termType: 'literal'; readonly datatype: string };

const IRI: ObjectKind = { termType: 'iri' };

function buildKinds(): ReadonlyMap<string, ObjectKind> {
  const kinds = new Map<string, ObjectKind>();
  const add = (predicate: string, kind: ObjectKind) => {
    const existing = kinds.get(predicate);
    if (
      existing !== undefined &&
      (existing.termType !== kind.termType ||
        (existing.termType === 'literal' &&
          kind.termType === 'literal' &&
          existing.datatype !== kind.datatype))
    ) {
      throw new Error(`The RDF mapping gives ${predicate} two kinds of object`);
    }
    kinds.set(predicate, kind);
  };
  add(RDF_TERMS.type, IRI);
  add(RDF_TERMS.model, IRI);
  add(RDF_TERMS.container, IRI);
  add(RDF_TERMS.position, { termType: 'literal', datatype: XSD_INT });
  add(RDF_TERMS.targetPosition, { termType: 'literal', datatype: XSD_INT });
  add(RDF_TERMS.imagePath, { termType: 'literal', datatype: XSD_STRING });
  add(RDF_TERMS.imageData, { termType: 'literal', datatype: XSD_HEX_BINARY });
  add(RDF_TERMS.imageSvg, { termType: 'literal', datatype: XSD_STRING });
  for (const mapping of Object.values(RDF_FEATURES)) {
    if (mapping.kind === 'literal') {
      add(mapping.predicate, { termType: 'literal', datatype: mapping.datatype });
    } else if (mapping.kind === 'value' || mapping.kind === 'reference') {
      add(mapping.predicate, IRI);
    }
  }
  return kinds;
}

const KINDS = buildKinds();

/** The kind of object of a predicate of the mapping, or `undefined` for other predicates. */
export function objectKindOf(predicate: string): ObjectKind | undefined {
  return KINDS.get(predicate);
}

/**
 * The object of a stored triple from its raw value, by the kind of its predicate; `undefined` for
 * predicates outside the mapping. Numbers and booleans become their lexical form.
 */
export function storedObject(
  predicate: string,
  rawValue: string | number | boolean,
): RdfObject | undefined {
  const kind = KINDS.get(predicate);
  if (kind === undefined) {
    return undefined;
  }
  return kind.termType === 'iri' ? iri(String(rawValue)) : literal(String(rawValue), kind.datatype);
}
