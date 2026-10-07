/**
 * Reads the ArchiMate metamodel that the semantic installation put in OneDB (ADR-0003,
 * ADR-0006): concept classes, relationship rules, viewpoints, and value lists. OneDB is the
 * authoritative source; the generated tables of `@webarchi/core` give the order and categories
 * and are the vocabulary that the installed data must fit.
 */

import {
  ACCESS_TYPES,
  AM_NAMESPACE,
  ELEMENT_CATEGORIES,
  ELEMENT_TYPES,
  JUNCTION_TYPES,
  MATRIX_RELATIONSHIP_CONCEPT,
  RELATIONSHIP_TYPES,
  RelationshipsMatrix,
  amIri,
  amName,
  getElementCategory,
  isConceptType,
  isElementType,
  isRelationshipType,
  type MatrixConcept,
  type RelationshipType,
  type ViewpointDefinition,
} from '@webarchi/core';

import type { HealthyDataClient, StoredTriple, SubjectGraph } from '../healthydata/client.ts';
import type { MetamodelContract } from './contract.ts';

const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
const OWL = 'http://www.w3.org/2002/07/owl#';
const SKOS = 'http://www.w3.org/2004/02/skos/core#';
const DCTERMS_SOURCE = 'http://purl.org/dc/terms/source';

export type MetamodelErrorCode = 'MetamodelNotInstalled' | 'MetamodelMismatch';

export class MetamodelError extends Error {
  override readonly name = 'MetamodelError';
  readonly code: MetamodelErrorCode;

  constructor(code: MetamodelErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

type ConceptTypeEntry = MetamodelContract['conceptTypes'][number];
type ValueEntry = MetamodelContract['accessTypes'][number];
type ViewpointEntry = MetamodelContract['viewpoints'][number];

export interface InstalledMetamodel {
  readonly contract: MetamodelContract;
  /** The relationship matrix of the installed rules, for the relationship rules of core. */
  readonly matrix: RelationshipsMatrix;
  readonly viewpoints: readonly ViewpointDefinition[];
}

function objectsOf(graph: SubjectGraph, predicate: string): string[] {
  return graph.triples.filter((triple) => triple.predicate === predicate).map((t) => t.object);
}

function bySubject(triples: readonly StoredTriple[]): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const triple of triples) {
    result.set(triple.subject, [...(result.get(triple.subject) ?? []), triple.object]);
  }
  return result;
}

function mismatch(message: string): MetamodelError {
  return new MetamodelError(
    'MetamodelMismatch',
    `The installed metamodel does not fit this app-api: ${message}`,
  );
}

function matrixConcept(iri: string): MatrixConcept {
  const name = amName(iri);
  if (name === MATRIX_RELATIONSHIP_CONCEPT) {
    return MATRIX_RELATIONSHIP_CONCEPT;
  }
  if (name === undefined || !isElementType(name)) {
    throw mismatch(`unknown rule concept ${iri}`);
  }
  return name;
}

function single(values: readonly string[] | undefined, what: string): string {
  const [value] = values ?? [];
  if (values?.length !== 1 || value === undefined) {
    throw mismatch(`${what} must have exactly one value`);
  }
  return value;
}

function readValues(
  graphs: readonly SubjectGraph[],
  scheme: string,
  expected: readonly { readonly name: string; readonly value: string | number }[],
  concept: string,
): ValueEntry[] {
  const installed = new Map(
    graphs
      .filter((graph) => objectsOf(graph, `${SKOS}inScheme`).includes(amIri(scheme)))
      .map((graph) => [graph.subject, single(objectsOf(graph, `${SKOS}notation`), graph.subject)]),
  );
  if (installed.size !== expected.length) {
    throw mismatch(`${scheme} has ${installed.size} values, expected ${expected.length}`);
  }
  return expected.map(({ name }) => {
    const iri = amIri(`${concept}-${name}`);
    const notation = installed.get(iri);
    if (notation === undefined) {
      throw mismatch(`${iri} is missing`);
    }
    return { id: name, iri, notation };
  });
}

/** Reads and checks the installed metamodel. */
export async function loadInstalledMetamodel(
  client: HealthyDataClient,
): Promise<InstalledMetamodel> {
  const [classes, ontologies, sources, targets, keys, keyLetters, viewpointGraphs, values] =
    await Promise.all([
      client.subjectGraphsOfType(`${OWL}Class`),
      client.subjectGraphsOfType(`${OWL}Ontology`),
      client.triplesWithPredicate(amIri('ruleSource')),
      client.triplesWithPredicate(amIri('ruleTarget')),
      client.triplesWithPredicate(amIri('relationshipKeys')),
      client.triplesWithPredicate(amIri('relationshipKey')),
      client.subjectGraphsOfType(amIri('Viewpoint')),
      client.subjectGraphsOfType(`${SKOS}Concept`),
    ]);

  const labels = new Map(
    classes.map((graph) => [graph.subject, objectsOf(graph, RDFS_LABEL)[0]] as const),
  );
  if (labels.size === 0 || keys.length === 0) {
    throw new MetamodelError(
      'MetamodelNotInstalled',
      'HealthyData has no ArchiMate metamodel; the semantic installation has not run',
    );
  }

  // Concept types in core's order, with their installed labels and key letters.
  const letters = new Map<string, string>();
  for (const { subject, object } of keyLetters) {
    if (letters.has(subject)) {
      throw mismatch(`${subject} has more than one key letter`);
    }
    letters.set(subject, object);
  }
  const conceptTypes: ConceptTypeEntry[] = [...ELEMENT_TYPES, ...RELATIONSHIP_TYPES].map((type) => {
    const iri = amIri(type);
    const label = labels.get(iri);
    if (label === undefined) {
      throw mismatch(`concept class ${iri} is missing`);
    }
    if (isElementType(type)) {
      return { id: type, iri, label, kind: 'element', category: getElementCategory(type) };
    }
    const relationshipKey = letters.get(iri);
    if (relationshipKey === undefined) {
      throw mismatch(`relationship class ${iri} has no key letter`);
    }
    return { id: type, iri, label, kind: 'relationship', relationshipKey };
  });

  // The relationship rules as a matrix table.
  const ruleSources = bySubject(sources);
  const ruleTargets = bySubject(targets);
  const table: Partial<Record<MatrixConcept, Partial<Record<MatrixConcept, string>>>> = {};
  for (const { subject: rule, object: relationKeys } of keys) {
    const source = matrixConcept(single(ruleSources.get(rule), `source of ${rule}`));
    const target = matrixConcept(single(ruleTargets.get(rule), `target of ${rule}`));
    const row = (table[source] ??= {});
    if (row[target] !== undefined) {
      throw mismatch(`two rules for ${source} -> ${target}`);
    }
    row[target] = relationKeys;
  }
  const keyMap: Record<string, RelationshipType> = {};
  for (const [iri, letter] of letters) {
    const name = amName(iri);
    if (name === undefined || !isRelationshipType(name)) {
      throw mismatch(`key letter on unknown relationship class ${iri}`);
    }
    keyMap[letter] = name;
  }
  let matrix: RelationshipsMatrix;
  try {
    matrix = new RelationshipsMatrix(table, keyMap);
  } catch (error: unknown) {
    throw mismatch(error instanceof Error ? error.message : String(error));
  }

  // Viewpoints, sorted by label as Archi lists them.
  const viewpoints: ViewpointEntry[] = viewpointGraphs
    .map((graph) => {
      const allowed = objectsOf(graph, amIri('allowedConcept')).map((iri) => {
        const name = amName(iri);
        if (name === undefined || !isConceptType(name)) {
          throw mismatch(`viewpoint ${graph.subject} allows unknown concept ${iri}`);
        }
        return name;
      });
      return {
        id: single(objectsOf(graph, amIri('viewpointId')), `ID of ${graph.subject}`),
        iri: graph.subject,
        label: single(objectsOf(graph, RDFS_LABEL), `label of ${graph.subject}`),
        allowedConceptTypes: [...ELEMENT_TYPES, ...RELATIONSHIP_TYPES].filter((type) =>
          allowed.includes(type),
        ),
      };
    })
    .sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));

  // The ontology IRI is the namespace without its '#'.
  const ontology = ontologies.find((graph) => graph.subject === AM_NAMESPACE.slice(0, -1));
  const contract: MetamodelContract = {
    source: {
      iri: (ontology && objectsOf(ontology, DCTERMS_SOURCE)[0]) ?? null,
      versionInfo: (ontology && objectsOf(ontology, `${OWL}versionInfo`)[0]) ?? null,
    },
    elementCategories: ELEMENT_CATEGORIES.map(({ id, elementTypes }) => ({
      id,
      elementTypes: [...elementTypes],
    })),
    conceptTypes,
    relationshipRules: table,
    viewpoints,
    accessTypes: readValues(values, 'AccessTypes', ACCESS_TYPES, 'AccessType'),
    junctionTypes: readValues(values, 'JunctionTypes', JUNCTION_TYPES, 'JunctionType'),
  };

  return {
    contract,
    matrix,
    viewpoints: viewpoints.map(({ id, label, allowedConceptTypes }) => ({
      id,
      name: label,
      elementTypes: allowedConceptTypes.filter(isElementType),
      relationshipTypes: allowedConceptTypes.filter(isRelationshipType),
    })),
  };
}
