// The arrangement of a view's objects as both shells make it, rebuilt after Archi's diagram editor
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/actions/) as the
// classic shell's view editor made it, and moved out of it without a change of behaviour
// (touch-shell-plan §2.8):
// - Order ▸ (ObjectPositionAction): Bring to Front, Bring Forward, Send to Back, Send Backward;
// - Align and Match Width, Height, and Size of two or more objects to the primary selection
//   (GEF's AlignmentAction and MatchSizeAction);
// - Default Size (DefaultEditPartSizeAction) and Reset Image Aspect Ratio (ResetAspectRatioAction);
// - the view's Connection Router (ConnectionRouterAction);
// - Delete from View (keep children) (DeleteContainerAction), whose children stay where they are on
//   the canvas.
// Each acts on the engine's selection and runs in turn with the view's other edits
// (`viewEdits.ts`), as one command under the label of its menu entry. The engine shows what each
// leaves at once, as it shows its own drags (`ownScene.ts`, ADR-0014, #448), so that a gesture
// right after it is built on it. Order ▸ and Delete from View (keep children) depend on every child
// of a container, so right after an own edit that added objects, which the view shows only after
// its read, they wait for that read and then count the new objects among the children, as Archi
// does (`whenNewShown`, ADR-0014, #476).

import { aspectRatioSize } from '@webarchi/core';
import type { Diagram } from '@webarchi/diagram';
import {
  alignedBounds,
  matchedBounds,
  reordered,
  type Alignment,
  type Match,
} from '@webarchi/editing';
import { objectDefaultSize, type Bounds, type Scene, type SceneObject } from '@webarchi/notation';
import type { TFunction } from 'i18next';
import type { RefObject } from 'react';

import { boundsScene, keptChildrenScene, reorderedScene, routerScene } from './ownScene.ts';
import type { ViewEdits } from './viewEdits.ts';

/** What Order ▸ does with the selected objects. */
export type OrderKind = 'bringToFront' | 'bringForward' | 'sendToBack' | 'sendBackward';

/**
 * The new places of Order ▸ (`reordered`) on a scene that may hold objects that own edits asked for
 * after it added (`later`, #476). Archi adds those after it, so they come at the end of their
 * lists, in front of what it moves, in the order in which they are stored. They are not always
 * stored after the objects that edits asked for before it added: a paste that waits for its copy,
 * or a drop of the model tree that reads relations, is stored after a new object asked for later.
 * So every changed list gets them at its end with their new places, and no place that another
 * child keeps is claimed.
 */
function reorderedBefore(
  scene: Scene,
  selected: readonly string[],
  kind: OrderKind,
  later: ReadonlySet<string>,
): { readonly id: string; readonly position: number }[] {
  const changed = reordered(
    { ...scene, objects: scene.objects.filter((object) => !later.has(object.id)) },
    selected,
    kind,
  );
  if (later.size === 0 || changed.length === 0) {
    return changed;
  }
  const parentOf = new Map(scene.objects.map((object) => [object.id, object.parentId]));
  const counts = new Map<string | undefined, number>();
  for (const { id } of changed) {
    const parentId = parentOf.get(id);
    counts.set(parentId, (counts.get(parentId) ?? 0) + 1);
  }
  const atEnd = scene.objects.flatMap((object) => {
    const count = counts.get(object.parentId);
    if (!later.has(object.id) || count === undefined) {
      return [];
    }
    counts.set(object.parentId, count + 1);
    return [{ id: object.id, position: count }];
  });
  return [...changed, ...atEnd];
}

/** A new place and size of an object, absolute. */
export interface BoundsChange {
  readonly object: SceneObject;
  readonly bounds: Bounds;
}

export interface ArrangeInput {
  readonly viewId: string;
  /**
   * The view's edits, with the sizes and the router that it stores after the own edits that its
   * scene shows (#448).
   */
  readonly edits: Pick<
    ViewEdits,
    'runShown' | 'versionOf' | 'storedSizeOf' | 'storedRouter' | 'whenNewShown'
  >;
  /** The engine that shows the view, with its scene and selection. */
  readonly diagram: RefObject<Diagram | undefined>;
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
  /** Deletes the selected containers from the view, keeping their children in the view. */
  readonly deleteKeepChildren: () => void;
}

/** The arrangement of the view's selected objects, as one edit each (see the header). */
export function arrangeEdits(input: ArrangeInput): ArrangeEdits {
  const { viewId, edits, diagram, t } = input;
  const { runShown, versionOf, storedSizeOf, storedRouter, whenNewShown } = edits;

  /**
   * New bounds of objects, as one setBounds with the versions of the view as read, relative to
   * their containers; a default size (-1) stays one while the size does not change, as stored
   * after the own edits that the scene shows.
   */
  const setBoundsOf = (label: string, changes: readonly BoundsChange[]) => {
    const current = diagram.current;
    if (current === undefined || changes.length === 0) {
      return;
    }
    const figure = current.scene();
    const after = boundsScene(
      figure,
      changes.map(({ object, bounds }) => ({ id: object.id, bounds })),
    );
    void runShown(
      label,
      {
        type: 'setBounds',
        changes: changes.map(({ object, bounds }) => {
          const parent = figure.objects.find((each) => each.id === object.parentId);
          const stored = storedSizeOf(object.id);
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
      },
      { scene: after },
    );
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

  /** Delete from View (keep children) of the selected containers (see `deleteKeepChildren`). */
  const deleteKeeping = (selected: readonly string[]) => {
    const current = diagram.current;
    if (current === undefined) {
      return;
    }
    const figure = current.scene();
    const chosen = new Set(selected);
    const containers = figure.objects.filter(
      (object) =>
        chosen.has(object.id) && figure.objects.some((each) => each.parentId === object.id),
    );
    if (containers.length === 0) {
      return;
    }
    // The nearest container above that the delete does not take: Archi's action handles the
    // containers one after the other, so the children of a container in a deleted container end
    // up where that container's children go.
    const deleted = new Set(containers.map((container) => container.id));
    const keptAbove = (container: SceneObject): SceneObject | undefined => {
      let parent = figure.objects.find((each) => each.id === container.parentId);
      while (parent !== undefined && deleted.has(parent.id)) {
        const above = parent.parentId;
        parent = figure.objects.find((each) => each.id === above);
      }
      return parent;
    };
    const moves = containers.flatMap((container) => {
      const parent = keptAbove(container);
      const origin = { x: parent?.bounds.x ?? 0, y: parent?.bounds.y ?? 0 };
      return (
        figure.objects
          // A child that is a deleted container itself stays where it is: its own children
          // move, and a move would change the version that its delete expects.
          .filter((child) => child.parentId === container.id && !deleted.has(child.id))
          .map((child) => {
            const stored = storedSizeOf(child.id);
            return {
              target: { kind: 'component' as const, id: child.id },
              expected: versionOf(child.id),
              container:
                parent === undefined
                  ? { kind: 'view' as const, id: viewId }
                  : { kind: 'component' as const, id: parent.id },
              bounds: {
                x: child.bounds.x - origin.x,
                y: child.bounds.y - origin.y,
                width: stored.width === -1 ? -1 : child.bounds.width,
                height: stored.height === -1 ? -1 : child.bounds.height,
              },
            };
          })
      );
    });
    const after = keptChildrenScene(
      figure,
      moves.map((move) => ({
        id: move.target.id,
        containerId: move.container.kind === 'view' ? undefined : move.container.id,
      })),
      containers.map((container) => container.id),
    );
    void runShown(
      t('editing.labels.deleteKeepChildren'),
      {
        type: 'compound',
        operations: [
          { type: 'reparentComponents', moves },
          {
            type: 'delete',
            targets: containers.map((container) => ({
              target: { kind: 'component' as const, id: container.id },
              expected: versionOf(container.id),
            })),
          },
        ],
      },
      { scene: after },
    );
  };

  return {
    /**
     * Order ▸ (Archi: ObjectPositionAction): the selected objects move among the children of their
     * containers as Archi's list moves them, one after the other; every child of a changed
     * container gets its new place, as one reorderComponents. The selection is the one asked for;
     * the children are counted once the view shows the objects that its own edits added (#476).
     */
    reorder: (kind) => {
      const selected = diagram.current?.selection().ids;
      if (selected === undefined) {
        return;
      }
      const label = t(`views.menu.${kind}`);
      whenNewShown(label, (later) => {
        const current = diagram.current;
        if (current === undefined) {
          return;
        }
        const scene = current.scene();
        const changed = reorderedBefore(scene, selected, kind, later);
        if (changed.length === 0) {
          return;
        }
        void runShown(
          label,
          {
            type: 'reorderComponents',
            changes: changed.map(({ id, position }) => ({
              target: { kind: 'component' as const, id },
              expected: versionOf(id),
              position,
            })),
          },
          { scene: reorderedScene(scene, changed) },
        );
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
     * Delete from View (keep children) (Archi: DeleteContainerAction): the children of every
     * selected container move to its container, at the same place on the canvas, and then the
     * container leaves the view; as one compound of reparentComponents and delete. The selection is
     * the one asked for; the children are counted once the view shows the objects that its own
     * edits added (#476).
     */
    deleteKeepChildren: () => {
      const selected = diagram.current?.selection().ids;
      if (selected !== undefined) {
        // A child that an own edit asked for after it added moves out too: the container was still
        // shown when it was asked for, and its delete would otherwise take that child along.
        whenNewShown(t('editing.labels.deleteKeepChildren'), () => {
          deleteKeeping(selected);
        });
      }
    },
    /**
     * Connection Router ▸ Manual or Manhattan (ConnectionRouterAction, ConnectionRouterTypeCommand,
     * "Connection Router"): the router of the view, expecting its version as read. Nothing happens
     * for the router it has, as stored after the own edits that the scene shows; the shortest path router that Archi no longer offers counts as Manual
     * in the menu, and Manual replaces it.
     */
    setConnectionRouter: (connectionRouterType) => {
      const current = diagram.current;
      const stored = storedRouter();
      if (
        current === undefined ||
        (typeof stored === 'number' ? stored : 0) === connectionRouterType
      ) {
        return;
      }
      void runShown(
        t('editing.labels.setConnectionRouter'),
        {
          type: 'setConnectionRouter',
          target: { kind: 'view', id: viewId },
          connectionRouterType,
          expected: versionOf(viewId),
        },
        {
          scene: routerScene(
            current.scene(),
            connectionRouterType === 2 ? 'manhattan' : 'bendpoint',
          ),
        },
      );
    },
  };
}
