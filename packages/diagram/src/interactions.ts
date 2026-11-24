// The gestures of the engine as pure state transitions over a scene: what lies under the pointer,
// dragging an object, and drawing a connection to an object or to a connection. The DOM binding
// (`dom.ts`) feeds them pointer positions in model coordinates.

import {
  centre,
  drawnLines,
  hiddenConnections,
  midpoint,
  moveObject,
  moveObjects,
  resizedObject,
  routeConnections,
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
/**
 * The box around the lines of an object's label, absolute (Archi's `didClickTextControl` asks
 * the text figure); without lines, a line's height across the top of the object, where an empty
 * name would be.
 */
export function labelBox(scene: Scene, object: SceneObject): Bounds {
  const { measure } = scene;
  const font = object.style.font;
  const lineHeight = measure.lineHeight(font);
  const ascent = measure.ascent?.(font) ?? lineHeight * 0.8;
  const { x: ox, y: oy } = object.bounds;
  if (object.label.length === 0) {
    return { x: ox, y: oy, width: object.bounds.width, height: lineHeight };
  }
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const line of object.label) {
    const width = measure.width(line.text, font);
    const start =
      line.anchor === 'start'
        ? line.at.x
        : line.anchor === 'middle'
          ? line.at.x - width / 2
          : line.at.x - width;
    left = Math.min(left, start);
    right = Math.max(right, start + width);
    top = Math.min(top, line.at.y - ascent);
    bottom = Math.max(bottom, line.at.y - ascent + lineHeight);
  }
  return { x: ox + left, y: oy + top, width: right - left, height: bottom - top };
}

/** Whether a point lies on the label of an object, with a little room around it. */
export function clickedLabel(scene: Scene, object: SceneObject, at: Point, room = 2): boolean {
  const box = labelBox(scene, object);
  return (
    at.x >= box.x - room &&
    at.x <= box.x + box.width + room &&
    at.y >= box.y - room &&
    at.y <= box.y + box.height + room
  );
}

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

// ---- Drawing a connection (rebuilt from the behaviour of GEF's ConnectionCreationTool, EPL, with
// the rules of Archi's ArchimateDiagramConnectionPolicy, MIT, which the owner gives; no GEF code) ----

/**
 * Whether a connection of the tool in hand may start at a component and end at another
 * (ArchimateDiagramConnectionPolicy isValidConnectionSource and isValidConnection): the owner
 * decides with the rules of the model.
 */
export interface ConnectRules {
  readonly canStart: (sourceId: string) => boolean;
  readonly canConnect: (sourceId: string, targetId: string) => boolean;
  /**
   * Whether the connection may also end where no component takes it, as the Magic Connector ends
   * on empty space, a group, or a note (MagicConnectionCreationTool).
   */
  readonly endsAnywhere?: boolean;
}

/** Drawing a connection: from a component, towards the pointer. */
export interface Connect {
  readonly sourceId: string;
  /** Where the feedback line starts: the centre of an object, or the middle of a connection. */
  readonly from: Point;
  readonly pointer: Point;
  /** The component under the pointer, if any. */
  readonly targetId?: string;
  /** Whether the connection may end at that component. */
  readonly allowed: boolean;
}

/**
 * The component under a point for a connection: a connection first, it lies on top, within
 * `reach` of its line in model units (4 by default).
 */
export function componentAt(scene: Scene, at: Point, reach?: number): string | undefined {
  return connectionAt(scene, at, reach)?.id ?? objectAt(scene, at)?.id;
}

/** Where a connection to a component aims: the centre of an object, the middle of a connection. */
export function anchorOf(scene: Scene, id: string): Point | undefined {
  const object = scene.objects.find((each) => each.id === id);
  if (object !== undefined) {
    return centre(object.bounds);
  }
  const connection = scene.connections.find((each) => each.id === id);
  return connection === undefined || connection.points.length < 2
    ? undefined
    : midpoint(connection.points);
}

/** A connection that starts at the component under the point, if the rules let it. */
export function startConnect(scene: Scene, at: Point, rules: ConnectRules): Connect | undefined {
  const sourceId = componentAt(scene, at);
  const from = sourceId === undefined ? undefined : anchorOf(scene, sourceId);
  if (sourceId === undefined || from === undefined || !rules.canStart(sourceId)) {
    return undefined;
  }
  return {
    sourceId,
    from,
    pointer: at,
    targetId: sourceId,
    allowed: rules.canConnect(sourceId, sourceId),
  };
}

/**
 * The connection towards the pointer, with the component under it, a connection within `reach`
 * of its line, and whether it may end there.
 */
export function connectTo(
  connect: Connect,
  scene: Scene,
  at: Point,
  rules: ConnectRules,
  reach?: number,
): Connect {
  const targetId = componentAt(scene, at, reach);
  return {
    sourceId: connect.sourceId,
    from: connect.from,
    pointer: at,
    ...(targetId === undefined ? {} : { targetId }),
    allowed: targetId !== undefined && rules.canConnect(connect.sourceId, targetId),
  };
}

// ---- Moving and resizing (rebuilt from GEF's drag trackers and SnapToGrid/SnapToGeometry, EPL,
// and Archi's SetConstraintObjectCommand and DiagramLayoutPolicy, MIT; no GEF code) ----

/** The eight resize handles of an object, by the edge or corner they drag. */
export type ResizeDirection = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw';

export const RESIZE_DIRECTIONS: readonly ResizeDirection[] = [
  'nw',
  'n',
  'ne',
  'e',
  'se',
  's',
  'sw',
  'w',
];

/**
 * The grid and the snapping of a view (Archi's preferences GRID_SIZE, GRID_SNAP, GRID_VISIBLE, and
 * GRID_SHOW_GUIDELINES).
 */
export interface GridSettings {
  readonly size: number;
  readonly snap: boolean;
  readonly visible: boolean;
  readonly guides: boolean;
}

/** Archi's defaults (PreferenceInitializer): a grid of 12, snapping on, hidden, guides on. */
export const DEFAULT_GRID: GridSettings = { size: 12, snap: true, visible: false, guides: true };

/** The smallest size a drag leaves an object. */
export const MIN_SIZE = 10;

/** An alignment guide shown while dragging: a line across the view at a coordinate. */
export interface Guide {
  readonly axis: 'x' | 'y';
  readonly at: number;
}

/** The handle positions of an object's bounds, in the order of RESIZE_DIRECTIONS. */
export function handlePositions(bounds: Bounds): readonly Point[] {
  const { x, y, width, height } = bounds;
  return [
    { x, y },
    { x: x + width / 2, y },
    { x: x + width, y },
    { x: x + width, y: y + height / 2 },
    { x: x + width, y: y + height },
    { x: x + width / 2, y: y + height },
    { x, y: y + height },
    { x, y: y + height / 2 },
  ];
}

/** Whether an object can be resized: every object but a junction (Archi's LeafEditPart). */
export function isResizable(object: SceneObject): boolean {
  return object.elementClass !== 'Junction';
}

/**
 * The resize handle of a selected object at a point, within a tolerance in model units, among the
 * handles that `shows` lets the object have (all of them by default). Inside the object's bounds
 * a handle reaches no further than `inward`, so that a wide reach for a finger leaves the object
 * to drag. Where the reaches of handles overlap, as on a figure small on the screen, the nearest
 * handle wins; between equally near ones, the last selected object's.
 */
export function handleAt(
  scene: Scene,
  selection: Selection,
  at: Point,
  tolerance: number,
  shows: (direction: ResizeDirection, bounds: Bounds) => boolean = () => true,
  inward = tolerance,
): { readonly id: string; readonly direction: ResizeDirection } | undefined {
  let nearest:
    | { readonly id: string; readonly direction: ResizeDirection; readonly distance: number }
    | undefined;
  for (const id of [...selection.ids].reverse()) {
    const object = scene.objects.find((each) => each.id === id);
    if (object === undefined || !isResizable(object)) {
      continue;
    }
    const { x, y, width, height } = object.bounds;
    const inside = at.x > x && at.x < x + width && at.y > y && at.y < y + height;
    const reach = inside ? Math.min(tolerance, inward) : tolerance;
    const positions = handlePositions(object.bounds);
    for (const [index, position] of positions.entries()) {
      const direction = RESIZE_DIRECTIONS[index];
      const distance = Math.hypot(at.x - position.x, at.y - position.y);
      if (
        direction !== undefined &&
        shows(direction, object.bounds) &&
        Math.abs(at.x - position.x) <= reach &&
        Math.abs(at.y - position.y) <= reach &&
        (nearest === undefined || distance < nearest.distance)
      ) {
        nearest = { id, direction, distance };
      }
    }
  }
  return nearest === undefined ? undefined : { id: nearest.id, direction: nearest.direction };
}

/** The selected objects without those nested in another selected object: what a drag moves. */
export function topLevelIds(scene: Scene, ids: readonly string[]): string[] {
  const selected = new Set(ids);
  const byId = new Map(scene.objects.map((object) => [object.id, object]));
  return ids.filter((id) => {
    const object = byId.get(id);
    if (object === undefined) {
      return false;
    }
    for (let parent = object.parentId; parent !== undefined; parent = byId.get(parent)?.parentId) {
      if (selected.has(parent)) {
        return false;
      }
    }
    return true;
  });
}

/**
 * The movement that keeps every moved object within its container: an object nested in another
 * never goes above or left of it (SetConstraintObjectCommand.canExecute refuses a negative place;
 * the drag stops there instead).
 */
export function limitedMove(
  scene: Scene,
  ids: readonly string[],
  dx: number,
  dy: number,
): { readonly dx: number; readonly dy: number } {
  const byId = new Map(scene.objects.map((object) => [object.id, object]));
  let limitedX = dx;
  let limitedY = dy;
  for (const id of ids) {
    const object = byId.get(id);
    const parent = object?.parentId === undefined ? undefined : byId.get(object.parentId);
    if (object === undefined || parent === undefined) {
      continue;
    }
    limitedX = Math.max(limitedX, parent.bounds.x - object.bounds.x);
    limitedY = Math.max(limitedY, parent.bounds.y - object.bounds.y);
  }
  return { dx: limitedX, dy: limitedY };
}

/**
 * The scene with the selected objects, and what is nested in them, moved by whole pixels, in one
 * pass (performance plan, E4).
 */
export function moveSelection(scene: Scene, ids: readonly string[], dx: number, dy: number): Scene {
  return moveObjects(scene, topLevelIds(scene, ids), Math.round(dx), Math.round(dy));
}

/** The bounds after dragging a handle by (dx, dy), no smaller than MIN_SIZE. */
export function resizedBounds(
  base: Bounds,
  direction: ResizeDirection,
  dx: number,
  dy: number,
): Bounds {
  let { x, y, width, height } = base;
  if (direction.includes('e')) {
    width = Math.max(MIN_SIZE, width + dx);
  }
  if (direction.includes('s')) {
    height = Math.max(MIN_SIZE, height + dy);
  }
  if (direction.includes('w')) {
    const moved = Math.min(dx, width - MIN_SIZE);
    x += moved;
    width -= moved;
  }
  if (direction.includes('n')) {
    const moved = Math.min(dy, height - MIN_SIZE);
    y += moved;
    height -= moved;
  }
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
}

/**
 * The scene with an object at new absolute bounds. The objects nested in it keep their places,
 * unless its top or left edge passed them: then they all shift so that the first one lies at the
 * edge, as SetConstraintObjectCommand shifts them (DIAGRAM_OBJECT_RESIZE_BEHAVIOUR 0).
 */
export function resizeObject(scene: Scene, id: string, bounds: Bounds): Scene {
  const object = scene.objects.find((each) => each.id === id);
  if (object === undefined) {
    return scene;
  }
  const children = scene.objects.filter((each) => each.parentId === id);
  const shiftX = Math.max(0, ...children.map((child) => bounds.x - child.bounds.x));
  const shiftY = Math.max(0, ...children.map((child) => bounds.y - child.bounds.y));
  // The figure and label are drawn again for the new size.
  let result: Scene = resizedObject(scene, id, bounds);
  if (shiftX > 0 || shiftY > 0) {
    // In one pass, as a drag moves a selection (performance plan, E4).
    result = moveObjects(
      result,
      children.map((child) => child.id),
      shiftX,
      shiftY,
    );
  }
  const affected = new Set<string>();
  for (const connection of result.connections) {
    if (connection.sourceId === id || connection.targetId === id) {
      affected.add(connection.id);
    }
  }
  for (let grew = true; grew;) {
    grew = false;
    for (const connection of result.connections) {
      if (
        !affected.has(connection.id) &&
        (affected.has(connection.sourceId) || affected.has(connection.targetId))
      ) {
        affected.add(connection.id);
        grew = true;
      }
    }
  }
  return {
    ...result,
    // The lines before this routing are those of `result`, drawn for the places it holds.
    connections: drawnLines(
      routeConnections(result.objects, result.connections, affected, result.router),
      result.connections,
    ),
  };
}

/** The bounds kept within the container of the object: x and y at or after its edges. */
export function withinContainer(scene: Scene, id: string, bounds: Bounds): Bounds {
  const object = scene.objects.find((each) => each.id === id);
  const parent =
    object?.parentId === undefined
      ? undefined
      : scene.objects.find((each) => each.id === object.parentId);
  if (parent === undefined) {
    return bounds;
  }
  const x = Math.max(bounds.x, parent.bounds.x);
  const y = Math.max(bounds.y, parent.bounds.y);
  return {
    x,
    y,
    width: bounds.width - (x - bounds.x),
    height: bounds.height - (y - bounds.y),
  };
}

const snapped = (value: number, size: number) => Math.round(value / size) * size;

/**
 * A point on the nearest crossing of the grid, as a bendpoint snaps (Archi's
 * ExtendedConnectionBendpointTracker.setNearestSnapPoint; Java's Math.round rounds a half up, as
 * JavaScript's does).
 */
export function snappedPoint(point: Point, size: number): Point {
  return { x: snapped(point.x, size), y: snapped(point.y, size) };
}

/** A move with its top-left corner on the grid (GEF's SnapToGrid snaps the dragged bounds). */
export function gridMove(
  bounds: Bounds,
  dx: number,
  dy: number,
  size: number,
): { readonly dx: number; readonly dy: number } {
  return {
    dx: snapped(bounds.x + dx, size) - bounds.x,
    dy: snapped(bounds.y + dy, size) - bounds.y,
  };
}

/** A resize with the dragged edges on the grid. */
export function gridResize(bounds: Bounds, direction: ResizeDirection, size: number): Bounds {
  let { x, y, width, height } = bounds;
  if (direction.includes('e')) {
    width = Math.max(MIN_SIZE, snapped(x + width, size) - x);
  }
  if (direction.includes('s')) {
    height = Math.max(MIN_SIZE, snapped(y + height, size) - y);
  }
  if (direction.includes('w')) {
    const left = Math.min(snapped(x, size), x + width - MIN_SIZE);
    width += x - left;
    x = left;
  }
  if (direction.includes('n')) {
    const top = Math.min(snapped(y, size), y + height - MIN_SIZE);
    height += y - top;
    y = top;
  }
  return { x, y, width, height };
}

const edges = (bounds: Bounds, axis: 'x' | 'y'): number[] =>
  axis === 'x'
    ? [bounds.x, bounds.x + bounds.width / 2, bounds.x + bounds.width]
    : [bounds.y, bounds.y + bounds.height / 2, bounds.y + bounds.height];

/**
 * A move snapped to the alignment guides (GEF's SnapToGeometry): the edges and the centre of the
 * moved bounds to those of the other objects, when they come within the threshold.
 */
export function guideMove(
  bounds: Bounds,
  dx: number,
  dy: number,
  others: readonly Bounds[],
  threshold: number,
): { readonly dx: number; readonly dy: number; readonly guides: Guide[] } {
  const guides: Guide[] = [];
  const snapAxis = (axis: 'x' | 'y', delta: number): number => {
    const moved = edges(
      axis === 'x' ? { ...bounds, x: bounds.x + delta } : { ...bounds, y: bounds.y + delta },
      axis,
    );
    let best: { readonly diff: number; readonly at: number } | undefined;
    for (const other of others) {
      for (const at of edges(other, axis)) {
        for (const edge of moved) {
          const diff = at - edge;
          if (
            Math.abs(diff) <= threshold &&
            (best === undefined || Math.abs(diff) < Math.abs(best.diff))
          ) {
            best = { diff, at };
          }
        }
      }
    }
    if (best === undefined) {
      return delta;
    }
    guides.push({ axis, at: best.at });
    return delta + best.diff;
  };
  return { dx: snapAxis('x', dx), dy: snapAxis('y', dy), guides };
}

// ---- Nesting (rebuilt from GEF's drop targets and Archi's DiagramLayoutPolicy.createAddCommand
// and ContainerHighlightEditPolicy, MIT; no GEF code) ----

/**
 * Whether an object can hold other objects: a group, or an object that shows an element other
 * than a junction (Archi: IDiagramModelContainer; a junction is a LeafEditPart). Notes, view
 * references, and images hold nothing.
 */
export function canHold(object: SceneObject): boolean {
  return (
    object.eClass === 'DiagramModelGroup' ||
    (object.eClass === 'DiagramModelArchimateObject' && object.elementClass !== 'Junction')
  );
}

/** The objects nested in any of the given ones, at any depth, with the given ones. */
export function withNested(scene: Scene, ids: readonly string[]): Set<string> {
  const result = new Set(ids);
  for (let grew = true; grew;) {
    grew = false;
    for (const object of scene.objects) {
      if (!result.has(object.id) && object.parentId !== undefined && result.has(object.parentId)) {
        result.add(object.id);
        grew = true;
      }
    }
  }
  return result;
}

/**
 * The container that a drop at a point lands in: the topmost object under the point that is not
 * being dragged, or the nearest container above it that can hold objects; `undefined` for the
 * view itself (GEF asks the part under the pointer and then its ancestors for a target).
 */
export function containerAt(
  scene: Scene,
  at: Point,
  movingIds: ReadonlySet<string>,
): string | undefined {
  const byId = new Map(scene.objects.map((object) => [object.id, object]));
  for (let index = scene.objects.length - 1; index >= 0; index--) {
    const object = scene.objects[index];
    if (object === undefined || movingIds.has(object.id)) {
      continue;
    }
    const { x, y, width, height } = object.bounds;
    if (at.x < x || at.x >= x + width || at.y < y || at.y >= y + height) {
      continue;
    }
    for (let current: SceneObject | undefined = object; current !== undefined;) {
      if (canHold(current)) {
        return current.id;
      }
      current = current.parentId === undefined ? undefined : byId.get(current.parentId);
    }
    return undefined;
  }
  return undefined;
}

/**
 * The scene with the objects moved into another container (the view for `undefined`), at the end
 * of its children in the paint order, each kept within it (DiagramLayoutPolicy.createAddCommand
 * puts a negative place at 0); the hidden nested connections are found again, and the connections
 * of the moved objects routed again.
 */
export function reparentObjects(
  scene: Scene,
  ids: readonly string[],
  containerId: string | undefined,
): Scene {
  const moving = withNested(scene, topLevelIds(scene, ids));
  const container = scene.objects.find((object) => object.id === containerId);
  if (containerId !== undefined && (container === undefined || moving.has(containerId))) {
    return scene;
  }
  const top = new Set(topLevelIds(scene, ids));
  // The moved subtrees, in their paint order, each top-level object kept within the container.
  const moved = scene.objects
    .filter((object) => moving.has(object.id))
    .map((object) => {
      if (!top.has(object.id)) {
        return object;
      }
      const bounds =
        container === undefined
          ? object.bounds
          : {
              ...object.bounds,
              x: Math.max(object.bounds.x, container.bounds.x),
              y: Math.max(object.bounds.y, container.bounds.y),
            };
      return { ...object, parentId: containerId, bounds };
    });
  // A nested object follows the shift of its top-level object.
  const shifted = new Map<string, { dx: number; dy: number }>();
  for (const object of moved) {
    if (top.has(object.id)) {
      const before = scene.objects.find((each) => each.id === object.id);
      shifted.set(object.id, {
        dx: object.bounds.x - (before?.bounds.x ?? object.bounds.x),
        dy: object.bounds.y - (before?.bounds.y ?? object.bounds.y),
      });
    }
  }
  const shiftOf = (object: SceneObject): { dx: number; dy: number } => {
    for (let parent = object.parentId; parent !== undefined;) {
      const shift = shifted.get(parent);
      if (shift !== undefined) {
        return shift;
      }
      parent = scene.objects.find((each) => each.id === parent)?.parentId;
    }
    return { dx: 0, dy: 0 };
  };
  const placed = moved.map((object) => {
    if (top.has(object.id)) {
      return object;
    }
    const { dx, dy } = shiftOf(object);
    return dx === 0 && dy === 0
      ? object
      : {
          ...object,
          bounds: { ...object.bounds, x: object.bounds.x + dx, y: object.bounds.y + dy },
        };
  });
  const staying = scene.objects.filter((object) => !moving.has(object.id));
  // After the container and everything nested in it, in paint order; at the end for the view.
  let insertAt = staying.length;
  if (containerId !== undefined) {
    const inside = withNested({ ...scene, objects: staying }, [containerId]);
    insertAt = staying.reduce(
      (last, object, index) => (inside.has(object.id) ? index + 1 : last),
      0,
    );
  }
  const objects = [...staying.slice(0, insertAt), ...placed, ...staying.slice(insertAt)];
  const hidden = hiddenConnections(objects, scene.connections, scene.arm);
  const affected = new Set<string>();
  for (const connection of scene.connections) {
    const wasHidden = connection.hidden;
    if (
      moving.has(connection.sourceId) ||
      moving.has(connection.targetId) ||
      wasHidden !== hidden.has(connection.id)
    ) {
      affected.add(connection.id);
    }
  }
  for (let grew = true; grew;) {
    grew = false;
    for (const connection of scene.connections) {
      if (
        !affected.has(connection.id) &&
        (affected.has(connection.sourceId) || affected.has(connection.targetId))
      ) {
        affected.add(connection.id);
        grew = true;
      }
    }
  }
  const connections = scene.connections.map((connection) =>
    connection.hidden === hidden.has(connection.id)
      ? connection
      : { ...connection, hidden: hidden.has(connection.id) },
  );
  return {
    ...scene,
    objects,
    connections: drawnLines(
      routeConnections(objects, connections, affected, scene.router),
      scene.connections,
    ),
  };
}

// ---- Bendpoints (rebuilt from the behaviour of GEF's BendpointEditPolicy and
// ConnectionBendpointTracker, EPL, with Archi's ExtendedBendpointEditPolicy and
// ManualBendpointEditPolicy, MIT; no GEF code) ----

/** A handle of a selected connection's bendpoints: one to create a bendpoint, or to move one. */
export interface BendpointHandle {
  readonly connectionId: string;
  readonly kind: 'create' | 'move';
  /** Where the bendpoint goes in the list (create), or which one it is (move). */
  readonly index: number;
  readonly at: Point;
}

/**
 * The bendpoint handles of a connection along its bendpoints (ExtendedBendpointEditPolicy): a
 * creation handle in the middle of every segment, a move handle at every bendpoint; none under
 * Manhattan, which draws no bendpoints. A connection without bendpoints that bends in a fan has a
 * creation handle on every segment, each adding the first bendpoint, and no move handle (GEF's
 * automatic bendpoints).
 */
export function bendpointHandles(scene: Scene, connection: SceneConnection): BendpointHandle[] {
  if (scene.router === 'manhattan' || connection.hidden) {
    return [];
  }
  const { points } = connection;
  const automatic = connection.bendpoints.length === 0;
  const handles: BendpointHandle[] = [];
  for (let index = 0; index + 1 < points.length; index++) {
    const from = points[index];
    const to = points[index + 1];
    if (from === undefined || to === undefined) {
      continue;
    }
    handles.push({
      connectionId: connection.id,
      kind: 'create',
      index: automatic ? 0 : index,
      at: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
    });
    if (!automatic && index + 2 < points.length) {
      handles.push({ connectionId: connection.id, kind: 'move', index, at: to });
    }
  }
  return handles;
}

/**
 * The bendpoint handle of a selected connection at a point, within a tolerance in model units; the
 * nearest of all selected connections' where their reaches overlap, and between equally near
 * ones the last selected connection's, a move handle before a creation handle.
 */
export function bendpointHandleAt(
  scene: Scene,
  selection: Selection,
  at: Point,
  tolerance: number,
): BendpointHandle | undefined {
  const handles = [...selection.ids].reverse().flatMap((id) => {
    const connection = scene.connections.find((each) => each.id === id);
    // Move handles first: they lie where two creation handles' segments meet.
    return connection === undefined
      ? []
      : bendpointHandles(scene, connection).sort((a, b) =>
          a.kind === b.kind ? 0 : a.kind === 'move' ? -1 : 1,
        );
  });
  return nearestWithin(handles, at, tolerance);
}

/**
 * The handle nearest to a point among those within a tolerance (a square, as GEF's handles are),
 * the first of equally near ones: where reaches overlap, as a finger's do, the nearest wins.
 */
function nearestWithin<T extends { readonly at: Point }>(
  handles: readonly T[],
  at: Point,
  tolerance: number,
): T | undefined {
  let nearest: { readonly handle: T; readonly distance: number } | undefined;
  for (const handle of handles) {
    const distance = Math.hypot(at.x - handle.at.x, at.y - handle.at.y);
    if (
      Math.abs(at.x - handle.at.x) <= tolerance &&
      Math.abs(at.y - handle.at.y) <= tolerance &&
      (nearest === undefined || distance < nearest.distance)
    ) {
      nearest = { handle, distance };
    }
  }
  return nearest?.handle;
}

/**
 * Whether a bendpoint moved to a point straightens the line between its neighbours, so that it
 * goes (GEF's BendpointEditPolicy): the point lies within the box of the neighbours widened by the
 * tolerance, and as close to the line between them, unless the neighbours line up horizontally
 * or vertically, when the box decides alone. The tolerance is 7 pixels, in model units.
 */
export function straightens(before: Point, after: Point, at: Point, tolerance: number): boolean {
  const inBox =
    at.x >= Math.min(before.x, after.x) - tolerance &&
    at.x <= Math.max(before.x, after.x) + tolerance &&
    at.y >= Math.min(before.y, after.y) - tolerance &&
    at.y <= Math.max(before.y, after.y) + tolerance;
  if (!inBox) {
    return false;
  }
  if (before.x === after.x || before.y === after.y) {
    return true;
  }
  const dx = after.x - before.x;
  const dy = after.y - before.y;
  const cross = (at.x - before.x) * dy - (at.y - before.y) * dx;
  return (cross * cross) / (dx * dx + dy * dy) <= tolerance * tolerance;
}

// ---- Reconnecting (rebuilt from the behaviour of GEF's ConnectionEndpointEditPolicy and
// ConnectionEndpointTracker, EPL, with Archi's ArchimateDiagramConnectionPolicy, MIT) ----

/** An end handle of a selected connection: its source or its target, where it is drawn. */
export interface EndHandle {
  readonly connectionId: string;
  readonly end: 'source' | 'target';
  readonly at: Point;
}

/**
 * The end handle of a selected, visible connection at a point, within a tolerance; the nearest of
 * all selected connections' where their reaches overlap, and between equally near ones the last
 * selected connection's, its target before its source.
 */
export function endHandleAt(
  scene: Scene,
  selection: Selection,
  at: Point,
  tolerance: number,
): EndHandle | undefined {
  const handles = [...selection.ids].reverse().flatMap((id): EndHandle[] => {
    const connection = scene.connections.find((each) => each.id === id && !each.hidden);
    const first = connection?.points[0];
    const last = connection?.points.at(-1);
    return first === undefined || last === undefined
      ? []
      : [
          { connectionId: id, end: 'target', at: last },
          { connectionId: id, end: 'source', at: first },
        ];
  });
  return nearestWithin(handles, at, tolerance);
}
