// Generate View: which elements and connections a view generated for some elements shows, and the
// viewpoints and name that its dialog offers.
// Ported from Archi (MIT, THIRD_PARTY_NOTICES.md), com.archimatetool.editor/…/tools/:
//   GenerateViewCommand.java  getElementsToAdd, addElement, and the connections of
//                             createDiagramModel
//   GenerateViewDialog.java   the viewpoints that allow every selected element, and the name
//
// Deviations from Archi (refinement of iteration 14):
// - The places of the objects are not Archi's columns: the app-api lays the view out (ELK).
// - Connections to connections are followed to the end of their chains. Archi adds them while it
//   iterates over the view it changes, so that it reaches a chain only as far as that iteration
//   happens to go.

import type { ConceptType, ViewpointDefinition } from './generated/metamodel.ts';
import { isElementType } from './metamodel.ts';
import {
  createRelationshipGraph,
  type ConceptRef,
  type RelationshipRef,
} from './relationship-rules.ts';
import { getAllViewpoints, isAllowedConcept } from './viewpoints.ts';

/** What a generated view shows, in the order in which Archi adds it. */
export interface GeneratedViewContent {
  /** The selected elements, each once, in the order of the selection. */
  readonly selected: readonly ConceptRef[];
  /** The elements related to them that the viewpoint allows, each once and not selected. */
  readonly related: readonly ConceptRef[];
  /**
   * The relationships that get a connection, each once: first those between the elements, then
   * those between an element and a relationship that has a connection.
   */
  readonly connections: readonly RelationshipRef[];
}

/**
 * The content of a view generated for elements (`GenerateViewCommand`): the elements, then the
 * elements related to each of them in either direction that the viewpoint allows (for a related
 * relationship, its ends that are elements). `relationships` holds at least every relationship
 * of the elements on the view and of the relationships among them. A relationship gets a connection when both of its
 * ends are on the view and, unless `allConnections`, one of them is selected; a relationship
 * between an element and a relationship with a connection gets one too, whatever
 * `allConnections` says.
 */
export function generatedViewContent(
  elements: readonly ConceptRef[],
  relationships: Iterable<RelationshipRef>,
  viewpoint: ViewpointDefinition,
  allConnections: boolean,
): GeneratedViewContent {
  const all = [...relationships];
  const graph = createRelationshipGraph(all);
  const byId = new Map(all.map((relationship) => [relationship.id, relationship]));

  const selected: ConceptRef[] = [];
  for (const element of elements) {
    if (isElementType(element.type) && !selected.some((item) => item.id === element.id)) {
      selected.push(element);
    }
  }

  // addElement: an element that the viewpoint allows; for a relationship, its ends that are
  // elements.
  const added: ConceptRef[] = [];
  const add = (concept: ConceptRef) => {
    if (isElementType(concept.type)) {
      if (
        isAllowedConcept(viewpoint, concept.type) &&
        !added.some((item) => item.id === concept.id)
      ) {
        added.push(concept);
      }
      return;
    }
    const relationship = byId.get(concept.id);
    for (const end of relationship === undefined
      ? []
      : [relationship.source, relationship.target]) {
      if (isElementType(end.type)) {
        add(end);
      }
    }
  };
  for (const element of selected) {
    add(element);
    for (const relationship of graph.outgoing(element.id)) {
      add(relationship.target);
    }
    for (const relationship of graph.incoming(element.id)) {
      add(relationship.source);
    }
  }
  const isSelected = (id: string) => selected.some((item) => item.id === id);
  const related = added.filter((item) => !isSelected(item.id));
  const nodes = [...selected, ...related];
  const onView = new Set(nodes.map((node) => node.id));

  const connections: RelationshipRef[] = [];
  const connected = new Set<string>();
  const connect = (relationship: RelationshipRef) => {
    if (!connected.has(relationship.id)) {
      connected.add(relationship.id);
      connections.push(relationship);
    }
  };
  for (const source of nodes) {
    for (const relationship of graph.outgoing(source.id)) {
      const target = relationship.target.id;
      if (!onView.has(target)) {
        continue;
      }
      if (!allConnections && !isSelected(source.id) && !isSelected(target)) {
        continue;
      }
      connect(relationship);
    }
  }
  // Connections to connections, also to those that this adds.
  // The array's iterator also visits what the loop appends.
  for (const shown of connections) {
    for (const node of nodes) {
      for (const relationship of graph.outgoing(shown.id)) {
        if (relationship.target.id === node.id) {
          connect(relationship);
        }
      }
      for (const relationship of graph.incoming(shown.id)) {
        if (relationship.source.id === node.id) {
          connect(relationship);
        }
      }
    }
  }
  return { selected, related, connections };
}

/**
 * The viewpoints that the dialog of Generate View offers (`GenerateViewDialog`): those that allow
 * every selected element type, "None" first and the others by name.
 */
export function generateViewViewpoints(types: readonly ConceptType[]): ViewpointDefinition[] {
  return getAllViewpoints().filter((viewpoint) =>
    types.every((type) => isAllowedConcept(viewpoint, type)),
  );
}

/** The name that the dialog of Generate View proposes: "Generated View for <first element>". */
export function generatedViewName(firstElementLabel: string): string {
  return `Generated View for ${firstElementLabel}`;
}
