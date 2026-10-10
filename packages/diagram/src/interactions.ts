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
  type Point,
  type Scene,
  type SceneConnection,
  type SceneObject,
} from '@webarchi/notation';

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
