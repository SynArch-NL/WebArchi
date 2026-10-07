// The triples of an installation profile, and their canonical form for comparing them with the
// triples that HealthyData returns.

import type { Quad, Term } from '@rdfjs/types';

import { SEMANTIC_ASSETS, parseAsset, type SemanticAsset } from './assets.ts';
import { skolemize } from './skolemize.ts';

export type InstallProfile = 'empty' | 'demo';

/**
 * The assets per installation profile. `demo` gets its example model in iteration 4; until then it
 * equals `empty`.
 */
export const INSTALL_PROFILES: Readonly<Record<InstallProfile, readonly SemanticAsset[]>> = {
  empty: SEMANTIC_ASSETS,
  demo: SEMANTIC_ASSETS,
};

export function isInstallProfile(value: string): value is InstallProfile {
  return Object.hasOwn(INSTALL_PROFILES, value);
}

const XSD = 'http://www.w3.org/2001/XMLSchema#';

/** The datatype as HealthyData names it, for example `xsd:string`. */
export function datatypeToken(datatype: string): string {
  return datatype.startsWith(XSD) ? `xsd:${datatype.slice(XSD.length)}` : `<${datatype}>`;
}

/** A canonical key of an IRI or literal, the same for parsed assets and HealthyData reads. */
export function termKey(term: Term): string {
  if (term.termType === 'NamedNode') {
    return `<${term.value}>`;
  }
  if (term.termType === 'Literal') {
    return `${JSON.stringify(term.value)}^^${datatypeToken(term.datatype.value)}`;
  }
  throw new Error(`Unsupported RDF term type ${term.termType} for OneDB`);
}

export function quadKey(quad: Quad): string {
  return `${termKey(quad.subject)} ${termKey(quad.predicate)} ${termKey(quad.object)}`;
}

const profileCache = new Map<InstallProfile, readonly Quad[]>();

/**
 * The triples of a profile, with skolem IRIs instead of blank nodes and without duplicates. The
 * assets are parsed once per profile and process.
 */
export function profileTriples(profile: InstallProfile): readonly Quad[] {
  let triples = profileCache.get(profile);
  if (triples === undefined) {
    const quads = skolemize(INSTALL_PROFILES[profile].flatMap((asset) => parseAsset(asset)));
    triples = [...new Map(quads.map((quad) => [quadKey(quad), quad])).values()];
    profileCache.set(profile, triples);
  }
  return triples;
}
