// The Magic Connector (iteration 12), after Archi's MagicConnectionCreationTool and
// MagicConnectionModelFactory (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/
// diagram/tools/):
// - on an existing object or connection: a menu of the valid relationship types forward, then,
//   after a separator, those in reverse, which create the relationship the other way round;
// - on empty space, a group, a note, or a component that it does not take: a menu of the
//   relationship types with the layers of element types below them, or with Ctrl the layers with
//   their element types and the relationship types below those; a choice creates the element
//   in the container under the point and the relationship to it, as one "Create Element";
// - the menus come from `core` (magic-connector.ts) under the installed rules; this module gives
//   them their labels, names the choice of an item, and finds the container under the click; the
//   operation of a new element is `magicElementOperation` of `@webarchi/editing`.

import {
  RELATIONSHIP_TYPES,
  defaultName,
  type ElementType,
  type MagicConnectorLayer,
  type RelationshipType,
} from '@webarchi/core';
import { connectionAt, objectAt } from '@webarchi/diagram';
import type { Point, Scene } from '@webarchi/notation';

import type { MenuEntry } from '../../menu/ContextMenu.tsx';

/** What a choice of the Magic Connector's menus makes. */
export type MagicChoice =
  | { readonly kind: 'relationship'; readonly type: RelationshipType; readonly reverse: boolean }
  | {
      readonly kind: 'element';
      readonly relationshipType: RelationshipType;
      readonly elementType: ElementType;
    };

/** The labels of the menus: Archi's phrases of the relationship types and its layer titles. */
export interface MagicLabels {
  /** "Composed of", or "Composed in" in reverse (ArchiLabelProvider.getRelationshipPhrase). */
  readonly phrase: (type: RelationshipType, reverse: boolean) => string;
  readonly layer: (layer: MagicConnectorLayer) => string;
}

const isRelationshipType = (value: string): value is RelationshipType =>
  (RELATIONSHIP_TYPES as readonly string[]).includes(value);

/** The menu on an existing target: forward, a separator when both are there, in reverse. */
export function targetMenuEntries(
  menu: {
    readonly forward: readonly RelationshipType[];
    readonly reverse: readonly RelationshipType[];
  },
  labels: MagicLabels,
): MenuEntry[] {
  const item = (type: RelationshipType, reverse: boolean): MenuEntry => ({
    kind: 'action',
    id: `${reverse ? 'reverse' : 'forward'}:${type}`,
    label: labels.phrase(type, reverse),
    icon: type,
  });
  return [
    ...menu.forward.map((type) => item(type, false)),
    ...(menu.forward.length > 0 && menu.reverse.length > 0 ? [{ kind: 'separator' } as const] : []),
    ...menu.reverse.map((type) => item(type, true)),
  ];
}

const elementId = (relationshipType: RelationshipType, elementType: ElementType) =>
  `element:${relationshipType}:${elementType}`;

/** The menu on empty space with the relationships first (Archi's default). */
export function relationshipsFirstEntries(
  menu: readonly {
    readonly relationshipType: RelationshipType;
    readonly layers: readonly {
      readonly layer: MagicConnectorLayer;
      readonly elementTypes: readonly ElementType[];
    }[];
  }[],
  labels: MagicLabels,
): MenuEntry[] {
  return menu.map(({ relationshipType, layers }) => ({
    kind: 'submenu',
    id: `relationship:${relationshipType}`,
    label: labels.phrase(relationshipType, false),
    icon: relationshipType,
    entries: layers.map(({ layer, elementTypes }) => ({
      kind: 'submenu',
      id: `layer:${relationshipType}:${layer}`,
      label: labels.layer(layer),
      entries: elementTypes.map((elementType) => ({
        kind: 'action',
        id: elementId(relationshipType, elementType),
        label: defaultName(elementType),
        icon: elementType,
      })),
    })),
  }));
}

/** The menu on empty space with the elements first (with Ctrl). */
export function elementsFirstEntries(
  menu: readonly {
    readonly layer: MagicConnectorLayer;
    readonly elements: readonly {
      readonly elementType: ElementType;
      readonly relationshipTypes: readonly RelationshipType[];
    }[];
  }[],
  labels: MagicLabels,
): MenuEntry[] {
  return menu.map(({ layer, elements }) => ({
    kind: 'submenu',
    id: `layer:${layer}`,
    label: labels.layer(layer),
    entries: elements.map(({ elementType, relationshipTypes }) => ({
      kind: 'submenu',
      id: `type:${elementType}`,
      label: defaultName(elementType),
      icon: elementType,
      entries: relationshipTypes.map((relationshipType) => ({
        kind: 'action',
        id: elementId(relationshipType, elementType),
        label: labels.phrase(relationshipType, false),
        icon: relationshipType,
      })),
    })),
  }));
}

/** The choice that a menu item names. */
export function magicChoiceOf(id: string): MagicChoice | undefined {
  const [kind, first, second] = id.split(':');
  if (
    (kind === 'forward' || kind === 'reverse') &&
    first !== undefined &&
    isRelationshipType(first)
  ) {
    return { kind: 'relationship', type: first, reverse: kind === 'reverse' };
  }
  if (
    kind === 'element' &&
    first !== undefined &&
    isRelationshipType(first) &&
    second !== undefined
  ) {
    return { kind: 'element', relationshipType: first, elementType: second as ElementType };
  }
  return undefined;
}

/**
 * The container of a new element of the Magic Connector at a point (MagicConnectionCreationTool
 * `getTargetEditPart` of the click): a group itself, the container of another object, and the
 * view on the background or a connection.
 */
export function magicContainerAt(scene: Scene, at: Point): string | undefined {
  if (connectionAt(scene, at) !== undefined) {
    return undefined;
  }
  const object = objectAt(scene, at);
  if (object === undefined) {
    return undefined;
  }
  return object.eClass === 'DiagramModelGroup' ? object.id : object.parentId;
}
