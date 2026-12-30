// The scene that an own edit of a view leaves, which the engine shows at once, as it shows its own
// drags (ADR-0014, issue #448): a gesture made right after the edit, before the view is read again,
// is built on what the user sees, so that it neither undoes the edit nor meets it as a conflict.
// Each function gives what the app-api stores for the edit, as far as the scene draws it, after its
// rules (`buildReconnect` and `buildComponentEdits` in the app-api's operations): a change of those
// rules changes this file in the same change (ADR-0014). The read replaces what this shows.
// - Order ▸ (`reorderComponents`): the children of a container in their new places;
// - Align, Match Width, Height, and Size, Default Size, and Reset Image Aspect Ratio (`setBounds`):
//   the objects at their new bounds, with what is nested in them, whose places stay relative to
//   them;
// - Delete Bendpoints (`setBendpoints`): the connections without bendpoints;
// - Delete from View and Cut (`delete`), and Delete from Model of what the view shows (the components
//   of the view that its dry run names): the components leave, with what is nested in or attached
//   to them;
// - Delete from View (keep children) (`reparentComponents` and `delete`): the children go to the
//   end of the container above, at the same place on the canvas, and then the containers leave;
// - the view's Connection Router (`setConnectionRouter`);
// - a reconnect (`reconnect`): the end of the connection, and of the other connections of its
//   relationship in this view when the new end shows another concept; a connection from an object
//   to itself without bendpoints gets Archi's three (ReconnectDiagramConnectionCommand with
//   ArchimateDiagramConnectionPolicy, as the app-api builds it);
// - a turn of relationships (`invertRelationships`): their connections in this view run the other
//   way, with their bendpoints turned (InvertConnectionCommand).
// The read of the view after the edit's answer replaces the scene, as it does after a drag.

import type { Operation } from '@webarchi/app-api-client';
import { circularConnectionBendpoints, invertedBendpoints } from '@webarchi/core';
import { reparentObjects, withNested } from '@webarchi/diagram';
import {
  drawnLines,
  hiddenConnections,
  resizedObject,
  routeConnections,
  type Bendpoint,
  type Bounds,
  type Router,
  type Scene,
  type SceneConnection,
  type SceneObject,
} from '@webarchi/notation';

/** What an own edit leaves on the scene, which the engine shows at once. */
export interface OwnScene {
  readonly scene: Scene;
  /**
   * The connections whose ends the scene shows changed although the view would show that only
   * after its read otherwise (`drawing` in `OwnVersions`): a gesture on them after the edit is
   * built on the new ends.
   */
  readonly connections?: readonly string[];
}

/**
 * What the view stores by the own edits that its scene shows at once, before a read of the view
 * shows them (#448): the size of each object that such an edit gave bounds, -1 for a default, and
 * the view's connection router. A gesture after them reads these, not the view as read: a default
 * size that an own Match Size changed is no default any more.
 */
export interface OwnStored {
  readonly sizes: ReadonlyMap<string, { readonly width: number; readonly height: number }>;
  readonly router?: number;
}

/** What `base` becomes with the sizes and the router of another one. */
export const storedWith = (base: OwnStored, other: OwnStored): OwnStored => ({
  ...base,
  ...other,
  sizes: new Map([...base.sizes, ...other.sizes]),
});

/** What `base` becomes once the app-api stored `operation`. */
export function storedBy(operation: Operation, base: OwnStored): OwnStored {
  switch (operation.type) {
    case 'compound':
      return operation.operations.reduce<OwnStored>((stored, each) => storedBy(each, stored), base);
    case 'setBounds':
    case 'reparentComponents': {
      const sizes = new Map(base.sizes);
      for (const { target, bounds } of operation.type === 'setBounds'
        ? operation.changes
        : operation.moves) {
        sizes.set(target.id, { width: bounds.width, height: bounds.height });
      }
      return { ...base, sizes };
    }
    case 'setConnectionRouter':
      return { ...base, router: operation.connectionRouterType };
    default:
      return base;
  }
}

/**
 * The scene with these objects and connections, the hidden nested connections found again and
 * every connection routed again.
 */
export function routed(
  scene: Scene,
  objects: readonly SceneObject[],
  connections: readonly SceneConnection[],
  router: Router = scene.router,
): Scene {
  const hidden = hiddenConnections(objects, connections, scene.arm);
  const marked = connections.map((connection) =>
    connection.hidden === hidden.has(connection.id)
      ? connection
      : { ...connection, hidden: hidden.has(connection.id) },
  );
  return {
    ...scene,
    router,
    objects,
    connections: drawnLines(
      routeConnections(objects, marked, undefined, router),
      scene.connections,
    ),
  };
}

/**
 * Order ▸: the children of the containers that `changes` names in their new places, each with what
 * is nested in it, in the paint order that a read of the view gives.
 */
export function reorderedScene(
  scene: Scene,
  changes: readonly { readonly id: string; readonly position: number }[],
): Scene {
  const positions = new Map(changes.map(({ id, position }) => [id, position]));
  const children = new Map<string | undefined, SceneObject[]>();
  for (const object of scene.objects) {
    children.set(object.parentId, [...(children.get(object.parentId) ?? []), object]);
  }
  for (const [parentId, list] of children) {
    if (list.some((object) => positions.has(object.id))) {
      const place = (object: SceneObject) => positions.get(object.id) ?? list.indexOf(object);
      children.set(
        parentId,
        [...list].sort((a, b) => place(a) - place(b)),
      );
    }
  }
  const objects: SceneObject[] = [];
  const visit = (parentId: string | undefined) => {
    for (const object of children.get(parentId) ?? []) {
      objects.push(object);
      visit(object.id);
    }
  };
  visit(undefined);
  return { ...scene, objects };
}

/**
 * New bounds of objects (`setBounds`), absolute as the scene drew the objects before the edit: the
 * app-api stores each relative to its container as it was, and what is nested in an object keeps
 * its place relative to it, so it moves along.
 */
export function boundsScene(
  scene: Scene,
  changes: readonly { readonly id: string; readonly bounds: Bounds }[],
): Scene {
  const wanted = new Map(changes.map(({ id, bounds }) => [id, bounds]));
  const before = new Map(scene.objects.map((object) => [object.id, object.bounds]));
  const placed = new Map<string, Bounds>();
  // The paint order holds every container before what is nested in it.
  for (const object of scene.objects) {
    const parentBefore = object.parentId === undefined ? undefined : before.get(object.parentId);
    const parentNow = object.parentId === undefined ? undefined : placed.get(object.parentId);
    const bounds = wanted.get(object.id) ?? object.bounds;
    placed.set(object.id, {
      x: bounds.x - (parentBefore?.x ?? 0) + (parentNow?.x ?? 0),
      y: bounds.y - (parentBefore?.y ?? 0) + (parentNow?.y ?? 0),
      width: bounds.width,
      height: bounds.height,
    });
  }
  let result = scene;
  for (const object of scene.objects) {
    const bounds = placed.get(object.id) ?? object.bounds;
    if (bounds.width !== object.bounds.width || bounds.height !== object.bounds.height) {
      // The figure and label drawn again for the new size.
      result = resizedObject(result, object.id, bounds);
    }
  }
  const objects = result.objects.map((object) => {
    const bounds = placed.get(object.id) ?? object.bounds;
    return bounds.x === object.bounds.x && bounds.y === object.bounds.y
      ? object
      : { ...object, bounds };
  });
  return routed(scene, objects, scene.connections);
}

/** Other bendpoints of connections (`setBendpoints`), such as none after Delete Bendpoints. */
export function bendpointsScene(
  scene: Scene,
  changes: readonly { readonly id: string; readonly bendpoints: readonly Bendpoint[] }[],
): Scene {
  const wanted = new Map(changes.map(({ id, bendpoints }) => [id, bendpoints]));
  return routed(
    scene,
    scene.objects,
    scene.connections.map((connection) => {
      const bendpoints = wanted.get(connection.id);
      return bendpoints === undefined ? connection : { ...connection, bendpoints };
    }),
  );
}

/**
 * Components out of the view (`delete`), with what is nested in them and the connections attached
 * to any of them, at any depth.
 */
export function deletedScene(scene: Scene, ids: readonly string[]): Scene {
  const gone = withNested(scene, ids);
  for (let grew = true; grew;) {
    grew = false;
    for (const connection of scene.connections) {
      if (
        !gone.has(connection.id) &&
        (gone.has(connection.sourceId) || gone.has(connection.targetId))
      ) {
        gone.add(connection.id);
        grew = true;
      }
    }
  }
  return routed(
    scene,
    scene.objects.filter((object) => !gone.has(object.id)),
    scene.connections.filter((connection) => !gone.has(connection.id)),
  );
}

/**
 * Delete from View (keep children): the children move to their new containers (the view for
 * `undefined`) in the order of `moves`, each at the end of its new container's children at the
 * same place on the canvas, as the app-api gives a moved object without a place the next one;
 * then the containers leave the view.
 */
export function keptChildrenScene(
  scene: Scene,
  moves: readonly { readonly id: string; readonly containerId: string | undefined }[],
  deleted: readonly string[],
): Scene {
  let result = scene;
  for (const { id, containerId } of moves) {
    result = reparentObjects(result, [id], containerId);
  }
  return deletedScene(result, deleted);
}

/** The view's Connection Router: every connection routed again with it. */
export function routerScene(scene: Scene, router: Router): Scene {
  return routed(scene, scene.objects, scene.connections, router);
}

/** The concept that a component shows: an object's element, or a connection's relationship. */
function conceptOf(scene: Scene, id: string): string | undefined {
  return (
    scene.objects.find((object) => object.id === id)?.elementId ??
    scene.connections.find((connection) => connection.id === id)?.relationshipId
  );
}

/**
 * A reconnect of an end of a connection to a component of the view. When the component shows
 * another concept than the end did, the relationship moves its end, and so do its other connections
 * in this view, to the same component. A connection that then runs from a component to itself
 * without bendpoints gets Archi's three, after the stored size of that component (`storedSize`, -1
 * for a default). Nothing when the scene lacks the connection.
 */
export function reconnectedScene(
  scene: Scene,
  connectionId: string,
  end: 'source' | 'target',
  componentId: string,
  storedSize: (id: string) => { readonly width: number; readonly height: number },
): OwnScene | undefined {
  const connection = scene.connections.find((each) => each.id === connectionId);
  if (connection === undefined) {
    return undefined;
  }
  const relationship = connection.relationshipId;
  const was = end === 'source' ? connection.sourceId : connection.targetId;
  const moving = new Set(
    relationship !== undefined && conceptOf(scene, componentId) !== conceptOf(scene, was)
      ? scene.connections
          .filter((each) => each.relationshipId === relationship)
          .map((each) => each.id)
      : [connectionId],
  );
  const connections = scene.connections.map((each) => {
    if (!moving.has(each.id)) {
      return each;
    }
    const sourceId = end === 'source' ? componentId : each.sourceId;
    const targetId = end === 'target' ? componentId : each.targetId;
    const size = storedSize(sourceId);
    const bendpoints =
      sourceId === targetId && each.bendpoints.length === 0
        ? circularConnectionBendpoints(size.width, size.height)
        : each.bendpoints;
    return { ...each, sourceId, targetId, bendpoints };
  });
  return {
    scene: routed(scene, scene.objects, connections),
    connections: [...moving],
  };
}

/** A turn of relationships: their connections in this view run the other way. */
export function invertedScene(scene: Scene, relationshipIds: readonly string[]): OwnScene {
  const turned = new Set(relationshipIds);
  const changed: string[] = [];
  const connections = scene.connections.map((connection) => {
    if (connection.relationshipId === undefined || !turned.has(connection.relationshipId)) {
      return connection;
    }
    changed.push(connection.id);
    return {
      ...connection,
      sourceId: connection.targetId,
      targetId: connection.sourceId,
      bendpoints: invertedBendpoints(connection.bendpoints),
    };
  });
  return { scene: routed(scene, scene.objects, connections), connections: changed };
}
