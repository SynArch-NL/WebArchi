// Dropping objects of the model tree on a view, as Archi's ArchimateDNDEditPolicy adds them
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/policies/
// ArchimateDNDEditPolicy.java, dnd/ArchimateDiagramTransferDropTargetListener.java):
// - elements become objects at the drop point, 150 apart, wrapped after 400 into rows 100 apart;
// - a relationship becomes a connection between the shown objects of its ends, and brings the
//   ends that the view does not show; a relationship to or from a relationship only when that
//   relationship's connection is shown;
// - a view becomes a reference, never the view itself;
// - the relationships of the dropped elements to the shown objects become connections too, unless
//   the drop is a copy (Ctrl held: ADD_ELEMENT_CONNECTIONS off), as the help view_addexisting says;
// - only objects of the same model; the drop lands in the container under the pointer.
// - the new objects and connections get what Archi's factory gives them: the figure and colours
//   of the model's appearance defaults, and their providers' text alignment
//   (ArchimateDiagramModelFactory, AddDiagramModelReferenceCommand).
// The plan is a pure function of the dropped objects, what is known of them, the scene, and the
// drop point; the view editor reads what is needed and runs it as one addComponents.

import {
  createArchiId,
  DEFAULT_APPEARANCE_DEFAULTS,
  isRelationshipType,
  newComponent,
  newComponentFormats,
  type AppearanceDefaults,
  type ComponentKind,
} from '@webarchi/core';
import type { Operation } from '@webarchi/app-api-client';
import { defaultSize, type Scene } from '@webarchi/notation';

/** The MIME type of a drag of objects of the model tree, in the browser's drag data. */
export const TREE_DRAG_FORMAT = 'application/x-webarchi-objects';

/** What a drag of the tree carries: the objects by ID and kind, of one model. */
export interface DraggedObjects {
  readonly modelId: string;
  readonly items: readonly {
    readonly id: string;
    readonly kind: 'element' | 'relationship' | 'view' | 'folder';
    /** The class of a concept, for the default size of its object. */
    readonly type?: string;
  }[];
}

/**
 * What a drop's data offers, as the browser's `DataTransfer` does: the formats it holds, and the
 * text of one. Named here so that the package needs no type of the DOM.
 */
export interface DragData {
  readonly types: readonly string[];
  getData(format: string): string;
}

/**
 * The type that names the model of a drag of the tree, beside the objects' type. A drag's data can
 * be read only at its drop, but its types also while it is over a target, so a view refuses a drag
 * of another model's tree already then, as Archi's AbstractDiagramTransferDropTargetListener does
 * in `isEnabled` (#414). The browser lowercases a type, so the model's ID is in it as the
 * hexadecimal digits of its UTF-8 bytes: IDs that differ only in case stay apart.
 */
export function treeDragModelFormat(modelId: string): string {
  const hex = Array.from(new TextEncoder().encode(modelId), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  return `application/x-webarchi-model.${hex}`;
}

/** Whether drag data, by its types alone as a dragover reads them, is of the tree of this model. */
export function isTreeDragOf(types: readonly string[], modelId: string): boolean {
  return types.includes(TREE_DRAG_FORMAT) && types.includes(treeDragModelFormat(modelId));
}

/** The dragged objects in a drop's data, or nothing when the drag is not the tree's. */
export function draggedObjects(dataTransfer: DragData): DraggedObjects | undefined {
  if (!dataTransfer.types.includes(TREE_DRAG_FORMAT)) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(dataTransfer.getData(TREE_DRAG_FORMAT)) as Partial<DraggedObjects>;
    if (typeof parsed.modelId !== 'string' || !Array.isArray(parsed.items)) {
      return undefined;
    }
    return { modelId: parsed.modelId, items: parsed.items };
  } catch {
    return undefined;
  }
}

/** A relationship with its ends, as the read models give it. */
export interface KnownRelationship {
  readonly id: string;
  readonly type: string;
  /** The ends, with the class of an element for the default size of its object when it is brought. */
  readonly source: {
    readonly id: string;
    readonly kind: 'element' | 'relationship';
    readonly type?: string;
  };
  readonly target: {
    readonly id: string;
    readonly kind: 'element' | 'relationship';
    readonly type?: string;
  };
}

export interface DropInput {
  readonly dragged: DraggedObjects;
  readonly viewId: string;
  /** The view that the drop is made on: its objects and connections are what is connected. */
  readonly scene: Scene;
  /**
   * The view as it was shown at the drop, when `scene` is a later read of it: the drop point lies on the
   * container as shown.
   */
  readonly shown?: Scene;
  /** The container under the pointer: a diagram object, or the view (`undefined`). */
  readonly containerId: string | undefined;
  /** The drop point, absolute, in units of the model: a fraction of a unit is rounded. */
  readonly at: { readonly x: number; readonly y: number };
  /** The relationships of every dropped element ("Model Relations"), and every dropped relationship. */
  readonly relationships: ReadonlyMap<string, readonly KnownRelationship[]>;
  /** Whether the drop is a copy (Ctrl held): the dropped elements then get no connections. */
  readonly copy: boolean;
  /** The ID of a new component; the client's own by default (ADR-0014). */
  readonly newId?: () => string;
  /** The model's appearance defaults, for the new objects and connections; Archi's by default. */
  readonly defaults?: AppearanceDefaults;
}

type Components = Extract<Operation, { type: 'addComponents' }>['components'];

/**
 * The addComponents of a drop, or nothing when it adds nothing, with the IDs of the new objects
 * (to select them once the view is read again).
 */
export function dropPlan(
  input: DropInput,
): { readonly operation: Operation; readonly objectIds: readonly string[] } | undefined {
  const { dragged, scene, relationships, copy } = input;
  const newId = input.newId ?? createArchiId;
  const defaults = input.defaults ?? DEFAULT_APPEARANCE_DEFAULTS;
  const container = (input.shown ?? scene).objects.find(
    (object) => object.id === input.containerId,
  );
  // The drop point in whole units, as Archi's draw2d points are (AbstractDNDEditPolicy
  // .getDropLocation): a point of the window is a fraction of a unit at most zooms and pans, and
  // the model stores whole bounds only (the app-api refuses others as InvalidObject).
  const origin = {
    x: Math.round(input.at.x) - (container?.bounds.x ?? 0),
    y: Math.round(input.at.y) - (container?.bounds.y ?? 0),
  };
  const place =
    container === undefined
      ? { kind: 'view' as const, id: input.viewId }
      : { kind: 'component' as const, id: container.id };

  // The concepts that the view shows, by their components (also those added by this drop).
  const shown = new Map<string, string[]>();
  const show = (conceptId: string, componentId: string) => {
    shown.set(conceptId, [...(shown.get(conceptId) ?? []), componentId]);
  };
  for (const object of scene.objects) {
    if (object.elementId !== undefined) {
      show(object.elementId, object.id);
    }
  }
  for (const connection of scene.connections) {
    if (connection.relationshipId !== undefined && !connection.hidden) {
      show(connection.relationshipId, connection.id);
    }
  }
  const connectionsShown = new Set(
    scene.connections.map(
      (each) => `${each.relationshipId ?? ''} ${each.sourceId} ${each.targetId}`,
    ),
  );

  // What to add (getElementsToAdd): the elements, the relationships whose ends can be shown, and
  // the views; a relationship brings the ends the view lacks (addRelationshipConcepts).
  const elements: string[] = [];
  /** A second object for the element of a relationship to itself (addRelationshipConcepts). */
  const again: string[] = [];
  const typeOf = new Map<string, string>();
  const relations: KnownRelationship[] = [];
  const views: string[] = [];
  const addUnique = (list: string[], id: string) => {
    if (!list.includes(id)) {
      list.push(id);
    }
  };
  const relationOf = (id: string): KnownRelationship | undefined =>
    relationships.get(id)?.find((each) => each.id === id) ??
    [...relationships.values()].flat().find((each) => each.id === id);
  for (const item of dragged.items) {
    if (item.kind === 'element') {
      addUnique(elements, item.id);
      if (item.type !== undefined) {
        typeOf.set(item.id, item.type);
      }
    } else if (item.kind === 'view' && item.id !== input.viewId) {
      addUnique(views, item.id);
    } else if (item.kind === 'relationship') {
      const relation = relationOf(item.id);
      if (relation === undefined || relations.some((each) => each.id === relation.id)) {
        continue;
      }
      const toRelationship =
        relation.source.kind === 'relationship' || relation.target.kind === 'relationship';
      if (toRelationship) {
        // Only when the other relationship's connection is shown.
        const other = relation.source.kind === 'relationship' ? relation.source : relation.target;
        if ((shown.get(other.id) ?? []).length === 0) {
          continue;
        }
      }
      relations.push(relation);
      for (const end of [relation.source, relation.target]) {
        if (end.kind === 'element' && (shown.get(end.id) ?? []).length === 0) {
          addUnique(elements, end.id);
        }
        if (end.kind === 'element' && end.type !== undefined && !typeOf.has(end.id)) {
          typeOf.set(end.id, end.type);
        }
      }
      // A relationship from an element to itself needs two objects of it for its connection.
      if (relation.source.kind === 'element' && relation.source.id === relation.target.id) {
        const id = relation.source.id;
        const occurrences =
          (shown.get(id) ?? []).length +
          (elements.includes(id) ? 1 : 0) +
          again.filter((each) => each === id).length;
        if (occurrences < 2) {
          again.push(id);
        }
      }
    }
  }
  if (elements.length === 0 && relations.length === 0 && views.length === 0) {
    return undefined;
  }

  const components: Components = [];
  const objectIds: string[] = [];
  let x = origin.x;
  let y = origin.y;
  const nextPlace = () => {
    x += 150;
    if (x > origin.x + 400) {
      x = origin.x;
      y += 100;
    }
  };
  const addedObjects: { readonly id: string; readonly conceptId: string }[] = [];
  // A dropped element's object has the default size of its figure, as a created one
  // (ArchimateDiagramModelFactory.createDiagramModelArchimateObject), and so does a reference.
  for (const elementId of [...elements, ...again]) {
    const id = newId();
    const conceptType = typeOf.get(elementId);
    const kind: ComponentKind = {
      eClass: 'DiagramModelArchimateObject',
      ...(conceptType === undefined ? {} : { conceptType }),
    };
    const figure = newComponentFormats(kind, defaults).figure ?? 0;
    components.push({
      container: place,
      object: newComponent(
        {
          eClass: 'DiagramModelArchimateObject',
          id,
          archimateElement: elementId,
          bounds: { x, y, ...defaultSize('DiagramModelArchimateObject', conceptType, figure) },
        },
        kind,
        defaults,
      ),
    });
    objectIds.push(id);
    addedObjects.push({ id, conceptId: elementId });
    show(elementId, id);
    nextPlace();
  }
  for (const viewId of views) {
    const id = newId();
    components.push({
      container: place,
      object: newComponent(
        {
          eClass: 'DiagramModelReference',
          id,
          referencedModel: viewId,
          bounds: { x, y, ...defaultSize('DiagramModelReference') },
        },
        { eClass: 'DiagramModelReference' },
        defaults,
      ),
    });
    objectIds.push(id);
    nextPlace();
  }

  /** A connection for a relationship between two shown components, once. */
  const connect = (relation: KnownRelationship, sourceId: string, targetId: string) => {
    const key = `${relation.id} ${sourceId} ${targetId}`;
    if (sourceId === targetId || connectionsShown.has(key)) {
      return;
    }
    connectionsShown.add(key);
    const id = newId();
    components.push({
      container: { kind: 'component', id: sourceId },
      object: newComponent(
        {
          eClass: 'DiagramModelArchimateConnection',
          id,
          archimateRelationship: relation.id,
          source: sourceId,
          target: targetId,
        },
        { eClass: 'DiagramModelArchimateConnection', conceptType: relation.type },
        defaults,
      ),
    });
    show(relation.id, id);
  };
  // The dropped relationships, between every shown source and target.
  for (const relation of relations) {
    for (const sourceId of shown.get(relation.source.id) ?? []) {
      for (const targetId of shown.get(relation.target.id) ?? []) {
        connect(relation, sourceId, targetId);
      }
    }
  }
  // The relationships of the added elements to the shown objects, unless the drop is a copy.
  if (!copy) {
    for (const added of addedObjects) {
      for (const relation of relationships.get(added.conceptId) ?? []) {
        if (!isRelationshipType(relation.type)) {
          continue;
        }
        if (relation.source.id === added.conceptId) {
          for (const targetId of shown.get(relation.target.id) ?? []) {
            connect(relation, added.id, targetId);
          }
        }
        if (relation.target.id === added.conceptId) {
          for (const sourceId of shown.get(relation.source.id) ?? []) {
            connect(relation, sourceId, added.id);
          }
        }
      }
    }
  }
  if (components.length === 0) {
    return undefined;
  }
  return { operation: { type: 'addComponents', components }, objectIds };
}
