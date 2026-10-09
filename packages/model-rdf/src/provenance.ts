// The provenance of a stored model (ADR-0007): who stored it, when, and from which file. The
// import of the app-api and the installation of the demo model write it the same way.

import { XSD_DATE_TIME, XSD_STRING, iri, literal, type RdfObject } from './triples.ts';

const PROV = 'http://www.w3.org/ns/prov#';

export const PROVENANCE = {
  /** The actor that stored the model (an IRI). */
  attributedTo: `${PROV}wasAttributedTo`,
  /** When the model was stored (`xsd:dateTime`). */
  generatedAt: `${PROV}generatedAtTime`,
  /** The name of the file that the model came from (`xsd:string`). */
  source: 'http://purl.org/dc/terms/source',
} as const;

/** The object of a provenance triple from its raw stored value; `undefined` for other predicates. */
export function provenanceObject(predicate: string, raw: string): RdfObject | undefined {
  switch (predicate) {
    case PROVENANCE.attributedTo:
      return iri(raw);
    case PROVENANCE.generatedAt:
      return literal(raw, XSD_DATE_TIME);
    case PROVENANCE.source:
      return literal(raw, XSD_STRING);
    default:
      return undefined;
  }
}
