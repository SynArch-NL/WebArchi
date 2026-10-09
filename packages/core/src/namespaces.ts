// RDF namespaces of WebArchi's own vocabularies and shapes (ADR-0005, ADR-0006).

/**
 * The base of all of WebArchi's own vocabularies, their ontology IRIs, and shapes. Model data
 * never lives under it (it uses SEMANTIC_BASE_IRI), so every IRI under it belongs to the
 * installed semantic assets.
 */
export const VOCABULARY_BASE = 'https://synarch.nl/ns/';

/** The ArchiMate language: concept classes, relationship rules, viewpoints, and value lists. */
export const AM_NAMESPACE = `${VOCABULARY_BASE}archimate#`;

/** The modelling tool: models, folders, views, and other tool-level terms. */
export const MDL_NAMESPACE = `${VOCABULARY_BASE}modelling#`;

/** The SHACL shapes that guard the structure of model data. */
export const SHAPES_NAMESPACE = `${VOCABULARY_BASE}shapes#`;

/** The ArchiMate ontology that the `am:` classes are aligned to with `skos:exactMatch`. */
export const PURL_ARCHIMATE_NAMESPACE = 'https://purl.org/archimate#';

/** The default base of instance IRIs; each installation can configure its own. */
export const DEFAULT_SEMANTIC_BASE_IRI = 'https://synarch.nl/id/';

/**
 * Whether a text can be the base of instance IRIs: an absolute IRI without white space that ends
 * with a slash. The app-api and the installer check their configuration with it, so that both
 * accept the same bases and find the same models.
 */
export function isSemanticBaseIri(value: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\S+\/$/i.test(value);
}

/** The IRI of a term of the `am:` vocabulary, for example `am:BusinessActor`. */
export function amIri(name: string): string {
  return AM_NAMESPACE + name;
}

/** The local name of an `am:` IRI, or `undefined` for IRIs outside the vocabulary. */
export function amName(iri: string): string | undefined {
  return iri.startsWith(AM_NAMESPACE) ? iri.slice(AM_NAMESPACE.length) : undefined;
}
