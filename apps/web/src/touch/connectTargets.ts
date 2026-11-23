// What the touch shell's `⊕` offers (touch-shell-plan §2.4, #172): the target first, then the
// relationship (the user's decision of 2026-11-22). The rules are the Magic Connector's of `core`,
// as the classic shell's menus use them: an element of the model is a target when a relationship
// that the view allows is valid from the source to it or from it to the source, unless one of the
// two is a relationship of the other (`isMagicConnectorTarget`); a new element is a target of the
// types that a relationship from the source may reach (`magicConnectorElementsFirst`), always
// forward, as Archi's Magic Connector creates it.

import {
  isMagicConnectorTarget,
  magicConnectorElementsFirst,
  magicConnectorTargetMenu,
  type AllowedInView,
  type ConceptRef,
  type RelationshipGraph,
  type RelationshipType,
  type RelationshipsMatrix,
} from '@webarchi/core';

/** A relationship that `⊕` offers: its type, and whether it goes from the target to the source. */
export interface RelationshipOption {
  readonly type: RelationshipType;
  readonly reverse: boolean;
}

export interface ConnectTargets {
  /** The relationships from the source to an existing concept, forward first; none for no target. */
  readonly optionsTo: (target: ConceptRef) => readonly RelationshipOption[];
  /** The element types that a new element connected from the source may have. */
  readonly newTypes: ReadonlySet<string>;
  /** The relationships from the source to a new element of a type, all forward. */
  readonly optionsToNew: (elementType: string) => readonly RelationshipOption[];
}

/**
 * The relationships between a source and an existing concept that `⊕` offers, forward first;
 * none to the source itself, nor when one of the two is a relationship of the other.
 */
export function optionsBetween(
  graph: RelationshipGraph,
  source: ConceptRef,
  target: ConceptRef,
  allowed: AllowedInView,
  matrix: RelationshipsMatrix,
): RelationshipOption[] {
  if (target.id === source.id || !isMagicConnectorTarget(graph, source, target)) {
    return [];
  }
  const { forward, reverse } = magicConnectorTargetMenu(graph, source, target, allowed, matrix);
  return [
    ...forward.map((type) => ({ type, reverse: false })),
    ...reverse.map((type) => ({ type, reverse: true })),
  ];
}

/** What `⊕` offers from a source, under the rules that the app-api installed. */
export function connectTargets(
  graph: RelationshipGraph,
  source: ConceptRef,
  allowed: AllowedInView,
  matrix: RelationshipsMatrix,
): ConnectTargets {
  const fresh = new Map<string, readonly RelationshipOption[]>(
    magicConnectorElementsFirst(graph, source, allowed, matrix).flatMap(({ elements }) =>
      elements.map(({ elementType, relationshipTypes }) => [
        elementType as string,
        relationshipTypes.map((type) => ({ type, reverse: false })),
      ]),
    ),
  );
  return {
    optionsTo: (target) => optionsBetween(graph, source, target, allowed, matrix),
    newTypes: new Set(fresh.keys()),
    optionsToNew: (elementType) => fresh.get(elementType) ?? [],
  };
}
