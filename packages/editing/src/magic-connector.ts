// A new element of the Magic Connector (iteration 12), after Archi's MagicConnectionCreationTool
// and MagicConnectionModelFactory (archi-master/com.archimatetool.editor/src/com/archimatetool/
// editor/diagram/tools/): the operation of "Create Element", the element in the top-level folder
// of its class, its object in the container with its top left at the click, and a relationship
// from the source to it with its connection, always forward, as one compound. The menus with
// their labels, the choice an item names, and the container under the click are the shell's.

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
