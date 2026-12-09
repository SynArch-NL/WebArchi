// A stored object under a new Archi ID (issue #372): the repair of an object whose ID no new
// object may have (ADR-0007, "Which IDs an object may have"). An Archi ID is in the IRI of its
// object and of every object without an ID that the object owns (its properties, features, and
// bendpoints, `<object IRI>/<list>/<index>`), and every reference to the object, a containment
// included, is a triple whose object is that IRI. So a new ID changes the subject of the object's
// own triples and of those it owns, every reference to them, and the literal of its Archi ID, and
// nothing else: the positions, the places of the connections, and every other object keep their
// triples, so that their versions change only where they refer to the object (ADR-0014).

import { RDF_FEATURES } from '@webarchi/core';

import { isOwnedBy, resourceIri, type ArchiIdKind } from './iris.ts';
import type { RdfTriple } from './triples.ts';

/** The predicate of the Archi ID. */
const ARCHI_ID = (() => {
  const mapping = RDF_FEATURES['Identifier.id'];
  if (mapping?.kind !== 'literal') {
    throw new Error('The RDF mapping stores no Archi ID');
  }
  return mapping.predicate;
})();

/** An object of a model that is to get a new Archi ID. */
export interface IdChange {
  /** The kind of IRI of the object: a folder, concept, view, component, or profile. */
  readonly kind: ArchiIdKind;
  /** The ID that it has. */
  readonly from: string;
  /** The ID that it gets. */
  readonly to: string;
}

/**
 * The IRIs of an object before and after a new ID, and a function that gives a triple of the model
 * as it is after the new ID: the same triple where nothing of it names the object.
 */
export function idChangeOf(
  model: string,
  change: IdChange,
): {
  readonly from: string;
  readonly to: string;
  readonly triple: (triple: RdfTriple) => RdfTriple;
} {
  const from = resourceIri(model, change.kind, change.from);
  const to = resourceIri(model, change.kind, change.to);
  const renamed = (iri: string): string =>
    iri === from ? to : isOwnedBy(iri, from) ? `${to}${iri.slice(from.length)}` : iri;
  const triple = (each: RdfTriple): RdfTriple => {
    const subject = renamed(each.subject);
    const { object } = each;
    if (object.termType === 'iri') {
      const value = renamed(object.value);
      return subject === each.subject && value === object.value
        ? each
        : { subject, predicate: each.predicate, object: { ...object, value } };
    }
    if (each.subject === from && each.predicate === ARCHI_ID) {
      return { subject, predicate: each.predicate, object: { ...object, value: change.to } };
    }
    return subject === each.subject ? each : { ...each, subject };
  };
  return { from, to, triple };
}
