// Port of the connection rules of Archi's diagram editor
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/policies/
// ArchimateDiagramConnectionPolicy.java: isValidConnectionSource and isValidConnection) and of
// getExistingRelationshipsOfType of diagram/commands/CreateDiagramArchimateConnectionWithDialogCommand.java.
// MIT licence; see THIRD_PARTY_NOTICES.md.
//
// Deviations from Archi:
// - The ends are plain values that say what a diagram component is, instead of EMF objects, so
//   the same rules run in the browser and in the app-api.
// - The relationship type of the Magic Connector, `null` in Archi, is `undefined`.
// - isValidConnectionSource also holds the check of getConnectionCreateCommand that only a
//   concept starts a relationship or the Magic Connector.
// - A plain connection is never an end. Archi gets the same result another way: a plain
//   connection's edit part has no GRAPHICAL_NODE_ROLE, so nothing can be connected to it.

import type { RelationshipType } from './generated/metamodel.ts';
import { isRelationshipType } from './metamodel.ts';
import { relationshipsMatrix, type RelationshipsMatrix } from './relationships-matrix.ts';
import {
  isValidRelationship,
  isValidRelationshipStart,
  type ConceptRef,
  type RelationshipGraph,
  type RelationshipRef,
} from './relationship-rules.ts';

/** The class of a plain connection, which the View group's Connection tool draws. */
export const PLAIN_CONNECTION = 'DiagramModelConnection';

/**
 * What a connection draws: a relationship of a type, or a plain connection. `undefined` is the
 * Magic Connector, which chooses the type once both ends are known.
 */
export type ConnectionType = RelationshipType | typeof PLAIN_CONNECTION;

/**
 * A diagram component as an end of a connection: the object of an element or the connection of a
 * relationship (both show a concept), a note (a legend is a note), a group, a view reference, or
 * anything else, such as a plain connection or an image, which is never an end.
 */
export type ConnectionEnd =
  | { readonly kind: 'concept'; readonly concept: ConceptRef }
  | { readonly kind: 'note' | 'group' | 'reference' | 'other' };

/** The end that a component of a class is, with the concept it shows, if any. */
export function connectionEndOf(eClass: string, concept?: ConceptRef): ConnectionEnd {
  switch (eClass) {
    case 'DiagramModelArchimateObject':
    case 'DiagramModelArchimateConnection':
      return concept === undefined ? { kind: 'other' } : { kind: 'concept', concept };
    case 'DiagramModelNote':
      return { kind: 'note' };
    case 'DiagramModelGroup':
      return { kind: 'group' };
    case 'DiagramModelReference':
      return { kind: 'reference' };
    default:
      return { kind: 'other' };
  }
}

/** The classes of the components that are not a concept's but take a plain connection. */
const VISUAL_CLASSES: ReadonlySet<string> = new Set([
  'DiagramModelNote',
  'DiagramModelGroup',
  'DiagramModelReference',
]);

/**
 * True if a plain connection may join components of these classes (the plain connection of
 * `isValidConnection`): a note, a group, or a view reference at one end, and at the other one of
 * those, an element's object, or a relationship's connection.
 */
export function isValidPlainConnection(sourceClass: string, targetClass: string): boolean {
  const connectable = (eClass: string) =>
    VISUAL_CLASSES.has(eClass) ||
    eClass === 'DiagramModelArchimateObject' ||
    eClass === 'DiagramModelArchimateConnection';
  return (
    connectable(sourceClass) &&
    connectable(targetClass) &&
    (VISUAL_CLASSES.has(sourceClass) || VISUAL_CLASSES.has(targetClass))
  );
}

/** Whether an end shows a relationship: the connection of a relationship. */
const isConnectionEnd = (end: ConnectionEnd): boolean =>
  end.kind === 'concept' && isRelationshipType(end.concept.type);

/**
 * True if a connection of the type may start at `source` (ArchimateDiagramConnectionPolicy
 * `getConnectionCreateCommand` with `isValidConnectionSource`): a plain connection from any end;
 * the Magic Connector from any concept; a relationship from a concept whose relationships allow it
 * to start there.
 */
export function isValidConnectionSource(
  graph: RelationshipGraph,
  source: ConnectionEnd,
  type: ConnectionType | undefined,
  matrix: RelationshipsMatrix = relationshipsMatrix,
): boolean {
  if (source.kind === 'other') {
    return false;
  }
  if (type === PLAIN_CONNECTION) {
    return true;
  }
  if (source.kind !== 'concept') {
    return false;
  }
  return type === undefined || isValidRelationshipStart(graph, source.concept, type, matrix);
}

/**
 * True if a connection of the type may join `source` and `target`
 * (ArchimateDiagramConnectionPolicy `isValidConnection`):
 * - a plain connection when a note, a group, or a view reference is at one of its ends, also from
 *   such an object to itself;
 * - a relationship between two concepts that are not both relationships, under the relationship
 *   rules; the Magic Connector accepts any such pair, and offers the valid types afterwards.
 */
export function isValidConnection(
  graph: RelationshipGraph,
  source: ConnectionEnd,
  target: ConnectionEnd,
  type: ConnectionType | undefined,
  matrix: RelationshipsMatrix = relationshipsMatrix,
): boolean {
  if (source.kind === 'other' || target.kind === 'other') {
    return false;
  }
  if (type === PLAIN_CONNECTION) {
    const visual = (end: ConnectionEnd) =>
      end.kind === 'note' || end.kind === 'group' || end.kind === 'reference';
    return visual(source) || visual(target);
  }
  if (
    source.kind !== 'concept' ||
    target.kind !== 'concept' ||
    (isConnectionEnd(source) && isConnectionEnd(target))
  ) {
    return false;
  }
  if (type === undefined) {
    return true;
  }
  return isValidRelationship(graph, source.concept, target.concept, type, matrix);
}

/**
 * The relationships of exactly the type from `source` to `target`, in their order, which Archi
 * offers to reference instead of creating another one
 * (CreateDiagramArchimateConnectionWithDialogCommand `getExistingRelationshipsOfType`).
 */
export function existingRelationshipsOfType(
  graph: RelationshipGraph,
  source: ConceptRef,
  target: ConceptRef,
  type: RelationshipType,
): RelationshipRef[] {
  return [...graph.outgoing(source.id)].filter(
    (relationship) => relationship.type === type && relationship.target.id === target.id,
  );
}
