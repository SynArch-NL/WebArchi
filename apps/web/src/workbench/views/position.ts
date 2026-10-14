// Order and position in a view, as pure geometry on the scene:
// - Order ▸ as Archi's ObjectPositionAction moves an object among the children of its container
//   (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/actions/
//   ObjectPositionAction.java): to the end, one up, to the start, or one down; several selected
//   objects one after the other, as Archi's compound of PositionCommands does;
// - Align and Match as GEF's AlignmentAction and MatchSizeAction (EPL, described only): the
//   selected objects take the left, centre, right, top, middle, or bottom of the primary selection,
//   or its width, height, or both; the primary selection itself stays.

import type { Bounds, Scene, SceneObject } from '@webarchi/notation';

export type Order = 'bringToFront' | 'bringForward' | 'sendToBack' | 'sendBackward';
export type Alignment =
  'alignLeft' | 'alignCenter' | 'alignRight' | 'alignTop' | 'alignMiddle' | 'alignBottom';
export type Match = 'matchWidth' | 'matchHeight' | 'matchSize';

/**
 * The new places of the children of every container that an order action changes: each child
 * with its index in the new order, so that no two share a place whatever places the model stored
 * (the app-api refuses a place that another child keeps). Nothing when nothing moves.
 */
export function reordered(
  scene: Scene,
  selectedIds: readonly string[],
  order: Order,
): { readonly id: string; readonly position: number }[] {
  const children = new Map<string | undefined, string[]>();
  for (const object of scene.objects) {
    children.set(object.parentId, [...(children.get(object.parentId) ?? []), object.id]);
  }
  const changed = new Set<string | undefined>();
  for (const id of selectedIds) {
    const object = scene.objects.find((each) => each.id === id);
    const siblings = object === undefined ? undefined : children.get(object.parentId);
    if (object === undefined || siblings === undefined) {
      continue;
    }
    const oldPosition = siblings.indexOf(id);
    const newPosition =
      order === 'bringToFront'
        ? siblings.length - 1
        : order === 'bringForward'
          ? oldPosition + 1
          : order === 'sendToBack'
            ? 0
            : oldPosition - 1;
    if (newPosition === oldPosition || newPosition < 0 || newPosition >= siblings.length) {
      continue;
    }
    siblings.splice(oldPosition, 1);
    siblings.splice(newPosition, 0, id);
    changed.add(object.parentId);
  }
  return [...changed].flatMap((parentId) =>
    (children.get(parentId) ?? []).map((id, position) => ({ id, position })),
  );
}

/** The objects other than the primary selection, each lined up with it (absolute bounds). */
export function alignedBounds(
  objects: readonly SceneObject[],
  primary: SceneObject,
  alignment: Alignment,
): { readonly object: SceneObject; readonly bounds: Bounds }[] {
  const to = primary.bounds;
  return objects
    .filter((object) => object.id !== primary.id)
    .map((object) => {
      const { bounds } = object;
      switch (alignment) {
        case 'alignLeft':
          return { object, bounds: { ...bounds, x: to.x } };
        case 'alignCenter':
          return { object, bounds: { ...bounds, x: to.x + (to.width - bounds.width) / 2 } };
        case 'alignRight':
          return { object, bounds: { ...bounds, x: to.x + to.width - bounds.width } };
        case 'alignTop':
          return { object, bounds: { ...bounds, y: to.y } };
        case 'alignMiddle':
          return { object, bounds: { ...bounds, y: to.y + (to.height - bounds.height) / 2 } };
        case 'alignBottom':
          return { object, bounds: { ...bounds, y: to.y + to.height - bounds.height } };
      }
    })
    .map(({ object, bounds }) => ({
      object,
      // Whole model units, as GEF's precise rectangles round at the end.
      bounds: { ...bounds, x: Math.round(bounds.x), y: Math.round(bounds.y) },
    }))
    .filter(({ object, bounds }) => bounds.x !== object.bounds.x || bounds.y !== object.bounds.y);
}

/** The objects other than the primary selection, each with its width, height, or both. */
export function matchedBounds(
  objects: readonly SceneObject[],
  primary: SceneObject,
  match: Match,
): { readonly object: SceneObject; readonly bounds: Bounds }[] {
  const to = primary.bounds;
  return objects
    .filter((object) => object.id !== primary.id)
    .map((object) => ({
      object,
      bounds: {
        ...object.bounds,
        ...(match === 'matchHeight' ? {} : { width: to.width }),
        ...(match === 'matchWidth' ? {} : { height: to.height }),
      },
    }))
    .filter(
      ({ object, bounds }) =>
        bounds.width !== object.bounds.width || bounds.height !== object.bounds.height,
    );
}
