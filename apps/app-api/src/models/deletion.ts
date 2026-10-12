/**
 * Deleting from a stored model, as Archi's model tree deletes (ADR-0014): what a delete takes along,
 * what it reports as its impact, and what restores it.
 *
 * Archi sources (Archi's own code, MIT; behaviour only): `views/tree/commands/DeleteCommandHandler`
 * (`canDelete`, `getObjectsToDelete`, `addFolderChildElements`, `addElementRelationships`,
 * `findReferencedDiagramModels`) and `diagram/commands/DiagramCommandFactory` (a diagram object goes
 * with its connections and its nested children, a connection with the connections attached to it).
 *
 * What a delete of concepts, views, and user folders takes along:
 *
 * - everything a deleted folder contains, its subfolders, concepts, and views;
 * - every relationship attached to a deleted concept, and in turn to a deleted relationship;
 * - every diagram object or connection that shows a deleted concept, in every view, with the
 *   diagram objects nested in it and the connections attached to it;
 * - every view reference to a deleted view;
 * - everything the deleted resources own: properties, features, bendpoints.
 *
 * Profiles stay, as in Archi. Nothing that stays refers to a deleted resource afterwards.
 */

import {
  RDF_CLASSES,
  RDF_FEATURES,
  RDF_TERMS,
  isSubtypeOf,
  type ModelObject,
  type RdfClassMapping,
} from '@webarchi/core';
import {
  decodeIriSegment,
  storedObject,
  triplesToObjects,
  type RdfTriple,
} from '@webarchi/model-rdf';

import type {
  HealthyDataClient,
  StoredTriple,
  SubjectGraph,
  SubjectPattern,
} from '../healthydata/client.ts';

/** A search covers at most this many objects; larger sets are searched in parallel chunks. */
const CHUNK = 200;

function predicateOf(feature: string): string {
  const mapping = RDF_FEATURES[feature];
  if (mapping === undefined || !('predicate' in mapping)) {
    throw new Error(`The RDF mapping stores no predicate for ${feature}`);
  }
  return mapping.predicate;
}

const PREDICATES = {
  source: predicateOf('ArchimateRelationship.source'),
  target: predicateOf('ArchimateRelationship.target'),
  element: predicateOf('DiagramModelArchimateObject.archimateElement'),
  relationship: predicateOf('DiagramModelArchimateConnection.archimateRelationship'),
  referencedModel: predicateOf('DiagramModelReference.referencedModel'),
  connectionTarget: predicateOf('DiagramModelConnection.target'),
  name: predicateOf('Nameable.name'),
};

const CLASS_BY_IRI: ReadonlyMap<string, readonly [string, RdfClassMapping]> = new Map(
  Object.entries(RDF_CLASSES as Readonly<Record<string, RdfClassMapping>>).map(
    ([name, mapping]) => [mapping.iri, [name, mapping] as const],
  ),
);

/** The class of a stored resource, by its name, with its mapping. */
export function classOf(
  triples: readonly StoredTriple[],
): readonly [string, RdfClassMapping] | undefined {
  for (const triple of triples) {
    if (triple.predicate === RDF_TERMS.type) {
      const found = CLASS_BY_IRI.get(triple.object);
      if (found !== undefined) {
        return found;
      }
    }
  }
  return undefined;
}

function valueOf(triples: readonly StoredTriple[], predicate: string): string | undefined {
  return triples.find((triple) => triple.predicate === predicate)?.object;
}

/** A reference to an object with an Archi ID within the model, from its IRI. */
export interface ObjectRef {
  readonly kind: 'folder' | 'concept' | 'view' | 'component' | 'profile';
  readonly id: string;
}

/** The kind and Archi ID of an IRI `<model>/<kind>/<encoded id>`; none for other IRIs. */
export function refOf(model: string, iri: string): ObjectRef | undefined {
  if (!iri.startsWith(`${model}/`)) {
    return undefined;
  }
  const [kind, encoded, ...rest] = iri.slice(model.length + 1).split('/');
  if (
    encoded === undefined ||
    rest.length > 0 ||
    (kind !== 'folder' &&
      kind !== 'concept' &&
      kind !== 'view' &&
      kind !== 'component' &&
      kind !== 'profile')
  ) {
    return undefined;
  }
  return { kind, id: decodeIriSegment(encoded) };
}

/** The resources that a delete takes along, by IRI, with their stored triples. */
export type Deletion = ReadonlyMap<string, readonly StoredTriple[]>;

/**
 * Everything that deleting the given resources takes along (see the module), found by searches
 * from the deleted resources outwards until nothing new turns up.
 */
export async function gatherDeletion(
  client: HealthyDataClient,
  model: string,
  roots: readonly SubjectGraph[],
): Promise<Deletion> {
  const graphs = new Map<string, readonly StoredTriple[]>();
  const inModel: SubjectPattern = {
    predicate: RDF_TERMS.model,
    objects: [{ termType: 'iri', value: model }],
  };
  const byObjects = async (predicate: string, subjects: readonly string[]) => {
    const chunks: string[][] = [];
    for (let start = 0; start < subjects.length; start += CHUNK) {
      chunks.push(subjects.slice(start, start + CHUNK));
    }
    const found = await Promise.all(
      chunks.map((chunk) =>
        client.subjectGraphsMatching([
          inModel,
          { predicate, objects: chunk.map((value) => ({ termType: 'iri' as const, value })) },
        ]),
      ),
    );
    return found.flat();
  };

  let frontier: SubjectGraph[] = [];
  for (const root of roots) {
    if (!graphs.has(root.subject)) {
      graphs.set(root.subject, root.triples);
      frontier.push(root);
    }
  }
  while (frontier.length > 0) {
    const of = (test: (className: string, mapping: RdfClassMapping) => boolean) =>
      frontier.flatMap((graph) => {
        const found = classOf(graph.triples);
        return found !== undefined && test(found[0], found[1]) ? [graph.subject] : [];
      });
    const concepts = of((_, mapping) => mapping.iriKind === 'concept');
    const relationships = of((name) => isSubtypeOf(name, 'ArchimateRelationship'));
    const elements = of(
      (name, mapping) =>
        mapping.iriKind === 'concept' && !isSubtypeOf(name, 'ArchimateRelationship'),
    );
    const views = of((_, mapping) => mapping.iriKind === 'view');
    const components = of((_, mapping) => mapping.iriKind === 'component');
    const folders = of((_, mapping) => mapping.iriKind === 'folder');
    const found = (
      await Promise.all([
        // What the resources contain: folder contents, diagram children, the connections that
        // start at a diagram component, and what each owns.
        byObjects(RDF_TERMS.container, [...concepts, ...views, ...components, ...folders]),
        byObjects(PREDICATES.source, concepts),
        byObjects(PREDICATES.target, concepts),
        byObjects(PREDICATES.element, elements),
        byObjects(PREDICATES.relationship, relationships),
        byObjects(PREDICATES.referencedModel, views),
        byObjects(PREDICATES.connectionTarget, components),
      ])
    ).flat();
    frontier = [];
    for (const graph of found) {
      if (!graphs.has(graph.subject)) {
        graphs.set(graph.subject, graph.triples);
        frontier.push(graph);
      }
    }
  }
  return graphs;
}

/** A deleted object as the impact of a delete reports it. */
export interface DeletedObject {
  readonly id: string;
  readonly type: string;
  readonly name: string;
}

/** What a delete takes along (Archi warns when it deletes what views show). */
export interface DeleteImpact {
  /** The deleted elements and relationships, the selected ones included. */
  readonly concepts: DeletedObject[];
  readonly views: DeletedObject[];
  readonly folders: DeletedObject[];
  /**
   * The diagram components that views keep showing no longer: those in views that stay, which
   * show a deleted concept or refer to a deleted view, or are nested in or attached to one.
   */
  readonly components: Omit<DeletedObject, 'name'>[];
}

/** The impact of a delete, sorted by ID within each kind. */
export function impactOf(model: string, deletion: Deletion): DeleteImpact {
  const impact: DeleteImpact = { concepts: [], views: [], folders: [], components: [] };
  const deletedViews = new Set<string>();
  for (const [subject, triples] of deletion) {
    const found = classOf(triples);
    if (found?.[1].iriKind === 'view') {
      deletedViews.add(subject);
    }
  }
  /** Whether a component lies within a deleted view, through its deleted containers. */
  const inDeletedView = (subject: string): boolean => {
    let current = subject;
    for (let depth = 0; depth < 100; depth++) {
      const container = valueOf(deletion.get(current) ?? [], RDF_TERMS.container);
      if (container === undefined || !deletion.has(container)) {
        return container !== undefined && deletedViews.has(container);
      }
      if (deletedViews.has(container)) {
        return true;
      }
      current = container;
    }
    return false;
  };
  for (const [subject, triples] of deletion) {
    const found = classOf(triples);
    const ref = refOf(model, subject);
    if (found === undefined || ref === undefined) {
      continue;
    }
    const [type, mapping] = found;
    const item = { id: ref.id, type, name: valueOf(triples, PREDICATES.name) ?? '' };
    if (mapping.iriKind === 'concept') {
      impact.concepts.push(item);
    } else if (mapping.iriKind === 'view') {
      impact.views.push(item);
    } else if (mapping.iriKind === 'folder') {
      impact.folders.push(item);
    } else if (mapping.iriKind === 'component' && !inDeletedView(subject)) {
      impact.components.push({ id: ref.id, type });
    }
  }
  for (const list of [impact.concepts, impact.views, impact.folders, impact.components]) {
    list.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  return impact;
}

/** A deleted object to restore, at its container and position, with what it contains. */
export interface Restorable {
  readonly container: ObjectRef;
  readonly position?: number;
  readonly object: ModelObject;
}

/**
 * What restores a delete: the deleted resources whose container stays, each with everything it
 * contains that was deleted with it, and the places of the deleted connections among those of
 * their targets.
 */
export function restorableOf(
  model: string,
  deletion: Deletion,
): {
  readonly objects: Restorable[];
  readonly targetPositions: Record<string, number>;
  readonly positions: Record<string, number>;
} {
  const rdf: RdfTriple[] = [];
  for (const triples of deletion.values()) {
    for (const { subject, predicate, object } of triples) {
      const term = storedObject(predicate, object);
      if (term !== undefined) {
        rdf.push({ subject, predicate, object: term });
      }
    }
  }
  const roots: { subject: string; container: ObjectRef; position: number | undefined }[] = [];
  const targetPositions: Record<string, number> = {};
  const positions: Record<string, number> = {};
  for (const [subject, triples] of deletion) {
    const containerIri = valueOf(triples, RDF_TERMS.container);
    const ref = refOf(model, subject);
    const targetPosition = valueOf(triples, RDF_TERMS.targetPosition);
    if (ref !== undefined && targetPosition !== undefined) {
      targetPositions[ref.id] = Number(targetPosition);
    }
    if (containerIri === undefined) {
      continue;
    }
    if (deletion.has(containerIri)) {
      // Within a deleted object: its stored place, which may differ from its index in the list.
      const position = valueOf(triples, RDF_TERMS.position);
      if (ref !== undefined && position !== undefined) {
        positions[ref.id] = Number(position);
      }
      continue;
    }
    const container = refOf(model, containerIri);
    if (container === undefined || ref === undefined) {
      // A resource without an Archi ID goes with its owner, which is deleted too.
      continue;
    }
    const position = valueOf(triples, RDF_TERMS.position);
    roots.push({
      subject,
      container,
      position: position === undefined ? undefined : Number(position),
    });
  }
  roots.sort((a, b) => (a.subject < b.subject ? -1 : a.subject > b.subject ? 1 : 0));
  const objects = triplesToObjects(
    rdf,
    model,
    roots.map((root) => root.subject),
  );
  return {
    objects: roots.flatMap((root) => {
      const object = objects.get(root.subject);
      return object === undefined
        ? []
        : [
            {
              container: root.container,
              ...(root.position === undefined ? {} : { position: root.position }),
              object,
            },
          ];
    }),
    targetPositions,
    positions,
  };
}

/** Whether a class goes into the folder list (`folders`) or the connection list of a container. */
export function listOf(className: string): 'folders' | 'connections' | 'contents' {
  if (className === 'Folder') {
    return 'folders';
  }
  return isSubtypeOf(className, 'DiagramModelConnection') ? 'connections' : 'contents';
}
