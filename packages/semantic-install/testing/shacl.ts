// Validates data the way HealthyData does: shacl-engine 1.1.3 with @rdfjs/data-model and
// @rdfjs/dataset, with the shapes stored in the same graph as the data. For the tests of this
// package and, through `@webarchi/semantic-install/testing`, of the app-api (#324), whose
// tsconfig includes `rdfjs-modules.d.ts` for the types of these packages.

import dataModel from '@rdfjs/data-model';
import datasets from '@rdfjs/dataset';
import type { DataFactory, DatasetCore, Quad } from '@rdfjs/types';
import { Parser } from 'n3';
import { Validator } from 'shacl-engine';

import type { RdfTriple } from '@webarchi/model-rdf';

import { SEMANTIC_ASSETS, parseAsset, toQuads as toQuadsWith } from '../src/index.ts';

const SH = 'http://www.w3.org/ns/shacl#';

type ShaclFactory = DataFactory & { dataset(quads?: Iterable<Quad>): DatasetCore };

const factory: ShaclFactory = Object.assign(Object.create(dataModel) as DataFactory, {
  dataset: (quads?: Iterable<Quad>) => datasets.dataset(quads),
});

/** All semantic assets, parsed once. */
export const assetQuads: readonly Quad[] = SEMANTIC_ASSETS.flatMap((asset) =>
  parseAsset(asset, factory),
);

/** The model IRI `models:m1` and its resources per kind, as ADR-0007 names them. */
export const PREFIXES = `
@prefix am: <https://synarch.nl/ns/archimate#> .
@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix mdl: <https://synarch.nl/ns/modelling#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix models: <https://synarch.nl/id/model/> .
@prefix m: <https://synarch.nl/id/model/m1/> .
@prefix f: <https://synarch.nl/id/model/m1/folder/> .
@prefix c: <https://synarch.nl/id/model/m1/concept/> .
@prefix p: <https://synarch.nl/id/model/m1/profile/> .
@prefix v: <https://synarch.nl/id/model/m1/view/> .
@prefix d: <https://synarch.nl/id/model/m1/component/> .
`;

/** Short forms of the IRIs in violations, for readable expectations. */
const SHORT_FORMS: readonly (readonly [string, string])[] = [
  ['https://synarch.nl/ns/archimate#', 'am:'],
  ['https://synarch.nl/ns/modelling#', 'mdl:'],
  ['https://synarch.nl/ns/shapes#', 'shape:'],
  ['http://www.w3.org/2000/01/rdf-schema#', 'rdfs:'],
  ['http://purl.org/dc/terms/', 'dcterms:'],
  ['https://synarch.nl/id/model/m1/folder/', 'f:'],
  ['https://synarch.nl/id/model/m1/concept/', 'c:'],
  ['https://synarch.nl/id/model/m1/profile/', 'p:'],
  ['https://synarch.nl/id/model/m1/view/', 'v:'],
  ['https://synarch.nl/id/model/m1/component/', 'd:'],
  ['https://synarch.nl/id/model/m1/', 'm:'],
  ['https://synarch.nl/id/model/', 'models:'],
];

export function shortForm(iri: string): string {
  const match = SHORT_FORMS.find(([namespace]) => iri.startsWith(namespace));
  return match ? match[1] + iri.slice(match[0].length) : iri;
}

export function parseTurtle(turtle: string): Quad[] {
  return new Parser({ format: 'text/turtle', factory, blankNodePrefix: 'data-' }).parse(
    PREFIXES + turtle,
  );
}

export interface Violation {
  readonly focusNode: string;
  readonly path: string | undefined;
  /** The constraint component without namespace and suffix, for example `MinCount`. */
  readonly constraint: string;
  readonly sourceShape: string;
}

/** Validates the assets plus the given model data and returns the violations, in short forms. */
export async function violationsOf(turtle: string): Promise<Violation[]> {
  return (await validate(turtle)).map(({ focusNode, path, constraint, sourceShape }) => ({
    focusNode: shortForm(focusNode),
    path: path === undefined ? undefined : shortForm(path),
    constraint,
    sourceShape: shortForm(sourceShape),
  }));
}

/** Validates the assets plus the given model data and returns the violations. */
export async function validate(turtle: string): Promise<Violation[]> {
  return validateQuads(parseTurtle(turtle));
}

/** The quads of triples that packages/model-rdf maps a model to. */
export function toQuads(triples: readonly RdfTriple[]): Quad[] {
  return toQuadsWith(triples, factory);
}

/**
 * Validates the assets plus the given triples, as packages/model-rdf maps a model to them or as
 * HealthyData stores them, and returns the violations.
 */
export async function validateTriples(triples: readonly RdfTriple[]): Promise<Violation[]> {
  return validateQuads(toQuads(triples));
}

/** Validates the assets plus the given quads of model data and returns the violations. */
export async function validateQuads(quads: readonly Quad[]): Promise<Violation[]> {
  const dataset = factory.dataset([...assetQuads, ...quads]);
  const report = await new Validator(dataset, { factory }).validate({ dataset });
  return report.results
    .filter((result) => result.severity.value === `${SH}Violation`)
    .map((result) => ({
      focusNode: result.focusNode.term.value,
      path: result.path
        ?.map((step) => step.predicates?.map((term) => term.value).join('|'))
        .join('/'),
      constraint: result.constraintComponent.value
        .slice(SH.length)
        .replace('ConstraintComponent', ''),
      sourceShape: result.shape.ptr.term.value,
    }));
}
