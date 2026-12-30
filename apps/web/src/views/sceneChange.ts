// What an own edit of a view changed on the scene that shows it at once, so that an Undo or a Redo of
// the edit is shown at once too (ADR-0014, issue #566): the view has the scene before the edit and the
// one after it (`ownScene.ts`, or the engine's own drags), and keeps what differs between them, both
// ways. An Undo puts what was before on the scene as it is then, and a Redo what was after; what the
// edit did not change stays as the scene has it, such as what was read since.
//
// What differs is told as the app-api stores it: the container of an object and its bounds in it, the
// order of the children of a container, the ends and the bendpoints of a connection, and the view's
// router. So what is nested in an object that goes back moves along, and an object or a connection that
// comes back is drawn as it was before it left. The app-api takes an Undo or a Redo only when what the
// edit changed is as the edit left it (its versions), so what this gives is what it stores then. The
// order is the exception, as no version tells of it. Of the children of a container this puts back the
// order from the time of the edit: what someone else ordered since is lost here, and a sibling that the
// edit did not know comes after the others. A connection that comes back lies above the others. The
// gestures that depend on the order of the children read the view themselves then (#585), and the next
// read of the view replaces what this shows.

import {
  resizedObject,
  type Bounds,
  type Router,
  type Scene,
  type SceneConnection,
  type SceneObject,
} from '@webarchi/notation';

import { routed, type OwnStored } from './ownScene.ts';

/** A container of the view's objects: an object by its ID, or the view itself. */
type Container = string | undefined;

/** An object with its bounds in its container, as the app-api stores them. */
interface Placed {
  readonly object: SceneObject;
  readonly place: Bounds;
}

/** What a scene has of what differs from the other one; what it lacks is not there. */
interface Side {
  readonly objects: ReadonlyMap<string, Placed>;
  /** The children of each container whose children differ, in their order. */
  readonly children: ReadonlyMap<Container, readonly string[]>;
  readonly connections: ReadonlyMap<string, SceneConnection>;
  /** The router, when it differs. */
  readonly router?: Router;
}

/** What differs between the scenes of a view before and after an edit. */
export interface SceneChange {
  readonly viewId: string;
  /** The objects and connections that differ, or that only one of the two has. */
  readonly ids: readonly string[];
  readonly before: Side;
  readonly after: Side;
}

/** A change of the scene with what the view has beside its scene of what changed. */
export interface ShownChange {
  readonly scene: SceneChange;
  /** The sizes, -1 for a default, and the router that the view stored before and after it. */
  readonly stored: { readonly before: OwnStored; readonly after: OwnStored };
  /**
   * The versions that the edit found the objects and connections at, for one that a step of it shows
   * and that the read on the screen lacks.
   */
  readonly versions: ReadonlyMap<string, string>;
}

const sameBounds = (one: Bounds, other: Bounds) =>
  one.x === other.x &&
  one.y === other.y &&
  one.width === other.width &&
  one.height === other.height;

/** The objects of a scene by ID, in its paint order, each with its bounds in its container. */
function placedIn(scene: Scene): Map<string, Placed> {
  const boundsOf = new Map(scene.objects.map((object) => [object.id, object.bounds]));
  return new Map(
    scene.objects.map((object) => {
      const origin = object.parentId === undefined ? undefined : boundsOf.get(object.parentId);
      const { x, y, width, height } = object.bounds;
      return [
        object.id,
        { object, place: { x: x - (origin?.x ?? 0), y: y - (origin?.y ?? 0), width, height } },
      ];
    }),
  );
}

/** The children of each container, in the order of the objects given. */
function childrenOf(objects: Iterable<SceneObject>): Map<Container, string[]> {
  const children = new Map<Container, string[]>();
  for (const { id, parentId } of objects) {
    const siblings = children.get(parentId);
    if (siblings === undefined) {
      children.set(parentId, [id]);
    } else {
      siblings.push(id);
    }
  }
  return children;
}

const samePlace = (one: Placed, other: Placed) =>
  one.object.parentId === other.object.parentId && sameBounds(one.place, other.place);

/** Whether two connections have the same ends and bendpoints: the rest of a connection follows them. */
const sameCourse = (one: SceneConnection, other: SceneConnection) =>
  one.sourceId === other.sourceId &&
  one.targetId === other.targetId &&
  one.bendpoints.length === other.bendpoints.length &&
  one.bendpoints.every((bendpoint, index) => {
    const also = other.bendpoints[index];
    return (
      bendpoint.startX === also?.startX &&
      bendpoint.startY === also.startY &&
      bendpoint.endX === also.endX &&
      bendpoint.endY === also.endY
    );
  });

const sameList = (one: readonly string[] = [], other: readonly string[] = []) =>
  one.length === other.length && one.every((id, index) => id === other[index]);

/** The keys whose values differ, or that only one of the two has. */
const differing = <K, V>(
  one: ReadonlyMap<K, V>,
  other: ReadonlyMap<K, V>,
  same: (a: V, b: V) => boolean,
): K[] =>
  [...new Set([...one.keys(), ...other.keys()])].filter((key) => {
    const a = one.get(key);
    const b = other.get(key);
    return a === undefined || b === undefined || !same(a, b);
  });

/** The entries of a map under these keys, as far as it has them. */
const entriesOf = <K, V>(map: ReadonlyMap<K, V>, keys: readonly K[]): ReadonlyMap<K, V> =>
  new Map(
    keys.flatMap((key) => {
      const value = map.get(key);
      return value === undefined ? [] : [[key, value] as const];
    }),
  );

/** A whole scene, as one side of a change has its parts. */
const wholeSide = (scene: Scene): Required<Side> => ({
  objects: placedIn(scene),
  children: childrenOf(scene.objects),
  connections: new Map(scene.connections.map((connection) => [connection.id, connection])),
  router: scene.router,
});

/** What differs between two scenes of a view; nothing when nothing does. */
export function sceneChange(before: Scene, after: Scene): SceneChange | undefined {
  const was = wholeSide(before);
  const is = wholeSide(after);
  const objects = differing(was.objects, is.objects, samePlace);
  const connections = differing(was.connections, is.connections, sameCourse);
  const containers = differing(was.children, is.children, sameList);
  const routers = was.router !== is.router;
  if (objects.length + connections.length + containers.length === 0 && !routers) {
    return undefined;
  }
  const sideOf = (side: Required<Side>): Side => ({
    objects: entriesOf(side.objects, objects),
    children: entriesOf(side.children, containers),
    connections: entriesOf(side.connections, connections),
    ...(routers ? { router: side.router } : {}),
  });
  return {
    viewId: before.viewId,
    ids: [...objects, ...connections],
    before: sideOf(was),
    after: sideOf(is),
  };
}

const SIDES = ['before', 'after'] as const;

/** The components that those of a change stand in or end at, before it or after it. */
const groundOf = (change: SceneChange): ReadonlySet<string | undefined> =>
  new Set(
    SIDES.flatMap((side) => [
      ...[...change[side].objects.values()].map(({ object }) => object.parentId),
      ...[...change[side].connections.values()].flatMap((each) => [each.sourceId, each.targetId]),
    ]),
  );

/**
 * Whether two changes have to do with each other (#567): one of them changes a component that the other
 * changes too, or that a component of the other stands in or ends at, or both change the router. Otherwise
 * each leaves the same whichever is made first, but for the order of children, which no version tells of.
 */
export const changesMeet = (one: SceneChange, other: SceneChange): boolean =>
  (one.after.router !== undefined && other.after.router !== undefined) ||
  one.ids.some((id) => other.ids.includes(id) || groundOf(other).has(id)) ||
  other.ids.some((id) => groundOf(one).has(id));

/**
 * Whether a change knows all that another one of the same edit does: the same components on each of its
 * sides, and each of the children of a container. What a step of the edit changed on the screen may
 * know less than the edit as it was sent, which may be made on objects that the screen did not have yet.
 */
export const knowsAllOf = (one: SceneChange, other: SceneChange): boolean =>
  SIDES.every(
    (side) =>
      other.ids.every(
        (id) =>
          one[side].objects.has(id) === other[side].objects.has(id) &&
          one[side].connections.has(id) === other[side].connections.has(id),
      ) &&
      [...other[side].children].every(([container, ids]) => {
        const known = new Set(one[side].children.get(container));
        return ids.every((id) => known.has(id));
      }),
  );

/** The scene's objects with those of a side in it, where that side has them. */
function objectsWith(scene: Scene, change: SceneChange, side: Side): readonly SceneObject[] {
  const placed = placedIn(scene);
  for (const id of change.ids) {
    const wanted = side.objects.get(id);
    const now = placed.get(id);
    if (wanted === undefined) {
      placed.delete(id);
    } else if (now === undefined) {
      placed.set(id, wanted);
    } else if (!samePlace(now, wanted)) {
      const object = { ...now.object, parentId: wanted.object.parentId };
      placed.set(id, { object, place: wanted.place });
    }
  }
  const children = childrenOf([...placed.values()].map(({ object }) => object));
  for (const [container, order] of side.children) {
    const siblings = new Set(children.get(container));
    const ordered = new Set(order);
    children.set(container, [
      ...order.filter((id) => siblings.has(id)),
      ...[...siblings].filter((id) => !ordered.has(id)),
    ]);
  }
  // In paint order, each container before what is nested in it: an object whose container is not
  // there is not reached, and is not there either.
  const objects: SceneObject[] = [];
  const visit = (container: Container, origin: { readonly x: number; readonly y: number }) => {
    for (const id of children.get(container) ?? []) {
      const at = placed.get(id);
      if (at === undefined) {
        continue;
      }
      const { object, place } = at;
      const bounds = { ...place, x: origin.x + place.x, y: origin.y + place.y };
      objects.push(sameBounds(object.bounds, bounds) ? object : { ...object, bounds });
      visit(id, bounds);
    }
  };
  visit(undefined, { x: 0, y: 0 });
  // The figure and the label of an object that gets another size are drawn again for it.
  const sizes = new Map(scene.objects.map((object) => [object.id, object.bounds]));
  return objects.map((object) => {
    const drawn = sizes.get(object.id);
    return drawn === undefined ||
      (drawn.width === object.bounds.width && drawn.height === object.bounds.height)
      ? object
      : (resizedObject({ ...scene, objects: [object] }, object.id, object.bounds).objects[0] ??
          object);
  });
}

/** The scene's connections with those of a side among them; one without its two ends is not there. */
function connectionsWith(
  scene: Scene,
  objects: readonly SceneObject[],
  change: SceneChange,
  side: Side,
): readonly SceneConnection[] {
  const connections = new Map(scene.connections.map((each) => [each.id, each]));
  for (const id of change.ids) {
    const wanted = side.connections.get(id);
    const now = connections.get(id);
    if (wanted === undefined) {
      connections.delete(id);
    } else if (now === undefined) {
      connections.set(id, wanted);
    } else if (!sameCourse(now, wanted)) {
      const { sourceId, targetId, bendpoints } = wanted;
      connections.set(id, { ...now, sourceId, targetId, bendpoints });
    }
  }
  // A connection may end at another one.
  const there = new Set(objects.map(({ id }) => id));
  let ended = [...connections.values()];
  for (let left = -1; left !== ended.length;) {
    left = ended.length;
    const ends = new Set([...there, ...ended.map(({ id }) => id)]);
    ended = ended.filter(({ sourceId, targetId }) => ends.has(sourceId) && ends.has(targetId));
  }
  return ended;
}

const sameItems = <T>(one: readonly T[], other: readonly T[]) =>
  one.length === other.length && one.every((item, index) => item === other[index]);

/**
 * A scene of the view with what a change made of it (`after`, as a Redo shows it) or found (`before`,
 * as an Undo does); the scene itself when it is so already, or is of another view.
 */
export function changedScene(scene: Scene, change: SceneChange, to: 'before' | 'after'): Scene {
  if (scene.viewId !== change.viewId) {
    return scene;
  }
  const side = change[to];
  const objects = objectsWith(scene, change, side);
  const connections = connectionsWith(scene, objects, change, side);
  const router = side.router ?? scene.router;
  return router === scene.router &&
    sameItems(objects, scene.objects) &&
    sameItems(connections, scene.connections)
    ? scene
    : routed(scene, objects, connections, router);
}

/**
 * The view as stored (`stored`), drawn as the screen draws what it has of it: which objects and connections
 * there are, where they are, and in which order come from the stored view, whose own scene is not for
 * drawing, as it has no images (`storedScene`). So an object at a default size, a width or height of -1
 * by `storedSizeOf`, has the size that it has on the screen, which may be that of its image. What the
 * screen lacks is as the stored view has it.
 */
export function drawnAsShown(
  stored: Scene,
  shown: Scene,
  storedSizeOf: (id: string) => { readonly width?: unknown; readonly height?: unknown },
): Scene {
  const sizes = new Map(shown.objects.map(({ id, bounds }) => [id, bounds]));
  const objects = stored.objects.map((object) => {
    const size = sizes.get(object.id);
    if (size === undefined) {
      return object;
    }
    const { width, height } = storedSizeOf(object.id);
    const bounds = {
      ...object.bounds,
      ...(width === -1 ? { width: size.width } : {}),
      ...(height === -1 ? { height: size.height } : {}),
    };
    return { ...object, bounds };
  });
  const change = sceneChange(shown, { ...stored, objects });
  return change === undefined ? shown : changedScene(shown, change, 'after');
}
