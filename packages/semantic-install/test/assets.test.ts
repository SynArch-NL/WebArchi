// The assets must fit HealthyData's storage contract (HealthyData README, "SHACL Core-validatie";
// src/domain/rdf/rdf-datatype-registry.ts): no language tags, only the supported literal
// datatypes, and blank nodes only as the RDF list nodes that the installer skolemizes.

import type { Quad, Term } from '@rdfjs/types';
import { describe, expect, it } from 'vitest';

import { AM_NAMESPACE, MDL_NAMESPACE, SHAPES_NAMESPACE } from '@webarchi/core';

import { SEMANTIC_ASSETS, parseAsset } from '../src/index.ts';

const XSD = 'http://www.w3.org/2001/XMLSchema#';
const RDF = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#';
const SUPPORTED_DATATYPES = new Set(
  [
    'string',
    'boolean',
    'short',
    'int',
    'long',
    'integer',
    'decimal',
    'double',
    'float',
    'date',
    'time',
    'anyURI',
    'dateTime',
    'hexBinary',
  ].map((name) => XSD + name),
);
/** Half of the room that HealthyData leaves for one dataset (250,000 triples). */
const TRIPLE_BUDGET = 20_000;

const quadsByAsset = new Map(SEMANTIC_ASSETS.map((asset) => [asset, parseAsset(asset)]));
const allQuads: Quad[] = [...quadsByAsset.values()].flat();

function terms(quad: Quad): Term[] {
  return [quad.subject, quad.predicate, quad.object];
}

describe('semantic assets', () => {
  it('parse as Turtle in the default graph', () => {
    for (const [asset, quads] of quadsByAsset) {
      expect(quads.length, asset).toBeGreaterThan(0);
      expect(
        quads.every((quad) => quad.graph.termType === 'DefaultGraph'),
        asset,
      ).toBe(true);
    }
  });

  it('stay well within the triple budget', () => {
    expect(allQuads.length).toBeLessThan(TRIPLE_BUDGET);
  });

  it('use no language tags and only the literal datatypes that OneDB stores', () => {
    const literals = allQuads
      .map((quad) => quad.object)
      .filter((term) => term.termType === 'Literal');
    expect(literals.filter((literal) => literal.language !== '')).toEqual([]);
    expect(
      [...new Set(literals.map((literal) => literal.datatype.value))].filter(
        (datatype) => !SUPPORTED_DATATYPES.has(datatype),
      ),
    ).toEqual([]);
  });

  it('use blank nodes only for RDF lists', () => {
    const listNodes = new Set(
      allQuads
        .filter(
          (quad) => quad.predicate.value === `${RDF}first` || quad.predicate.value === `${RDF}rest`,
        )
        .map((quad) => quad.subject.value),
    );
    const otherBlankNodes = allQuads
      .flatMap(terms)
      .filter((term) => term.termType === 'BlankNode' && !listNodes.has(term.value));
    expect(otherBlankNodes).toEqual([]);
  });

  it('define every am:, mdl:, and shape: term that they use', () => {
    const defined = new Set(allQuads.map((quad) => quad.subject.value));
    const ownTerm = (term: Term) =>
      term.termType === 'NamedNode' &&
      [AM_NAMESPACE, MDL_NAMESPACE, SHAPES_NAMESPACE].some((namespace) =>
        term.value.startsWith(namespace),
      );
    const undefinedTerms = new Set(
      allQuads
        .flatMap((quad) => [quad.predicate, quad.object])
        .filter((term) => ownTerm(term) && !defined.has(term.value))
        .map((term) => term.value),
    );
    expect([...undefinedTerms]).toEqual([]);
  });
});
