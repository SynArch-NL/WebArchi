// The gestures of the engine as pure state transitions over a scene: what lies under the pointer,
// dragging an object, and drawing a relationship to an object or to a relationship. The DOM
// binding (`dom.ts`) feeds them pointer positions in model coordinates.

import type { ConceptRef, ConceptType, RelationshipType } from '@webarchi/core';
import {
  addConnection,
  centre,
  connectionStyle,
  midpoint,
  moveObject,
  type Bounds,
  type Point,
  type Scene,
  type SceneConnection,
  type SceneObject,
} from '@webarchi/notation';

// ---- Selection (rebuilt from the behaviour of GEF's selection tools, EPL; no GEF code) ----

/**
 * The selected objects and connections, in the order they were selected, and the primary
 * selection: the last one selected, drawn with dark handles, which the alignment actions use.
 */
export interface Selection {
  readonly ids: readonly string[];
  readonly primary: string | undefined;
}

export const NO_SELECTION: Selection = { ids: [], primary: undefined };

/** The keys held during a press or a marquee. */
export interface Modifiers {
  /** Ctrl (Cmd on a Mac): adds to or removes from the selection. */
  readonly toggle?: boolean;
  /** Shift: adds to the selection and makes the primary selection. */
  readonly extend?: boolean;
}

const withPrimary = (ids: readonly string[]): Selection => ({ ids, primary: ids.at(-1) });

/**
 * The selection after a press on an object or connection, as Archi's selection tool selects
 * (view_palette_tools): a plain press selects it alone; with Ctrl it joins or leaves the
 * selection; with Shift it joins and becomes the primary selection.
 */
export function pressSelection(current: Selection, id: string, modifiers: Modifiers): Selection {
  const has = current.ids.includes(id);
  if (modifiers.toggle === true) {
    return has
      ? withPrimary(current.ids.filter((each) => each !== id))
      : { ids: [...current.ids, id], primary: id };
  }
  if (modifiers.extend === true) {
    return { ids: has ? current.ids : [...current.ids, id], primary: id };
  }
  return { ids: [id], primary: id };
}

/** The selection after a marquee, with the keys held: Shift adds, Ctrl toggles, else replaces. */
export function marqueeResult(
  current: Selection,
  found: readonly string[],
  modifiers: Modifiers,
): Selection {
  if (modifiers.toggle === true) {
    const kept = current.ids.filter((each) => !found.includes(each));
    const added = found.filter((each) => !current.ids.includes(each));
    return withPrimary([...kept, ...added]);
  }
  if (modifiers.extend === true) {
    return withPrimary([...current.ids, ...found.filter((each) => !current.ids.includes(each))]);
  }
  return withPrimary(found);
}

/** The rectangle between two corners. */
export function rectangleBetween(from: Point, to: Point): Bounds {
  const x = Math.min(from.x, to.x);
  const y = Math.min(from.y, to.y);
  return { x, y, width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y) };
}

const inside = (point: Point, rect: Bounds) =>
  point.x >= rect.x &&
  point.x <= rect.x + rect.width &&
  point.y >= rect.y &&
  point.y <= rect.y + rect.height;

/**
 * What a marquee selects: the objects that lie wholly within it (GEF's marquee with
 * BEHAVIOR_NODES_CONTAINED, Archi's first selection tool), and with `connections` also the visible
 * connections whose every point lies within it (Archi's marquee tool for objects and connections).
 */
export function marqueeSelection(scene: Scene, rect: Bounds, connections: boolean): string[] {
  const objects = scene.objects
    .filter(
      ({ bounds }) =>
        inside({ x: bounds.x, y: bounds.y }, rect) &&
        inside({ x: bounds.x + bounds.width, y: bounds.y + bounds.height }, rect),
    )
    .map((object) => object.id);
  if (!connections) {
    return objects;
  }
  return [
    ...objects,
    ...scene.connections
      .filter(
        (connection) =>
          !connection.hidden &&
          connection.points.length > 0 &&
          connection.points.every((point) => inside(point, rect)),
      )
      .map((connection) => connection.id),
  ];
}

/** Every object and visible connection of the scene, as Select All selects (SelectAllAction). */
export function selectAll(scene: Scene): Selection {
  return withPrimary([
    ...scene.objects.map((object) => object.id),
    ...scene.connections.filter((connection) => !connection.hidden).map(({ id }) => id),
  ]);
}

/** The selection without what the scene no longer has. */
export function keptSelection(scene: Scene, selection: Selection): Selection {
  const present = new Set([
    ...scene.objects.map((object) => object.id),
    ...scene.connections.map((connection) => connection.id),
  ]);
  const ids = selection.ids.filter((id) => present.has(id));
  const primary =
    selection.primary !== undefined && present.has(selection.primary)
      ? selection.primary
      : ids.at(-1);
  return { ids, primary };
}

/** The topmost object at a point: the last in paint order whose bounds hold it. */
export function objectAt(scene: Scene, at: Point): SceneObject | undefined {
  for (let index = scene.objects.length - 1; index >= 0; index--) {
    const object = scene.objects[index];
    if (object === undefined) {
      continue;
    }
    const { x, y, width, height } = object.bounds;
    if (at.x >= x && at.x < x + width && at.y >= y && at.y < y + height) {
      return object;
    }
  }
  return undefined;
}

function distanceToSegment(point: Point, from: Point, to: Point): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(
          0,
          Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared),
        );
  return Math.hypot(point.x - (from.x + t * dx), point.y - (from.y + t * dy));
}

/** The topmost visible connection within `tolerance` of a point. */
export function connectionAt(scene: Scene, at: Point, tolerance = 4): SceneConnection | undefined {
  for (let index = scene.connections.length - 1; index >= 0; index--) {
    const connection = scene.connections[index];
    if (connection === undefined || connection.hidden) {
      continue;
    }
    const { points } = connection;
    for (let segment = 1; segment < points.length; segment++) {
      const from = points[segment - 1];
      const to = points[segment];
      if (from !== undefined && to !== undefined && distanceToSegment(at, from, to) <= tolerance) {
        return connection;
      }
    }
  }
  return undefined;
}

/** Dragging an object: the scene it started from, so that every step moves from there. */
export interface Drag {
  readonly objectId: string;
  readonly origin: Point;
  readonly base: Scene;
}

export function startDrag(scene: Scene, at: Point): Drag | undefined {
  const object = objectAt(scene, at);
  return object === undefined ? undefined : { objectId: object.id, origin: at, base: scene };
}

/** The scene with the dragged object moved to the pointer, in whole pixels as Archi stores them. */
export function dragTo(drag: Drag, at: Point): Scene {
  return moveObject(
    drag.base,
    drag.objectId,
    Math.round(at.x - drag.origin.x),
    Math.round(at.y - drag.origin.y),
  );
}

/** The relationship types allowed from one concept to another (the core's relationship rules). */
export type RelationshipRules = (
  source: ConceptRef,
  target: ConceptRef,
) => readonly RelationshipType[];

/** Drawing a relationship: from an object or connection, towards the pointer. */
export interface Connect {
  readonly sourceId: string;
  readonly source: ConceptRef;
  /** Where the feedback line starts: the centre of the object, or the middle of the connection. */
  readonly from: Point;
  readonly pointer: Point;
  readonly targetId?: string;
  /** The relationship types allowed to the target, in Archi's order; none without a target. */
  readonly types: readonly RelationshipType[];
}

function conceptOf(scene: Scene, id: string): { concept: ConceptRef; from: Point } | undefined {
  const object = scene.objects.find((candidate) => candidate.id === id);
  if (object?.elementId !== undefined && object.elementClass !== undefined) {
    return {
      concept: { id: object.elementId, type: object.elementClass as ConceptType },
      from: centre(object.bounds),
    };
  }
  const connection = scene.connections.find((candidate) => candidate.id === id);
  if (
    connection?.relationshipId !== undefined &&
    connection.relationshipClass !== undefined &&
    connection.points.length >= 2
  ) {
    return {
      concept: { id: connection.relationshipId, type: connection.relationshipClass as ConceptType },
      from: midpoint(connection.points),
    };
  }
  return undefined;
}

/** What the pointer points at for a relationship: a connection first, it lies on top. */
function endAt(scene: Scene, at: Point): string | undefined {
  return connectionAt(scene, at)?.id ?? objectAt(scene, at)?.id;
}

export function startConnect(scene: Scene, at: Point): Connect | undefined {
  const sourceId = endAt(scene, at);
  const source = sourceId === undefined ? undefined : conceptOf(scene, sourceId);
  if (sourceId === undefined || source === undefined) {
    return undefined;
  }
  return { sourceId, source: source.concept, from: source.from, pointer: at, types: [] };
}

/** The drawing towards the pointer, with the target under it and the types allowed to it. */
export function connectTo(
  connect: Connect,
  scene: Scene,
  at: Point,
  rules: RelationshipRules,
): Connect {
  const targetId = endAt(scene, at);
  const target = targetId === undefined ? undefined : conceptOf(scene, targetId);
  const towards = {
    sourceId: connect.sourceId,
    source: connect.source,
    from: connect.from,
    pointer: at,
  };
  if (targetId === undefined || target === undefined || targetId === connect.sourceId) {
    return { ...towards, types: [] };
  }
  return { ...towards, targetId, types: rules(connect.source, target.concept) };
}

/**
 * The scene with the new relationship, of `type` or else the first allowed type, or `undefined`
 * when nothing is allowed to the target.
 */
export function finishConnect(
  connect: Connect,
  scene: Scene,
  id: string,
  type?: RelationshipType,
): Scene | undefined {
  const chosen = type ?? connect.types[0];
  if (connect.targetId === undefined || chosen === undefined || !connect.types.includes(chosen)) {
    return undefined;
  }
  return addConnection(scene, {
    id,
    eClass: 'DiagramModelArchimateConnection',
    sourceId: connect.sourceId,
    targetId: connect.targetId,
    relationshipId: id,
    relationshipClass: chosen,
    bendpoints: [],
    style: connectionStyle({ eClass: chosen }),
    lineColour: '#000000',
    lineWidth: 1,
    text: '',
  });
}
