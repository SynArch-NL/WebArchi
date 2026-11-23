// A new element of the Magic Connector (iteration 12), after Archi's MagicConnectionCreationTool
// and MagicConnectionModelFactory (archi-master/com.archimatetool.editor/src/com/archimatetool/
// editor/diagram/tools/): the operation of "Create Element", the element in the top-level folder
// of its class, its object in the container with its top left at the click, and a relationship
// from the source to it with its connection, always forward, as one compound. The menus with
// their labels, the choice an item names, and the container under the click are the shell's.
//
// The touch shell's `⊕` (touch-shell-plan §2.4, #172) asks for the target first: a new element,
// which it may name at once, or an element of the model that the view does not show yet, whose
// object comes with the relationship, a new one or one of the type that exists already, forward or
// in reverse, and its connection, as one compound too (`magicExistingOperation`). Archi's Magic
// Connector reaches only the objects that the view shows; this one is the touch shell's addition.

import type { Operation } from '@webarchi/app-api-client';
import {
  DEFAULT_APPEARANCE_DEFAULTS,
  newComponent,
  type AppearanceDefaults,
  type ElementType,
  type RelationshipType,
} from '@webarchi/core';
import type { Point, Scene } from '@webarchi/notation';

import { conceptIn } from './draw-connection.ts';

/** A new element of the Magic Connector, as it is to be written. */
export interface MagicElement {
  readonly sourceId: string;
  readonly containerId: string | undefined;
  readonly viewId: string;
  /** Where the click was, absolute: the top left corner of the new object. */
  readonly at: Point;
  readonly size: { readonly width: number; readonly height: number };
  readonly folder: string;
  readonly elementType: ElementType;
  /** The new element's name; without it, the specialization's or Archi's default name. */
  readonly name?: string;
  /** The new element's specialization, a profile of the model for its class. */
  readonly profile?: string;
  readonly relationshipType: RelationshipType;
  readonly ids: {
    readonly element: string;
    readonly object: string;
    readonly relationship: string;
    readonly connection: string;
  };
}

/**
 * The operation of a new element of the Magic Connector ("Create Element"): the element in the
 * top-level folder of its class, its object in the container with its top left at the click, and a
 * relationship from the source to it with its connection, always forward, as one compound.
 */
export function magicElementOperation(
  scene: Scene,
  created: MagicElement,
  /** The model's appearance defaults: the figure and colours of the new object and connection. */
  defaults: AppearanceDefaults = DEFAULT_APPEARANCE_DEFAULTS,
): Operation | undefined {
  const source = conceptIn(scene, created.sourceId);
  if (source === undefined) {
    return undefined;
  }
  const container = scene.objects.find((object) => object.id === created.containerId);
  return {
    type: 'compound',
    operations: [
      {
        type: 'createElement',
        folder: created.folder,
        elementType: created.elementType,
        id: created.ids.element,
        ...(created.name === undefined ? {} : { name: created.name }),
        ...(created.profile === undefined ? {} : { profile: created.profile }),
      },
      {
        type: 'addComponents',
        components: [
          {
            container:
              container === undefined
                ? { kind: 'view', id: created.viewId }
                : { kind: 'component', id: container.id },
            object: newComponent(
              {
                eClass: 'DiagramModelArchimateObject',
                id: created.ids.object,
                archimateElement: created.ids.element,
                bounds: {
                  x: Math.round(created.at.x - (container?.bounds.x ?? 0)),
                  y: Math.round(created.at.y - (container?.bounds.y ?? 0)),
                  ...created.size,
                },
              },
              { eClass: 'DiagramModelArchimateObject', conceptType: created.elementType },
              defaults,
            ),
          },
        ],
      },
      {
        type: 'createRelationship',
        relationshipType: created.relationshipType,
        source: source.id,
        target: created.ids.element,
        id: created.ids.relationship,
      },
      {
        type: 'addComponents',
        components: [
          {
            container: { kind: 'component', id: created.sourceId },
            object: newComponent(
              {
                eClass: 'DiagramModelArchimateConnection',
                id: created.ids.connection,
                archimateRelationship: created.ids.relationship,
                source: created.sourceId,
                target: created.ids.object,
              },
              { eClass: 'DiagramModelArchimateConnection', conceptType: created.relationshipType },
              defaults,
            ),
          },
        ],
      },
    ],
  };
}

/**
 * An element of the model that the view does not show yet, as the touch shell's `⊕` connects to
 * it: its new object, and a relationship between the source and it, a new one of a type or one
 * that exists already, from the source or, in reverse, to it.
 */
export interface MagicExisting {
  readonly sourceId: string;
  readonly containerId: string | undefined;
  readonly viewId: string;
  /** The top left corner of the new object, absolute. */
  readonly at: Point;
  readonly size: { readonly width: number; readonly height: number };
  readonly element: { readonly id: string; readonly type: ElementType };
  readonly relationship:
    | { readonly create: true; readonly type: RelationshipType; readonly id: string }
    | { readonly create: false; readonly type: RelationshipType; readonly id: string };
  /** Whether the relationship goes from the element to the source. */
  readonly reverse: boolean;
  readonly ids: { readonly object: string; readonly connection: string };
}

/**
 * The operation of `⊕` to an element that the view does not show: its object in the container
 * with its top left at the point, the relationship when it is new, and its connection between the
 * source and the new object in the relationship's direction, as one compound.
 */
export function magicExistingOperation(
  scene: Scene,
  connected: MagicExisting,
  /** The model's appearance defaults: the figure and colours of the new object and connection. */
  defaults: AppearanceDefaults = DEFAULT_APPEARANCE_DEFAULTS,
): Operation | undefined {
  const source = conceptIn(scene, connected.sourceId);
  if (source === undefined) {
    return undefined;
  }
  const container = scene.objects.find((object) => object.id === connected.containerId);
  const { relationship, reverse } = connected;
  return {
    type: 'compound',
    operations: [
      {
        type: 'addComponents',
        components: [
          {
            container:
              container === undefined
                ? { kind: 'view', id: connected.viewId }
                : { kind: 'component', id: container.id },
            object: newComponent(
              {
                eClass: 'DiagramModelArchimateObject',
                id: connected.ids.object,
                archimateElement: connected.element.id,
                bounds: {
                  x: Math.round(connected.at.x - (container?.bounds.x ?? 0)),
                  y: Math.round(connected.at.y - (container?.bounds.y ?? 0)),
                  ...connected.size,
                },
              },
              { eClass: 'DiagramModelArchimateObject', conceptType: connected.element.type },
              defaults,
            ),
          },
        ],
      },
      ...(relationship.create
        ? [
            {
              type: 'createRelationship' as const,
              relationshipType: relationship.type,
              source: reverse ? connected.element.id : source.id,
              target: reverse ? source.id : connected.element.id,
              id: relationship.id,
            },
          ]
        : []),
      {
        type: 'addComponents',
        components: [
          {
            container: {
              kind: 'component',
              id: reverse ? connected.ids.object : connected.sourceId,
            },
            object: newComponent(
              {
                eClass: 'DiagramModelArchimateConnection',
                id: connected.ids.connection,
                archimateRelationship: relationship.id,
                source: reverse ? connected.ids.object : connected.sourceId,
                target: reverse ? connected.sourceId : connected.ids.object,
              },
              { eClass: 'DiagramModelArchimateConnection', conceptType: relationship.type },
              defaults,
            ),
          },
        ],
      },
    ],
  };
}
