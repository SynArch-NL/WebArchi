// The triples of a stored model (ADR-0007) as plain values, independent of HealthyData's API and
// of RDF libraries, so that the mapping runs in the browser as well as in Node. Subjects and
// predicates are always IRIs; OneDB has no blank nodes, language tags, or named graphs.

export interface RdfIri {
  readonly termType: 'iri';
  readonly value: string;
}

export interface RdfLiteral {
  readonly termType: 'literal';
  /** The lexical form. */
  readonly value: string;
  /** The IRI of the datatype, for example `http://www.w3.org/2001/XMLSchema#int`. */
  readonly datatype: string;
}

export type RdfObject = RdfIri | RdfLiteral;

export interface RdfTriple {
  readonly subject: string;
  readonly predicate: string;
  readonly object: RdfObject;
}

const XSD = 'http://www.w3.org/2001/XMLSchema#';

export const XSD_STRING = `${XSD}string`;
export const XSD_INT = `${XSD}int`;
export const XSD_BOOLEAN = `${XSD}boolean`;
export const XSD_HEX_BINARY = `${XSD}hexBinary`;
export const XSD_DATE_TIME = `${XSD}dateTime`;

export function iri(value: string): RdfIri {
  return { termType: 'iri', value };
}

export function literal(value: string, datatype: string): RdfLiteral {
  return { termType: 'literal', value, datatype };
}
