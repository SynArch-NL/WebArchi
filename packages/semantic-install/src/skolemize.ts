// Replaces the blank nodes of RDF lists by stable IRIs, because OneDB stores no blank nodes.
// HealthyData recognises IRIs with rdf:first and rdf:rest as the structural nodes of RDF lists.

import { createHash } from 'node:crypto';

import type { DataFactory, Quad, Quad_Object, Quad_Subject, Term } from '@rdfjs/types';
import { DataFactory as N3DataFactory } from 'n3';

/** The base of skolem IRIs (RDF 1.1 §3.5). */
export const SKOLEM_BASE = 'https://synarch.nl/.well-known/genid/';

const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const RDF_FIRST = `${RDF}first`;
const RDF_REST = `${RDF}rest`;

function termKey(term: Term): string {
  return term.termType === 'Literal'
    ? `"${term.value}"^^${term.datatype.value}`
    : `${term.termType}:${term.value}`;
}

/**
 * Replaces every blank node by a skolem IRI. Only the nodes of RDF lists are allowed. The IRI of
 * a list node depends on the subject and predicate that hold the list, its position, and the
 * remaining members, so the same content always gets the same IRI and an installation can be
 * repeated without creating duplicates.
 */
export function skolemize(quads: readonly Quad[], factory: DataFactory = N3DataFactory): Quad[] {
  const bySubject = new Map<string, Quad[]>();
  for (const quad of quads) {
    if (quad.subject.termType === 'BlankNode') {
      bySubject.set(quad.subject.value, [...(bySubject.get(quad.subject.value) ?? []), quad]);
    }
  }
  const single = (node: string, predicate: string): Term => {
    const matches = (bySubject.get(node) ?? []).filter(
      (quad) => quad.predicate.value === predicate,
    );
    const [match] = matches;
    if (matches.length !== 1 || !match) {
      throw new Error(`Blank node ${node} is not a well-formed RDF list node`);
    }
    return match.object;
  };

  const iris = new Map<string, string>();
  for (const holder of quads) {
    if (holder.subject.termType === 'BlankNode' || holder.object.termType !== 'BlankNode') {
      continue;
    }
    // Walk the list that this named subject holds.
    const nodes: string[] = [];
    const members: Term[] = [];
    let node: Term = holder.object;
    while (node.termType === 'BlankNode') {
      if (nodes.includes(node.value)) {
        throw new Error(`Cyclic RDF list at blank node ${node.value}`);
      }
      nodes.push(node.value);
      members.push(single(node.value, RDF_FIRST));
      node = single(node.value, RDF_REST);
    }
    if (node.value !== `${RDF}nil`) {
      throw new Error(`RDF list held by ${holder.subject.value} does not end in rdf:nil`);
    }
    nodes.forEach((blank, index) => {
      const content = [
        holder.subject.value,
        holder.predicate.value,
        String(index),
        ...members.slice(index).map(termKey),
      ].join('\n');
      iris.set(blank, SKOLEM_BASE + createHash('sha256').update(content).digest('hex'));
    });
  }

  const skolemIri = (blank: string) => {
    const iri = iris.get(blank);
    if (iri === undefined) {
      throw new Error(`Blank node ${blank} is not part of an RDF list held by a named node`);
    }
    return factory.namedNode(iri);
  };
  return quads.map((quad) => {
    const subject: Quad_Subject =
      quad.subject.termType === 'BlankNode' ? skolemIri(quad.subject.value) : quad.subject;
    const object: Quad_Object =
      quad.object.termType === 'BlankNode' ? skolemIri(quad.object.value) : quad.object;
    return factory.quad(subject, quad.predicate, object);
  });
}
