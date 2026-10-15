// The select actions of a view: Select Objects of Same Type and Select in Model Tree.
// Ported from Archi (MIT, THIRD_PARTY_NOTICES.md), com.archimatetool.editor/…/diagram/actions/:
//   SelectSameObjectTypeAction.java  getObjectClass, calculateEnabled, and run
//   SelectElementInTreeAction.java   calculateEnabled and run
// Select All is the diagram package's `selectAll`, on the scene that knows the hidden connections.

import type { AnyDiagramModel } from './generated/model-types.ts';

type Fields = Readonly<Record<string, unknown>>;

const textOf = (object: Fields, name: string): string | undefined =>
  typeof object[name] === 'string' ? object[name] : undefined;

/** Every component of a view: each object, the connections that start at it, then its children. */
function componentsOf(view: AnyDiagramModel): Fields[] {
  const result: Fields[] = [];
  const connections = (owner: Fields) => {
    for (const connection of Array.isArray(owner.sourceConnections)
      ? (owner.sourceConnections as Fields[])
      : []) {
      result.push(connection);
      connections(connection);
    }
  };
  const visit = (object: Fields) => {
    result.push(object);
    connections(object);
    (Array.isArray(object.children) ? (object.children as Fields[]) : []).forEach(visit);
  };
  const children = (view as unknown as Fields).children;
  (Array.isArray(children) ? (children as Fields[]) : []).forEach(visit);
  return result;
}

/**
 * The type that Select Objects of Same Type compares (`getObjectClass`): the class of the concept
 * that a component shows, or else the class of the diagram component itself.
 */
function typeOf(component: Fields, conceptClass: (id: string) => string | undefined) {
  const concept =
    textOf(component, 'archimateElement') ?? textOf(component, 'archimateRelationship');
  return concept === undefined ? textOf(component, 'eClass') : conceptClass(concept);
}

/**
 * What Select Objects of Same Type selects: every object, nested ones too, and every connection of
 * the view of a type that a selected component has, when there is more than one; otherwise nothing,
 * and the selection stays. Classes are compared, so a specialization does not count, both kinds of
 * junction match, and a legend matches a note. A hidden connection cannot be selected.
 */
export function sameTypeSelection(
  view: AnyDiagramModel,
  selected: readonly string[],
  conceptClass: (id: string) => string | undefined,
  hidden: (connectionId: string) => boolean = () => false,
): string[] {
  const components = componentsOf(view);
  const chosen = new Set(selected);
  const types = new Set(
    components
      .filter((component) => chosen.has(String(component.id)))
      .map((component) => typeOf(component, conceptClass))
      .filter((type): type is string => type !== undefined),
  );
  const result = components
    .filter((component) => {
      const type = typeOf(component, conceptClass);
      return type !== undefined && types.has(type) && !hidden(String(component.id));
    })
    .map((component) => String(component.id));
  return result.length > 1 ? result : [];
}

/**
 * What Select in Model Tree selects in the tree (`SelectElementInTreeAction`): the concept of each
 * selected object or connection, the view of each selected view reference, and the view itself
 * when it is selected (its background), each once. Notes, groups, images, and plain connections
 * have nothing in the tree; the action is enabled when the result is not empty.
 */
export function modelTreeSelection(view: AnyDiagramModel, selected: readonly string[]): string[] {
  const byId = new Map(componentsOf(view).map((component) => [String(component.id), component]));
  const result: string[] = [];
  for (const id of selected) {
    const component = byId.get(id);
    const target =
      id === view.id
        ? view.id
        : component === undefined
          ? undefined
          : (textOf(component, 'archimateElement') ??
            textOf(component, 'archimateRelationship') ??
            (component.eClass === 'DiagramModelReference'
              ? textOf(component, 'referencedModel')
              : undefined));
    if (target !== undefined && !result.includes(target)) {
      result.push(target);
    }
  }
  return result;
}
