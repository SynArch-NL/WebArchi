// ARM in a view (Archi: CreateNestedArchimateConnectionsWithDialogCommand, NewNestedRelationDialog,
// NewNestedRelationsDialog; archi-master/com.archimatetool.editor/src/com/archimatetool/editor/
// diagram/commands and diagram/dialog), rebuilt on core's ported rules (nested-relations.ts): when
// element objects are nested in an element's object, by a move, a new element of the palette, or a
// drop from the model tree, and the model's ARM settings offer it, the dialog offers new
// relationships from the parent to each child, and the connections of the hidden relationships
// that the view lacks are added. Everything goes into the edit of the nesting, as one compound.

import type { Operation } from '@webarchi/app-api-client';
import {
  canAddNewRelationship,
  missingNestedConnections,
  nestedRelationshipOptions,
  offersNewRelationship,
  type AllowedInView,
  type ArmOffer,
  type ArmSettings,
  type ConceptRef,
  type MissingConnection,
  type NestedRelationshipOption,
  type RelationshipGraph,
  type RelationshipsMatrix,
} from '@webarchi/core';

/** An object of a view that shows an element, as ARM looks at it. */
export interface ArmObject {
  readonly objectId: string;
  readonly concept: ConceptRef;
  readonly name: string;
}

/** What ARM looks at when objects are nested in an element's object. */
export interface ArmInput {
  readonly settings: ArmSettings;
  readonly offer: ArmOffer;
  readonly parent: ArmObject;
  /** The objects nested in the parent by the edit, which show elements. */
  readonly children: readonly ArmObject[];
  /** All the objects directly in the parent after the edit. */
  readonly parentChildren: readonly string[];
  /** The connections of the view after the edit. */
  readonly connections: readonly {
    readonly id: string;
    readonly sourceId: string;
    readonly targetId: string;
    readonly relationshipId?: string;
  }[];
  /** The relationships of the parent and the children. */
  readonly graph: RelationshipGraph;
  readonly matrix: RelationshipsMatrix;
  /** The relationship types that the viewpoint of the view allows (VIEWPOINTS_HIDE_PALETTE_ELEMENTS). */
  readonly allowed: AllowedInView;
}

/** A child for which the dialog offers new relationships, with the options in ARM's order. */
export interface ArmRow {
  readonly child: ArmObject;
  readonly options: readonly NestedRelationshipOption[];
}

/** What ARM does for a nesting: the rows of the dialog, and the connections that it adds. */
export interface ArmPlan {
  readonly parent: ArmObject;
  readonly rows: readonly ArmRow[];
  readonly missing: readonly MissingConnection[];
}

/**
 * What ARM does when objects are nested in an element's object, or nothing when the settings do
 * not offer it for this kind of nesting (ConnectionPreferences.createRelationWhen*). A child gets a
 * row when the model has no relationship of an offered type between it and the parent and an
 * offered type is valid (`canAddNewRelationship`), unless it is a junction or the viewpoint allows
 * none of the valid types.
 */
export function armPlan(input: ArmInput): ArmPlan | undefined {
  const { settings, parent, graph, matrix } = input;
  if (!offersNewRelationship(settings, input.offer)) {
    return undefined;
  }
  const rows = input.children.flatMap((child): ArmRow[] => {
    if (
      child.concept.type === 'Junction' ||
      !canAddNewRelationship(graph, parent.concept, child.concept, settings, matrix)
    ) {
      return [];
    }
    const options = nestedRelationshipOptions(
      graph,
      parent.concept,
      child.concept,
      settings,
      input.allowed,
      matrix,
    );
    return options.length === 0 ? [] : [{ child, options }];
  });
  const missing = missingNestedConnections(
    graph,
    { objectId: parent.objectId, concept: parent.concept },
    input.children.map(({ objectId, concept }) => ({ objectId, concept })),
    input.parentChildren,
    input.connections,
    settings,
  );
  return { parent, rows, missing };
}

/**
 * The operations of ARM after the dialog: for each chosen option, the relationship and its
 * connection between the parent's and the child's objects (CreateRelationshipAndDiagramArchimate
 * ConnectionCommand); then a connection for each missing one (CreateDiagramArchimateConnection
 * Command). A connection belongs to its source.
 */
export function armOperations(
  plan: ArmPlan,
  chosen: ReadonlyMap<string, NestedRelationshipOption>,
  newId: () => string,
): Operation[] {
  const connection = (relationshipId: string, sourceId: string, targetId: string): Operation => ({
    type: 'addComponents',
    components: [
      {
        container: { kind: 'component', id: sourceId },
        object: {
          eClass: 'DiagramModelArchimateConnection',
          id: newId(),
          archimateRelationship: relationshipId,
          source: sourceId,
          target: targetId,
        },
      },
    ],
  });
  const operations: Operation[] = [];
  for (const row of plan.rows) {
    const option = chosen.get(row.child.objectId);
    if (option === undefined) {
      continue;
    }
    const relationshipId = newId();
    // From the parent: an offered type, or a reverse specialization (NestedConnectionInfo); the
    // concepts alone cannot tell when the child shows the parent's element.
    const fromParent =
      option.type === 'SpecializationRelationship' ? option.reverse : !option.reverse;
    const [sourceId, targetId] = fromParent
      ? [plan.parent.objectId, row.child.objectId]
      : [row.child.objectId, plan.parent.objectId];
    operations.push(
      {
        type: 'createRelationship',
        relationshipType: option.type,
        source: option.source.id,
        target: option.target.id,
        id: relationshipId,
      },
      connection(relationshipId, sourceId, targetId),
    );
  }
  for (const missing of plan.missing) {
    operations.push(connection(missing.relationship.id, missing.sourceId, missing.targetId));
  }
  return operations;
}

/**
 * The option that a row takes when another row's choice is copied to it with Ctrl
 * (NewNestedRelationsDialog `Mapping.setSelected`): the option of the same type in the same
 * direction, if the row has one.
 */
export function sameChoice(
  options: readonly NestedRelationshipOption[],
  chosen: NestedRelationshipOption | undefined,
): NestedRelationshipOption | undefined | 'keep' {
  if (chosen === undefined) {
    return undefined;
  }
  return (
    options.find((option) => option.type === chosen.type && option.reverse === chosen.reverse) ??
    'keep'
  );
}
