// The example model of the installation profile `demo`: Archisurance, stored through the same
// mapping as an import (ADR-0007), under a fixed model ID so that a repeated installation finds
// it. Its provenance has no time, so that its triples stay the same from one installation to
// the next.

import { readFileSync } from 'node:fs';

import { imagePathsOf, loadArchimateFile } from '@webarchi/archimate-io';
import { RDF_TERMS } from '@webarchi/core';
import {
  PROVENANCE,
  XSD_STRING,
  iri,
  literal,
  modelIri,
  modelToTriples,
  objectKindOf,
  type RdfTriple,
} from '@webarchi/model-rdf';
import type { ObjectKind } from './healthydata.ts';
import { datatypeToken } from './triples.ts';

export const DEMO_MODEL_ID = 'demo-archisurance';
export const DEMO_MODEL_FILE_NAME = 'Archisurance.archimate';

/** The copy of Archisurance among the generated assets (`pnpm generate:metamodel`). */
const DEMO_MODEL_ASSET = new URL('../assets/generated/Archisurance.archimate', import.meta.url);

/** The actor of the models that the installation stores. */
export function installationActorIri(baseIri: string): string {
  return `${baseIri}actor/installation`;
}

/** The triples of the demo model under the base IRI, the same at every installation. */
export function demoModelTriples(baseIri: string): RdfTriple[] {
  const file = loadArchimateFile(new Uint8Array(readFileSync(DEMO_MODEL_ASSET)));
  if (file.modelCheck.length > 0) {
    throw new Error(
      `The demo model has problems of Archi's model checker: ${file.modelCheck[0]?.message}`,
    );
  }
  const images = new Map<string, Uint8Array>();
  for (const path of imagePathsOf(file.model)) {
    const bytes = file.images.get(path);
    if (bytes !== undefined) {
      images.set(path, bytes);
    }
  }
  const triples = modelToTriples(file.model, { baseIri, modelId: DEMO_MODEL_ID, images });
  const model = modelIri(baseIri, DEMO_MODEL_ID);
  triples.push(
    {
      subject: model,
      predicate: PROVENANCE.attributedTo,
      object: iri(installationActorIri(baseIri)),
    },
    {
      subject: model,
      predicate: PROVENANCE.source,
      object: literal(DEMO_MODEL_FILE_NAME, XSD_STRING),
    },
  );
  return triples;
}

/**
 * The object kinds of model data, to read it without RDF metadata: the predicates of the mapping
 * and of the provenance. Another predicate reads as text; such a triple is not part of the demo
 * model and is replaced.
 */
export const MODEL_OBJECT_KIND: ObjectKind = (predicate) => {
  if (predicate === PROVENANCE.attributedTo || predicate === RDF_TERMS.type) {
    return { termType: 'iri' };
  }
  const kind = objectKindOf(predicate);
  if (kind?.termType === 'iri') {
    return kind;
  }
  return { termType: 'literal', datatype: datatypeToken(kind?.datatype ?? XSD_STRING) };
};
