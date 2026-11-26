// The scene of a view after a read, with what did not change kept as it was (performance plan,
// phase D1, #210). The engine draws a scene's objects and connections by their identity: an
// object that is the same object as before keeps its node untouched, and an object whose figure
// and label are the same objects as before is only moved (`keyedLayer` and `updateObjects` in
// `packages/diagram/src/dom.ts`). Every read builds a new scene, so without this every node of
// the view is drawn again after every edit.
//
// An object or a connection of the new scene takes the place of its counterpart of the scene
// before, by its ID, where the two are equal as a whole: what is drawn of it, the line jumps
// included, and what the engine works with, such as its container, its bounds, and the element or
// the ends it refers to. Where they differ, the parts that are equal are kept, with the same
// structural sharing that the reads have (TanStack Query's `replaceEqualDeep`): a moved object keeps
// its figure and its label, so that the engine only moves its node. An object moved into another
// container is a new object, as its container differs. An image is drawn by the address of the
// bytes that were loaded (`loadImage`), so other bytes under the same path are not equal.

import { replaceEqualDeep } from '@tanstack/react-query';
import type { Scene } from '@webarchi/notation';

/** The items of `next`, each the item of `before` with its ID where they are equal, in parts. */
function keep<T extends { readonly id: string }>(
  before: readonly T[],
  next: readonly T[],
): readonly T[] {
  const byId = new Map(before.map((item) => [item.id, item]));
  let same = before.length === next.length;
  const kept = next.map((item, index) => {
    const earlier = byId.get(item.id);
    const result = earlier === undefined ? item : replaceEqualDeep(earlier, item);
    same &&= result === before[index];
    return result;
  });
  return same ? before : kept;
}

/**
 * The scene `next` of a view with the objects and connections of `before` kept where they did
 * not change, or `next` itself for another view or without a scene before.
 */
export function keepUnchanged(before: Scene | undefined, next: Scene): Scene {
  if (before?.viewId !== next.viewId) {
    return next;
  }
  return {
    ...next,
    objects: keep(before.objects, next.objects),
    connections: keep(before.connections, next.connections),
  };
}

/**
 * What keeps a view's scenes: each scene it is given comes back with what did not change of the
 * scene it gave last.
 */
export function sceneKeeper(): (next: Scene) => Scene {
  let last: Scene | undefined;
  return (next) => {
    last = keepUnchanged(last, next);
    return last;
  };
}
