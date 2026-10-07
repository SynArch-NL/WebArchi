// Validates data the way HealthyData does: shacl-engine 1.1.2 with @rdfjs/data-model and
// @rdfjs/dataset, with the shapes stored in the same graph as the data.

import dataModel from '@rdfjs/data-model';
import datasets from '@rdfjs/dataset';
import type { DataFactory, DatasetCore, Quad } from '@rdfjs/types';
import { Parser } from 'n3';
import { Validator } from 'shacl-engine';

import { SEMANTIC_ASSETS, parseAsset } from '../src/index.ts';

const SH = 'http://www.w3.org/ns/shacl#';

type ShaclFactory = DataFactory & { dataset(quads?: Iterable<Quad>): DatasetCore };

const factory: ShaclFactory = Object.assign(Object.create(dataModel) as DataFactory, {
  dataset: (quads?: Iterable<Quad>) => datasets.dataset(quads),
});

/** All semantic assets, parsed once. */
export const assetQuads: readonly Quad[] = SEMANTIC_ASSETS.flatMap((asset) =>
  parseAsset(asset, factory),
);

export const PREFIXES = `
@prefix am: <https://synarch.nl/ns/archimate#> .
@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix mdl: <https://synarch.nl/ns/modelling#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix model: <https://synarch.nl/id/model/m1/> .
@prefix c: <https://synarch.nl/id/model/m1/concept/> .
`;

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

/** Validates the assets plus the given model data and returns the violations. */
export async function validate(turtle: string): Promise<Violation[]> {
  const dataset = factory.dataset([...assetQuads, ...parseTurtle(turtle)]);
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
