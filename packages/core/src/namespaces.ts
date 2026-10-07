// RDF namespaces of WebArchi's own vocabularies and shapes (ADR-0005, ADR-0006).

/** The ArchiMate language: concept classes, relationship rules, viewpoints, and value lists. */
export const AM_NAMESPACE = 'https://synarch.nl/ns/archimate#';

/** The modelling tool: models, folders, views, and other tool-level terms. */
export const MDL_NAMESPACE = 'https://synarch.nl/ns/modelling#';

/** The SHACL shapes that guard the structure of model data. */
export const SHAPES_NAMESPACE = 'https://synarch.nl/ns/shapes#';

/** The ArchiMate ontology that the `am:` classes are aligned to with `skos:exactMatch`. */
export const PURL_ARCHIMATE_NAMESPACE = 'https://purl.org/archimate#';

/** The default base of instance IRIs; each installation can configure its own. */
export const DEFAULT_SEMANTIC_BASE_IRI = 'https://synarch.nl/id/';

/** The IRI of a term of the `am:` vocabulary, for example `am:BusinessActor`. */
export function amIri(name: string): string {
  return AM_NAMESPACE + name;
}

/** The local name of an `am:` IRI, or `undefined` for IRIs outside the vocabulary. */
export function amName(iri: string): string | undefined {
  return iri.startsWith(AM_NAMESPACE) ? iri.slice(AM_NAMESPACE.length) : undefined;
}
