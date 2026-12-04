// Installs the semantic assets of a profile in HealthyData and verifies that the installed triples
// equal the assets (ADR-0003, ADR-0006). The profile `demo` also stores the demo model (ADR-0007)
// when it is missing, and keeps a stored one as it is, edits included (ADR-0014). A repeated
// installation changes nothing; an installation over older assets replaces the stale triples in one
// transaction.

import type { Quad } from '@rdfjs/types';
import {
  ACC_TERMS,
  DEFAULT_SEMANTIC_BASE_IRI,
  RDF_TERMS,
  VOCABULARY_BASE,
  amIri,
} from '@webarchi/core';
import { modelIri } from '@webarchi/model-rdf';

import {
  type HealthyDataClient,
  toTripleInput,
  type Capabilities,
  type ObjectKind,
  type StoredTriple,
  type TripleInput,
} from './healthydata.ts';
import { DEMO_MODEL_ID, MODEL_OBJECT_KIND, demoModelTriples } from './demo-model.ts';
import { SKOLEM_BASE } from './skolemize.ts';
import { profileTriples, quadKey, toQuads, uniqueQuads, type InstallProfile } from './triples.ts';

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

/** The difference between the installed triples and the triples of one part of a profile. */
export interface PartState {
  /** Number of triples of the part. */
  readonly expected: number;
  /** Number of the part's triples found in HealthyData, current or stale. */
  readonly installed: number;
  /** Triples of the part that HealthyData does not have. */
  readonly missing: readonly Quad[];
  /** Triples in HealthyData that belong to the part but that the profile does not have. */
  readonly stale: readonly StoredTriple[];
}

/** The difference between HealthyData and a profile: its assets and, for `demo`, the demo model. */
export interface InstallationState {
  readonly profile: InstallProfile;
  readonly assets: PartState;
  /**
   * The demo model: what the profile `demo` expects, or for another profile a stored demo model,
   * which is then stale. `undefined` for another profile when none is stored. Where the model is
   * not kept, the grants on it count as stored triples of it, and are stale (#327).
   */
  readonly demoModel: PartState | undefined;
  /**
   * For the profile `demo`: the demo model is stored, and is kept as it is, edits included. It is
   * installed from its file only when it is missing (the user, 2026-10-11; ADR-0014).
   */
  readonly demoModelKept?: boolean;
}

function partsOf(state: InstallationState): PartState[] {
  return state.demoModel === undefined ? [state.assets] : [state.assets, state.demoModel];
}

/** Number of triples of the profile. */
export function expectedTriples(state: InstallationState): number {
  return partsOf(state).reduce((sum, part) => sum + part.expected, 0);
}

export function isCurrent(state: InstallationState): boolean {
  return partsOf(state).every((part) => part.missing.length === 0 && part.stale.length === 0);
}

export interface InstallOptions {
  /**
   * The base of instance IRIs (`WEBARCHI_SEMANTIC_BASE_IRI`), under which the demo model is
   * stored; the same as the app-api's. Default `DEFAULT_SEMANTIC_BASE_IRI`.
   */
  readonly semanticBaseIri?: string;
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

/**
 * The stored triples of the demo model: those of the model resource, and those of every resource
 * whose `mdl:model` is the model. The latter are read without metadata, as the app-api does.
 *
 * Beside them, the grants on the model (`acc:model`, ADR-0016), which live outside the model's
 * scope: they are no part of the model and are kept with a model that is kept, but they go with a
 * model that goes, as the app-api removes them when it deletes a model (#327). Left behind, they
 * would give their users the next demo model, which nobody gave them.
 */
async function readInstalledDemoModel(
  client: HealthyDataClient,
  model: string,
): Promise<{
  readonly all: StoredTriple[];
  readonly grants: StoredTriple[];
  readonly stored: boolean;
}> {
  const [own, resources, grants] = await Promise.all([
    client.triplesOfSubject(model),
    client.triplesOfSubjectsWith(RDF_TERMS.model, model, MODEL_OBJECT_KIND),
    client.triplesOfSubjectsWith(ACC_TERMS.model, model),
  ]);
  return {
    all: [...own, ...resources],
    grants,
    // The model resource with its class: the only triple of it whose object is mdl:Model.
    stored: own.some((triple) => triple.objectIri === RDF_TERMS.modelClass),
  };
}

/** A part that is kept as it is stored: nothing missing, nothing stale. */
function kept(installed: readonly StoredTriple[]): PartState {
  return { expected: installed.length, installed: installed.length, missing: [], stale: [] };
}

function compare(expected: readonly Quad[], installed: readonly StoredTriple[]): PartState {
  const expectedKeys = new Set(expected.map(quadKey));
  const installedKeys = new Set(installed.map((triple) => triple.key));
  return {
    expected: expected.length,
    installed: installed.length,
    missing: expected.filter((quad) => !installedKeys.has(quadKey(quad))),
    stale: installed.filter((triple) => !expectedKeys.has(triple.key)),
  };
}

const demoModelCache = new Map<string, readonly Quad[]>();

/** The quads of the demo model under a base IRI, loaded and mapped once per base and process. */
function demoModelQuads(baseIri: string): readonly Quad[] {
  let quads = demoModelCache.get(baseIri);
  if (quads === undefined) {
    quads = uniqueQuads(toQuads(demoModelTriples(baseIri)));
    demoModelCache.set(baseIri, quads);
  }
  return quads;
}

/**
 * Compares the triples in HealthyData with the triples of a profile. The demo model belongs to
 * the installation (its fixed ID), so a profile without it finds a stored demo model stale, and
 * the installation of that profile removes it. The profile `demo` keeps a stored demo model as it
 * is, edits included, and expects the file's only when none is stored; remnants of a demo model
 * without its model resource are then stale. The grants on the demo model are stale wherever the
 * model is not kept: with the model that a profile removes, and as remnants of a model that is
 * gone (#327). Imported models, and the grants on them, are never part of a profile.
 */
export async function readInstallationState(
  client: HealthyDataClient,
  profile: InstallProfile,
  options: InstallOptions = {},
): Promise<InstallationState> {
  const expectedAssets = profileTriples(profile);
  const baseIri = options.semanticBaseIri ?? DEFAULT_SEMANTIC_BASE_IRI;
  const [installedAssets, installedModel] = await Promise.all([
    readInstalledAssetTriples(client, expectedAssets),
    readInstalledDemoModel(client, modelIri(baseIri, DEMO_MODEL_ID)),
  ]);
  const assets = compare(expectedAssets, installedAssets);
  if (profile === 'demo' && installedModel.stored) {
    // Kept as it is stored, and its grants with it: they are not read as a part of it.
    return { profile, assets, demoModel: kept(installedModel.all), demoModelKept: true };
  }
  // No demo model is kept, so its grants are stale with whatever else is stored of it.
  const installed = [...installedModel.all, ...installedModel.grants];
  if (profile === 'demo') {
    return { profile, assets, demoModel: compare(demoModelQuads(baseIri), installed) };
  }
  return {
    profile,
    assets,
    demoModel: installed.length === 0 ? undefined : compare([], installed),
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
  /** Number of triples of the profile, the demo model included. */
  readonly triples: number;
  readonly inserted: number;
  readonly deleted: number;
}

/** One line per part: its triples, and how many are missing and stale. */
export function describeState(state: InstallationState): string[] {
  const line = (name: string, part: PartState) =>
    `Profile ${state.profile}, ${name}: ${part.expected} triples expected, ` +
    `${part.installed} installed, ${part.missing.length} missing, ${part.stale.length} stale.`;
  if (state.demoModel === undefined) {
    return [line('assets', state.assets)];
  }
  return [
    line('assets', state.assets),
    state.demoModelKept === true
      ? `Profile ${state.profile}, demo model: kept as stored, ${state.demoModel.installed} triples; ` +
        'it is installed from its file only when it is missing.'
      : line('demo model', state.demoModel),
  ];
}

/**
 * Installs a profile: adds the missing triples, replaces stale ones (which needs the mutation
 * token), then verifies that the installed triples equal the profile and that the whole dataset
 * conforms to the shapes. When nothing changed, HealthyData's own validation of every write
 * already guarantees conformance, so the audit is skipped.
 *
 * Stale triples of the assets and of the demo model are replaced in one transaction, so that new
 * shapes and the demo model that conforms to them arrive together. Missing triples of the demo
 * model are added in one batch of their own: HealthyData validates every batch, and a model split
 * over two batches could refer to resources that the first batch does not have yet.
 */
export async function installProfile(
  client: HealthyDataClient,
  profile: InstallProfile,
  options: InstallOptions & { readonly log?: (message: string) => void } = {},
): Promise<InstallResult> {
  const log = options.log ?? (() => undefined);
  const before = await readInstallationState(client, profile, options);
  const expected = expectedTriples(before);
  checkCapabilities(await client.capabilities(), expected);
  describeState(before).forEach((line) => {
    log(line);
  });

  const parts = partsOf(before);
  const stale = parts.flatMap((part) => part.stale);
  const missing = parts.flatMap((part) => part.missing);
  let outcome: InstallResult['outcome'] = 'current';
  if (stale.length > 0) {
    if (!client.canReplace) {
      throw new Error(
        `${stale.length} installed triples are stale; replacing them needs the installer client ` +
          'certificate (HEALTHYDATA_INSTALL_CLIENT_CERT_FILE, HEALTHYDATA_INSTALL_CLIENT_KEY_FILE)',
      );
    }
    await client.replace(
      stale.map((triple) => triple.tripleId),
      missing.map(toTripleInput),
    );
    outcome = 'updated';
  } else if (missing.length > 0) {
    const batches = toBatches(before.assets.missing.map(toTripleInput));
    const modelMissing = before.demoModel?.missing ?? [];
    if (modelMissing.length > 0) {
      const modelBatches = toBatches(modelMissing.map(toTripleInput));
      if (modelBatches.length > 1) {
        throw new Error('The demo model does not fit in one batch below the request body limit');
      }
      batches.push(...modelBatches);
    }
    for (const batch of batches) {
      await client.insertBatch(batch);
    }
    outcome = 'installed';
  }

  if (outcome !== 'current') {
    const after = await readInstallationState(client, profile, options);
    if (!isCurrent(after)) {
      throw new Error(
        `After the installation the triples still differ. ${describeState(after).join(' ')}`,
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
    triples: expected,
    inserted: outcome === 'current' ? 0 : missing.length,
    deleted: outcome === 'updated' ? stale.length : 0,
  };
}
