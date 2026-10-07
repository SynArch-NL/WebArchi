// Installs the semantic assets of a profile in HealthyData and verifies that the installed triples
// equal the assets (ADR-0003, ADR-0006). A repeated installation changes nothing; an installation
// over older assets replaces the stale triples in one transaction.

import type { Quad } from '@rdfjs/types';
import { VOCABULARY_BASE, amIri } from '@webarchi/core';

import {
  type HealthyDataClient,
  toTripleInput,
  type Capabilities,
  type ObjectKind,
  type StoredTriple,
  type TripleInput,
} from './healthydata.ts';
import { SKOLEM_BASE } from './skolemize.ts';
import { profileTriples, quadKey, type InstallProfile } from './triples.ts';

/** HealthyData must validate with this SHACL profile (development agreements §3). */
export const REQUIRED_SHACL_PROFILE = 'SHACL Core 1.0';

/** The IRIs of asset subjects start with one of these. Model data lives under SEMANTIC_BASE_IRI. */
export const ASSET_NAMESPACES = [VOCABULARY_BASE, SKOLEM_BASE] as const;

/** Leave room below HealthyData's 8 MiB request body limit for one batch. */
const MAX_BATCH_BYTES = 7 * 1024 * 1024;

const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type';
const OWL = 'http://www.w3.org/2002/07/owl#';
const SKOS = 'http://www.w3.org/2004/02/skos/core#';
const SH = 'http://www.w3.org/ns/shacl#';

/**
 * The `rdf:type`s of asset subjects that are always inspected, so that stale subjects are found
 * even when the current assets no longer use their type. List nodes have no type; they are found
 * through the triples that refer to them.
 */
const KNOWN_ASSET_TYPES = [
  `${OWL}Ontology`,
  `${OWL}Class`,
  `${OWL}ObjectProperty`,
  `${OWL}DatatypeProperty`,
  `${SKOS}ConceptScheme`,
  `${SKOS}Concept`,
  `${SH}NodeShape`,
  `${SH}PropertyShape`,
  amIri('RelationshipRule'),
  amIri('Viewpoint'),
];

/**
 * Asset types with thousands of subjects of a fixed shape. They are read without metadata, which
 * is about twenty times faster (0.7 instead of 13 seconds for the 3,841 relationship rules); the
 * object kinds follow from the predicate. A relationship rule has IRIs as objects, except for
 * `am:relationshipKeys`.
 */
const FIXED_SHAPE_TYPES: ReadonlyMap<string, ObjectKind> = new Map([
  [
    amIri('RelationshipRule'),
    (predicate: string) =>
      predicate === amIri('relationshipKeys')
        ? { termType: 'literal', datatype: 'xsd:string' }
        : { termType: 'iri' },
  ],
]);

export function isAssetIri(iri: string): boolean {
  return ASSET_NAMESPACES.some((namespace) => iri.startsWith(namespace));
}

/** The difference between the installed assets and the assets of a profile. */
export interface InstallationState {
  readonly profile: InstallProfile;
  /** Number of triples in the profile. */
  readonly expected: number;
  /** Number of asset triples found in HealthyData. */
  readonly installed: number;
  /** Triples of the profile that HealthyData does not have. */
  readonly missing: readonly Quad[];
  /** Asset triples in HealthyData that the profile does not have. */
  readonly stale: readonly StoredTriple[];
}

export function isCurrent(state: InstallationState): boolean {
  return state.missing.length === 0 && state.stale.length === 0;
}

async function readInstalledAssetTriples(
  client: HealthyDataClient,
  expected: readonly Quad[],
): Promise<StoredTriple[]> {
  const types = new Set([
    ...KNOWN_ASSET_TYPES,
    ...expected
      .filter((quad) => quad.predicate.value === RDF_TYPE && isAssetIri(quad.subject.value))
      .map((quad) => quad.object.value),
  ]);
  const reads = [...types].map((type) =>
    client.triplesOfSubjectsOfType(type, FIXED_SHAPE_TYPES.get(type)),
  );
  const byId = new Map<string, StoredTriple>();
  for (const triples of await Promise.all(reads)) {
    for (const triple of triples) {
      if (isAssetIri(triple.subject)) {
        byId.set(triple.tripleId, triple);
      }
    }
  }

  // Follow the references to untyped list nodes, also through lists of lists.
  const read = new Set<string>();
  const objectIris = (triples: Iterable<StoredTriple>) =>
    [...triples].flatMap((triple) => (triple.objectIri === undefined ? [] : [triple.objectIri]));
  let pending = objectIris(byId.values());
  while (pending.length > 0) {
    const next: string[] = [];
    for (const iri of pending) {
      if (!iri.startsWith(SKOLEM_BASE) || read.has(iri)) {
        continue;
      }
      read.add(iri);
      const triples = await client.triplesOfSubject(iri);
      for (const triple of triples) {
        byId.set(triple.tripleId, triple);
      }
      next.push(...objectIris(triples));
    }
    pending = next;
  }
  return [...byId.values()];
}

/** Compares the asset triples in HealthyData with the triples of a profile. */
export async function readInstallationState(
  client: HealthyDataClient,
  profile: InstallProfile,
): Promise<InstallationState> {
  const expected = profileTriples(profile);
  const expectedKeys = new Set(expected.map(quadKey));
  const installed = await readInstalledAssetTriples(client, expected);
  const installedKeys = new Set(installed.map((triple) => triple.key));
  return {
    profile,
    expected: expected.length,
    installed: installed.length,
    missing: expected.filter((quad) => !installedKeys.has(quadKey(quad))),
    stale: installed.filter((triple) => !expectedKeys.has(triple.key)),
  };
}

/** Fails unless HealthyData offers SHACL Core 1.0 with room for the assets. */
export function checkCapabilities(capabilities: Capabilities, assetTriples: number): void {
  if (capabilities.profile !== REQUIRED_SHACL_PROFILE) {
    throw new Error(
      `HealthyData validates with "${capabilities.profile}", WebArchi needs "${REQUIRED_SHACL_PROFILE}"`,
    );
  }
  if (capabilities.limits.maxDataTriples < assetTriples) {
    throw new Error(
      `HealthyData allows ${capabilities.limits.maxDataTriples} triples, the assets alone have ${assetTriples}`,
    );
  }
}

/** Splits triples into batches that stay below the request body limit, keeping their order. */
export function toBatches(
  items: readonly TripleInput[],
  maxBytes: number = MAX_BATCH_BYTES,
): TripleInput[][] {
  const batches: TripleInput[][] = [];
  let current: TripleInput[] = [];
  let size = 0;
  for (const item of items) {
    const itemSize = Buffer.byteLength(JSON.stringify(item)) + 1;
    if (current.length > 0 && size + itemSize > maxBytes) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(item);
    size += itemSize;
  }
  if (current.length > 0) {
    batches.push(current);
  }
  return batches;
}

export interface InstallResult {
  /** `current`: nothing to do; `installed`: missing triples added; `updated`: stale triples replaced. */
  readonly outcome: 'current' | 'installed' | 'updated';
  readonly profile: InstallProfile;
  readonly triples: number;
  readonly inserted: number;
  readonly deleted: number;
}

/**
 * Installs a profile: adds the missing triples, replaces stale ones (which needs the mutation
 * token), then verifies that the installed assets equal the profile and that the whole dataset
 * conforms to the shapes. When nothing changed, HealthyData's own validation of every write
 * already guarantees conformance, so the audit is skipped.
 */
export async function installProfile(
  client: HealthyDataClient,
  profile: InstallProfile,
  log: (message: string) => void = () => undefined,
): Promise<InstallResult> {
  const before = await readInstallationState(client, profile);
  checkCapabilities(await client.capabilities(), before.expected);
  log(
    `Profile ${profile}: ${before.expected} triples, ${before.missing.length} missing, ` +
      `${before.stale.length} stale.`,
  );

  let outcome: InstallResult['outcome'] = 'current';
  if (before.stale.length > 0) {
    if (!client.canReplace) {
      throw new Error(
        `${before.stale.length} installed asset triples are stale; replacing them needs the ` +
          'HealthyData mutation token (HEALTHYDATA_MUTATION_TOKEN)',
      );
    }
    await client.replace(
      before.stale.map((triple) => triple.tripleId),
      before.missing.map(toTripleInput),
    );
    outcome = 'updated';
  } else if (before.missing.length > 0) {
    for (const batch of toBatches(before.missing.map(toTripleInput))) {
      await client.insertBatch(batch);
    }
    outcome = 'installed';
  }

  if (outcome !== 'current') {
    const after = await readInstallationState(client, profile);
    if (!isCurrent(after)) {
      throw new Error(
        `After the installation ${after.missing.length} triples are missing and ` +
          `${after.stale.length} are stale`,
      );
    }
    const validation = await client.validateDataset();
    if (!validation.valid) {
      throw new Error(
        `The dataset does not conform to the shapes: ${JSON.stringify(validation.errors.slice(0, 5))}`,
      );
    }
  }
  return {
    outcome,
    profile,
    triples: before.expected,
    inserted: outcome === 'current' ? 0 : before.missing.length,
    deleted: outcome === 'updated' ? before.stale.length : 0,
  };
}
