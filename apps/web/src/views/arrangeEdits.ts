// The arrangement of a view's objects as both shells make it, rebuilt after Archi's diagram editor
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/actions/) as the
// classic shell's view editor made it, and moved out of it without a change of behaviour
// (touch-shell-plan §2.8):
// - Order ▸ (ObjectPositionAction): Bring to Front, Bring Forward, Send to Back, Send Backward;
// - Align and Match Width, Height, and Size of two or more objects to the primary selection
//   (GEF's AlignmentAction and MatchSizeAction);
// - Default Size (DefaultEditPartSizeAction) and Reset Image Aspect Ratio (ResetAspectRatioAction);
// - the view's Connection Router (ConnectionRouterAction).
// Each acts on the engine's selection and runs in turn with the view's other edits
// (`viewEdits.ts`), as one command under the label of its menu entry.

import { aspectRatioSize } from '@webarchi/core';
import type { Diagram } from '@webarchi/diagram';
import {
  alignedBounds,
  componentIn,
  matchedBounds,
  reordered,
  type Alignment,
  type Match,
} from '@webarchi/editing';
import { objectDefaultSize, type Bounds, type SceneObject } from '@webarchi/notation';
import type { TFunction } from 'i18next';
import type { RefObject } from 'react';

import type { ViewEdits } from './viewEdits.ts';

type Fields = Readonly<Record<string, unknown>>;

/** What Order ▸ does with the selected objects. */
export type OrderKind = 'bringToFront' | 'bringForward' | 'sendToBack' | 'sendBackward';

/** A new place and size of an object, absolute. */
export interface BoundsChange {
  readonly object: SceneObject;
  readonly bounds: Bounds;
}

export interface ArrangeInput {
  readonly viewId: string;
  readonly edits: Pick<ViewEdits, 'runEdit' | 'versionOf'>;
  /** The engine that shows the view, with its scene and selection. */
  readonly diagram: RefObject<Diagram | undefined>;
  /** The view as read, for the stored bounds of its objects and its router. */
  readonly view: () => Fields | undefined;
  readonly t: TFunction;
}

export interface ArrangeEdits {
  /** Order ▸ of the selected objects. */
  readonly reorder: (kind: OrderKind) => void;
  /** Aligns the selected objects with the primary selection. */
  readonly align: (alignment: Alignment) => void;
  /** Matches the size of the selected objects to the primary selection. */
  readonly match: (what: Match) => void;
  /** Gives the selected objects the default size of their figures. */
  readonly defaultSize: () => void;
  /** The sizes that Reset Image Aspect Ratio gives the selected objects; none when nothing changes. */
  readonly aspectRatioChanges: () => BoundsChange[];
  /** Resets the selected objects to the aspect ratio of their images. */
  readonly resetAspectRatio: () => void;
  /** Sets the router of the view's connections: Manual (0) or Manhattan (2). */
  readonly setConnectionRouter: (connectionRouterType: 0 | 2) => void;
}

/** The stored bounds of a component, to keep a default size (-1) when only its place changes. */
export function storedBoundsOf(
  view: Fields | undefined,
  id: string,
): { width?: unknown; height?: unknown } {
  const found = componentIn(view ?? {}, id);
  const bounds = found?.bounds;
  return typeof bounds === 'object' && bounds !== null ? bounds : {};
}

/** The arrangement of the view's selected objects, as one edit each (see the header). */
export function arrangeEdits(input: ArrangeInput): ArrangeEdits {
  const { viewId, edits, diagram, view, t } = input;
  const { runEdit, versionOf } = edits;

  /**
   * New bounds of objects, as one setBounds with the versions of the view as read, relative to
   * their containers; a default size (-1) stays one while the size does not change.
   */
  const setBoundsOf = (label: string, changes: readonly BoundsChange[]) => {
    const current = diagram.current;
    if (current === undefined || changes.length === 0) {
      return;
    }
    const figure = current.scene();
    void runEdit(label, {
      type: 'setBounds',
      changes: changes.map(({ object, bounds }) => {
        const parent = figure.objects.find((each) => each.id === object.parentId);
        const stored = storedBoundsOf(view(), object.id);
        const sameSize =
          bounds.width === object.bounds.width && bounds.height === object.bounds.height;
        return {
          target: { kind: 'component' as const, id: object.id },
          expected: versionOf(object.id),
          bounds: {
            x: bounds.x - (parent?.bounds.x ?? 0),
            y: bounds.y - (parent?.bounds.y ?? 0),
            width: sameSize && stored.width === -1 ? -1 : bounds.width,
            height: sameSize && stored.height === -1 ? -1 : bounds.height,
          },
        };
      }),
    });
  };

  /** The selected objects, in the order of the selection, and the primary one. */
  const selectedObjects = () => {
    const current = diagram.current;
    if (current === undefined) {
      return { objects: [], primary: undefined };
    }
    const figure = current.scene();
    const chosen = current.selection();
    const objects = chosen.ids.flatMap((id) => {
      const object = figure.objects.find((each) => each.id === id);
      return object === undefined ? [] : [object];
    });
    return { objects, primary: objects.find((object) => object.id === chosen.primary) };
  };

  /**
   * The sizes that Reset Image Aspect Ratio gives the selected objects (ResetAspectRatioAction):
   * an image object, or an object that its image fills, keeps its larger side and takes the
   * image's ratio for the other, when they differ by more than 0.01.
   */
  const aspectRatioChanges = () =>
    selectedObjects().objects.flatMap((object) => {
      const image = object.drawing.image;
      if (image === undefined || (object.eClass !== 'DiagramModelImage' && image.position !== 9)) {
        return [];
      }
      const size = aspectRatioSize(object.bounds, image);
      return size === undefined ? [] : [{ object, bounds: { ...object.bounds, ...size } }];
    });

  return {
    /**
     * Order ▸ (Archi: ObjectPositionAction): the selected objects move among the children of their
     * containers as Archi's list moves them, one after the other; every child of a changed
     * container gets its new place, as one reorderComponents.
     */
    reorder: (kind) => {
      const current = diagram.current;
      if (current === undefined) {
        return;
      }
      const changed = reordered(current.scene(), current.selection().ids, kind);
      if (changed.length === 0) {
        return;
      }
      void runEdit(t(`views.menu.${kind}`), {
        type: 'reorderComponents',
        changes: changed.map(({ id, position }) => ({
          target: { kind: 'component' as const, id },
          expected: versionOf(id),
          position,
        })),
      });
    },
    /** Position ▸ Align (GEF's AlignmentAction): the others line up with the primary selection. */
    align: (alignment) => {
      const { objects, primary } = selectedObjects();
      if (primary === undefined || objects.length < 2) {
        return;
      }
      setBoundsOf(t(`views.menu.${alignment}`), alignedBounds(objects, primary, alignment));
    },
    /** Position ▸ Match (GEF's MatchWidthAction, MatchHeightAction, MatchSizeAction). */
    match: (what) => {
      const { objects, primary } = selectedObjects();
      if (primary === undefined || objects.length < 2) {
        return;
      }
      setBoundsOf(t(`views.menu.${what}`), matchedBounds(objects, primary, what));
    },
    /**
     * Default Size (Archi: DefaultEditPartSizeAction): the default size of each object's figure
     * (`getDefaultSize`): a legend's fits its entries, an image's is the image's.
     */
    defaultSize: () => {
      const current = diagram.current;
      if (current === undefined) {
        return;
      }
      const scene = current.scene();
      const { objects } = selectedObjects();
      const changes = objects.flatMap((object) => {
        const size = objectDefaultSize(scene, object);
        return size.width === object.bounds.width && size.height === object.bounds.height
          ? []
          : [{ object, bounds: { ...object.bounds, ...size } }];
      });
      setBoundsOf(t('views.menu.defaultSize'), changes);
    },
    aspectRatioChanges,
    resetAspectRatio: () => {
      setBoundsOf(t('views.menu.resetAspectRatio'), aspectRatioChanges());
    },
    /**
     * Connection Router ▸ Manual or Manhattan (ConnectionRouterAction, ConnectionRouterTypeCommand,
     * "Connection Router"): the router of the view, expecting its version as read. Nothing happens
     * for the router it has; the shortest path router that Archi no longer offers counts as Manual
     * in the menu, and Manual replaces it.
     */
    setConnectionRouter: (connectionRouterType) => {
      const stored = view()?.connectionRouterType;
      if ((typeof stored === 'number' ? stored : 0) === connectionRouterType) {
        return;
      }
      void runEdit(t('editing.labels.setConnectionRouter'), {
        type: 'setConnectionRouter',
        target: { kind: 'view', id: viewId },
        connectionRouterType,
        expected: versionOf(viewId),
      });
    },
  };
}
