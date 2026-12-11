// The DOM binding of the engine: an SVG element in the page that draws a scene, keeps it up to
// date with as few DOM changes as possible, pans and zooms with d3-zoom, and turns pointer events
// into the gestures of `interactions.ts`. Every change stays on the local copy of the scene;
// `onChange` hands it to the caller when a gesture ends. Without `onChange`, nothing moves.
//
// Selection, rebuilt from the behaviour of GEF's selection tools and Archi's palette tools (EPL and
// MIT; no GEF code; archi-analysis §4.13, Archi's help view_palette_tools):
// - a press on an object or connection selects it, with Ctrl it joins or leaves the selection, with
//   Shift it joins and becomes the primary selection, drawn with dark handles; the others have
//   light handles;
// - a drag on the background draws a marquee, which selects the objects wholly within it, or with
//   the marquee tool the connections within it too; Shift adds, Ctrl toggles;
// - a click on the background selects nothing;
// - the background pans with the space bar held, the middle button, or for a viewer, and the wheel
//   zooms; a double click never zooms (#300);
// - `onSelectionChange` reports what the user selected; `select` shows a selection from outside.
// Moving and resizing, rebuilt from GEF's drag and resize trackers, SnapToGrid, and SnapToGeometry
// (EPL), and Archi's SetConstraintObjectCommand (MIT):
// - a drag of a selected object moves the whole selection, with what is nested in it; a drag of a
//   handle resizes that object, no smaller than MIN_SIZE, and shifts its nested objects as Archi
//   does; an object nested in another stays within it;
// - with the grid on, the moved corner or the dragged edge snaps to it; with the guides on, the
//   edges and centre snap to those of the other objects, and a guide line shows where;
// - the arrow keys move the selection (`nudge`), as one change once the keys rest;
// - the grid is drawn when it is visible.
// Bendpoints, rebuilt from GEF's BendpointEditPolicy and ConnectionBendpointTracker (EPL) with
// Archi's ExtendedBendpointEditPolicy and ManualBendpointEditPolicy (MIT): a selected connection
// along its bendpoints shows a creation handle in the middle of every segment and a move handle at
// every bendpoint; a drag of a creation handle adds a bendpoint there, a drag of a move handle
// moves it, snapped to the grid unless Alt is held, and a bendpoint dragged into line with its
// neighbours goes; under Manhattan there are none. The change is reported as for a move.
// Reconnecting, rebuilt from GEF's ConnectionEndpointTracker (EPL) with the rules of Archi's
// ArchimateDiagramConnectionPolicy (`canReconnect`): a drag of an end handle of a selected
// connection to another component, with the feedback of drawing a connection, reported to
// `onReconnect` where the rules allow it.
// Drawing a connection, rebuilt from GEF's ConnectionCreationTool (EPL) with the rules of Archi's
// ArchimateDiagramConnectionPolicy, which the owner gives (`connectRules`): a press on a component
// where the connection may start, then a click on the component where it ends, or a drag there and
// a release; the line follows the pointer from the centre of the object or the middle of the
// connection, a component where it may end shows the highlight of a drop target, and the pointer
// is "not allowed" elsewhere; a click elsewhere ends the gesture without a connection, and
// `onConnect` reports either.
// Read-only (`readOnly`, `setReadOnly`), no gesture and no key changes the scene, whatever the
// mode: nothing moves, resizes, bends, reconnects, or is created or connected, and no label is
// asked to be edited. Archi has no read-only editor; the nearest it has is a locked object, which
// is selected and neither moved nor resized (DiagramLayoutPolicy's LockedResizableEditPolicy). What
// selects is the host's choice (#300):
// - without `onSelect`, the selection tool stays as in an editable diagram: a press, Ctrl, Shift,
//   and the marquee select, the background pans with the space bar held or the middle button, and
//   a double click on an object or connection opens it (`onOpen`), also on its label;
// - with `onSelect`, the diagram is a viewer: a press reports the object or connection under the
//   pointer to `onSelect`, or nothing for a click on the background, which a drag pans; a double
//   click opens as above.
// A double click on the background is reported as in an editable diagram (`onOpenBackground`, in
// the select mode), for the host to answer.
// Touch (touch-shell-plan §2.9, `touch.ts`), each part an option of `TouchOptions` that a shell
// turns on; without them, a finger works as the left mouse button, as before:
// - `pinch`: a second finger cancels what the first began, and the two zoom around their centre
//   and move the view until both are lifted;
// - `largeTargets`: handles drawn larger, and the corners only on figures too small on the screen
//   for eight, whatever the pointer; on touch and pen, handles and hit areas of at least 44
//   pixels, which reach inside an object no further than a mouse's, a wider reach for
//   connections, and a drag that starts only beyond the tolerance of a tap;
// - `panOnDrag`: on touch and pen, a drag on the background or on what is not selected moves the
//   view, and a tap selects;
// - `onLongPress` and `onDoubleTap`: a finger or pen held still, or tapped twice, reported with
//   what lies under it; with `onDoubleTap`, a double click of a finger or pen is left out;
// - `multiSelect`: on touch and pen, a tap adds what lies under it to the selection or takes it
//   out, and a drag on the background draws a marquee that adds what it encloses;
// - `onConnectHandle`: the connect handle (⊕) of the one selected component where the connection
//   rules let it start, whose tap and drag are reported, the drag with the feedback of drawing a
//   connection.

import { select } from 'd3-selection';
import { zoom, zoomIdentity, type D3ZoomEvent } from 'd3-zoom';

import { patchSvgElement, svgAttribute } from './svgPatch.ts';
import {
  bendpointFrom,
  drawObject,
  drawSceneConnection,
  endReferences,
  withBendpoints,
  type Bendpoint,
  sceneExtent,
  svgNumber,
  type Bounds,
  type Point,
  type Scene,
  type SceneConnection,
  type SceneObject,
  type SvgElement,
} from '@webarchi/notation';

import {
  bendpointHandleAt,
  bendpointHandles,
  endHandleAt,
  anchorOf,
  connectTo,
  canHold,
  componentAt,
  connectionAt,
  clickedLabel,
  containerAt,
  DEFAULT_GRID,
  gridMove,
  gridResize,
  guideMove,
  handleAt,
  handlePositions,
  isResizable,
  keptSelection,
  limitedMove,
  marqueeResult,
  marqueeSelection,
  MIN_SIZE,
  moveSelection,
  NO_SELECTION,
  objectAt,
  pressSelection,
  rectangleBetween,
  reparentObjects,
  RESIZE_DIRECTIONS,
  resizedBounds,
  resizeObject,
  selectAll,
  snappedPoint,
  startConnect,
  straightens,
  topLevelIds,
  withinContainer,
  withNested,
  type BendpointHandle,
  type EndHandle,
  type Connect,
  type ConnectRules,
  type GridSettings,
  type Guide,
  type Modifiers,
  type ResizeDirection,
  type Selection,
} from './interactions.ts';
import {
  CONNECT_HANDLE,
  CONNECTION_REACH,
  LARGE_HANDLE,
  LARGE_TARGET,
  LONG_PRESS_MS,
  TAP_TOLERANCE,
  beyond,
  connectHandlePosition,
  isDoubleTap,
  PINCH_MARGIN,
  PINCH_REFRESH_MS,
  PINCH_SETTLE_MS,
  PINCH_TRANSFORM_FROM,
  beyondRest,
  pinchViewport,
  showsHandle,
  withinTap,
  type PinchStart,
  type Tap,
} from './touch.ts';
import { IDENTITY, MAX_SCALE, MIN_SCALE, fitViewport, toModel, type Viewport } from './viewport.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** A DOM element from the notation's description of an SVG element. */
export function createSvgElement(document: Document, element: SvgElement): SVGElement {
  const node = document.createElementNS(SVG_NS, element.tag);
  for (const [name, value] of Object.entries(element.attributes)) {
    node.setAttribute(name, svgAttribute(value));
  }
  if (element.text !== undefined) {
    node.textContent = element.text;
  }
  for (const child of element.children ?? []) {
    node.appendChild(createSvgElement(document, child));
  }
  return node;
}

/**
 * The tool in hand: the selection tool (a marquee on the background selects objects), the marquee
 * tool (connections too), drawing a connection, or creating an object.
 */
export type DiagramMode = 'select' | 'marquee' | 'connect' | 'create';

/**
 * What a creation gesture gave (GEF's CreationTool, Archi's CreateDiagramObjectCommand): the
 * container under the press, and the place; a drag gives the size too, a click leaves it to the
 * default size of the figure.
 */
export interface Creation {
  /** The object the new one goes into; the view for `undefined`. */
  readonly containerId: string | undefined;
  /** Absolute; the width and height are 0 when the size is the figure's default. */
  readonly bounds: Bounds;
}

/** What a press selected: an object or a connection of the scene. */
export interface DiagramTarget {
  readonly id: string;
  readonly kind: 'object' | 'connection';
}

/**
 * The ends of a connection drawn in the connect mode: its source, the component that takes it,
 * none where a tool that ends anywhere ended elsewhere, where it ended in the model and in the
 * window, and whether Ctrl (Cmd on a Mac) was held then.
 */
export interface ConnectionDrawn {
  readonly sourceId: string;
  readonly targetId?: string;
  readonly at: Point;
  readonly client: Point;
  readonly toggle: boolean;
}

/** A press or double click that the engine reports: what lies under it, and where. */
export interface DiagramPress {
  readonly target: DiagramTarget | undefined;
  /** In the model's coordinates. */
  readonly at: Point;
  /** In the window's coordinates, such as where a menu opens. */
  readonly client: Point;
}

/**
 * What the connect handle (⊕) of a component reported: a tap, or a drag that ended at a point,
 * with the component under it, if any, and whether the connection rules let it end there.
 */
export type ConnectHandleGesture =
  | { readonly kind: 'tap'; readonly sourceId: string }
  | {
      readonly kind: 'drag';
      readonly sourceId: string;
      readonly targetId?: string;
      readonly allowed: boolean;
      readonly at: Point;
      readonly client: Point;
    };

/**
 * The touch gestures (touch-shell-plan §2.9), each an option that a shell turns on. Without them,
 * a finger works as the left mouse button.
 */
export interface TouchOptions {
  /** Two fingers zoom around their centre and move the view. */
  readonly pinch?: boolean;
  /**
   * Handles drawn larger, and the corners only on figures too small on the screen for eight,
   * whatever the pointer; on touch and pen, handles and hit areas of at least 44 pixels (inside an
   * object no further than a mouse's), a wider reach for connections, and drags that start beyond
   * the tolerance of a tap.
   */
  readonly largeTargets?: boolean;
  /**
   * On touch and pen, a drag on the background or on an object or connection that is not selected
   * moves the view, and a tap selects; in the select mode only.
   */
  readonly panOnDrag?: boolean;
  /** Called when a finger or pen is held still for `LONG_PRESS_MS`, in the select mode. */
  readonly onLongPress?: (press: DiagramPress) => void;
  /** Called on a double tap of a finger or pen, in the select mode. */
  readonly onDoubleTap?: (press: DiagramPress) => void;
  /**
   * Selecting several, on touch and pen, in the select mode of an editable diagram: a tap adds
   * what lies under it to the selection or takes it out, and a drag on the background draws a
   * marquee that adds what it encloses. A drag of what is selected still moves it, and with
   * `panOnDrag` a drag on what is not selected still moves the view.
   */
  readonly multiSelect?: boolean;
  /**
   * Shows the connect handle of the one selected component where `connectRules.canStart` lets a
   * connection start, and reports its tap and drag. What is drawn decides: a change of the rules
   * shows with the next redraw of the selection, such as by `select` or `setTouch`.
   */
  readonly onConnectHandle?: (gesture: ConnectHandleGesture) => void;
}

export interface DiagramOptions {
  /** Where a connection may start and end, for drawing one; nowhere without them. */
  readonly connectRules?: ConnectRules;
  /**
   * Called when drawing a connection ends: with its ends, or with nothing when it ended where it
   * may not (GEF's tool finishes either way).
   */
  readonly onConnect?: (connection: ConnectionDrawn | undefined) => void;
  /** Whether an end of a connection may move to a component (the reconnect of the policy). */
  readonly canReconnect?: (
    connectionId: string,
    end: 'source' | 'target',
    componentId: string,
  ) => boolean;
  /** Called when an end of a connection was dragged to a component that the rules allow. */
  readonly onReconnect?: (reconnect: {
    readonly connectionId: string;
    readonly end: 'source' | 'target';
    readonly componentId: string;
  }) => void;
  /**
   * Called with the scene after a gesture changed it, and the scene the gesture started on.
   * Without it, nothing moves. `endedAt` is when a pointer's gesture ended, as its release's
   * `timeStamp` in the time of `performance.now()`, for the timings of an edit (performance plan
   * D6); moves by the keys give none.
   */
  readonly onChange?: (scene: Scene, before: Scene, endedAt?: number) => void;
  /**
   * Called when a scene of `update` is taken into use: at once, or, when it came during a drag, a
   * resize, or moves by the keys, once that gesture ended without a change.
   */
  readonly onSceneShown?: (scene: Scene) => void;
  /**
   * Called when a gesture that can change the scene begins (a press on an object, a resize, a
   * bendpoint drag, or a move by the keys) and when it ends, with or without a change, so that
   * the editor can hold the reads after its edits meanwhile (performance plan, phase C). It is
   * true exactly while `update` holds a scene: a gesture cancelled while moves by the keys wait to
   * rest ends only once they are reported (#448).
   */
  readonly onGesture?: (underWay: boolean) => void;
  /**
   * No gesture and no key changes the scene, in any mode, to begin with (`setReadOnly`). The
   * selection tool stays, a double click opens (`onOpen`, `onOpenBackground`), and no label is
   * asked to be edited (`onEdit`).
   */
  readonly readOnly?: boolean;
  /**
   * Makes a read-only diagram a viewer: called on a press with the target, or with nothing for a
   * click on the background, whose drag moves the view. The host shows the selection (`select`);
   * the diagram's own selection tool, with its modifiers and its marquee, is off meanwhile.
   */
  readonly onSelect?: (target: DiagramTarget | undefined) => void;
  /** Called when the user changed the selection, with a press or a marquee. */
  readonly onSelectionChange?: (selection: Selection) => void;
  /** Called when a creation gesture ended, in the create mode. */
  readonly onCreate?: (creation: Creation) => void;
  /**
   * Called when the user asks to edit a label: a click on the label of an object that was selected
   * already, or a double click on it (GEF's SelectEditPartTracker, Archi's `didClickTextControl`).
   * Never in read-only mode, where a double click on a label opens the object.
   */
  readonly onEdit?: (target: DiagramTarget) => void;
  /** Called on a double click elsewhere on an object or connection (GEF's REQ_OPEN). */
  readonly onOpen?: (target: DiagramTarget) => void;
  /**
   * Called on a double click of the mouse on the background, in the select mode, also in
   * read-only mode. Nothing else follows a double click there: it never zooms (#300).
   */
  readonly onOpenBackground?: (press: DiagramPress) => void;
  /**
   * Called whenever the viewport changes: by panning, zooming, or fitting, and with each view that
   * a pinch shows before it sets it (#267).
   */
  readonly onViewport?: (viewport: Viewport) => void;
  /** The grid and snapping to begin with; Archi's defaults without it. */
  readonly grid?: GridSettings;
  /** The touch gestures to begin with; none without it. */
  readonly touch?: TouchOptions;
}

export interface Diagram {
  readonly svg: SVGSVGElement;
  scene(): Scene;
  /** The view on the screen: during a pinch, the one that it shows by a transform (#267). */
  viewport(): Viewport;
  /** The size of the diagram's area on screen, in pixels. */
  size(): { readonly width: number; readonly height: number };
  /**
   * A new scene; the selection and the viewport stay as far as the scene allows. During a drag, a
   * resize, or moves by the keys not reported yet, the scene is held: the gesture goes on with
   * the scene it started on, and the held scene is taken into use when the gesture ends without
   * a change, or dropped when it reported one (a newer scene follows its edit).
   */
  update(scene: Scene): void;
  setMode(mode: DiagramMode): void;
  /** Shows these objects and connections as selected, the last as the primary selection. */
  select(ids: readonly string[], primary?: string): void;
  selection(): Selection;
  /** Selects every object and visible connection, as Select All does, and shows it. */
  selectAll(): Selection;
  /** The object or connection at a point of the window, such as where a menu was asked. */
  targetAt(client: Point): DiagramTarget | undefined;
  /** A point of the window in the model's coordinates, such as where something was dropped. */
  pointAt(client: Point): Point;
  /** The container at a point of the window that takes a dropped object; the view for none. */
  containerAt(client: Point): string | undefined;
  /** Ends a gesture under way without its result. */
  cancel(): void;
  /**
   * Frozen, the diagram takes no gesture that changes the scene and no move by the keys, and a
   * gesture under way ends without its result; a press still selects. The editor freezes a view
   * after an edit whose outcome is not known, until a read shows what is stored (ADR-0008).
   */
  setFrozen(frozen: boolean): void;
  /**
   * Read-only or not from now on (`DiagramOptions.readOnly`), as the user's access to what the
   * diagram shows changes. Turning read-only ends a gesture under way without its result, and
   * drops the moves by the keys that were not reported yet.
   */
  setReadOnly(readOnly: boolean): void;
  /** The grid and snapping. */
  grid(): GridSettings;
  setGrid(settings: GridSettings): void;
  /**
   * Moves the selection by (dx, dy), as the arrow keys do; the change is reported once the keys
   * rest (`NUDGE_REST_MS`), or at `flush`. Nothing moves while a pointer drags, resizes, or moves
   * a bendpoint (#477).
   */
  nudge(dx: number, dy: number): void;
  /** Reports a move by the keys at once. */
  flush(): void;
  /** Scrolls the diagram so that the object or connection is in view, if it is not. */
  reveal(id: string): void;
  fit(): void;
  /** Zooms to a scale around the centre of the area, within the engine's limits. */
  zoomTo(scale: number): void;
  /** Puts a point of the model in the centre of the area, at the current scale. */
  panTo(centre: Point): void;
  /** The touch gestures from now on. */
  setTouch(touch: TouchOptions): void;
  destroy(): void;
}

const HANDLE = 6;
/** How close, in pixels, a moved bendpoint comes to the line of its neighbours before it goes. */
const STRAIGHT_TOLERANCE = 7;
/** How far, in pixels, a press on the background may move and still count as a click. */
const CLICK_TOLERANCE = 3;
/** How close, in pixels, an edge comes to a guide before it snaps (GEF's SnapToGeometry). */
const GUIDE_THRESHOLD = 5;
/** How long the arrow keys rest before their moves are one change. */
export const NUDGE_REST_MS = 400;
/** What a drag works out once: the objects it moves with what is nested in them, and the rest. */
interface DragFixed {
  readonly moving: ReadonlySet<string>;
  readonly parents: ReadonlyMap<string, string | undefined>;
  /** The bounds of the objects that do not move, for the guides. */
  readonly others: readonly Bounds[];
}

/**
 * A gesture that starts once the pointer moved beyond its slop from its press: `went` notes a move
 * beyond it, also one that a frame took together with later moves (E1).
 */
interface Slopped {
  readonly press: Point;
  readonly slop: number;
  went?: boolean;
}

/**
 * The name of the engine's work for the pointer moves of one frame in the browser's performance
 * timeline, which the measurement of a drag reads (`pnpm measure:drag`); the last one is kept.
 */
export const MOVES_MEASURE = 'webarchi:moves';
/** No margin of the SVG element beyond the host. */
const NO_MARGIN: Point = { x: 0, y: 0 };
/**
 * The name of the engine's update when it takes a scene into use in the browser's performance
 * timeline (performance plan D6): the drawing of what changed, its feedback, and its selection, with
 * the callbacks that it makes on the way, such as a changed selection. A scene is taken after a read,
 * at the end of a gesture that held one, and when a refused edit goes back to the scene before it.
 * The last one is kept, for `pnpm measure:drag`.
 */
export const UPDATE_MEASURE = 'webarchi:update';

/** Times the engine's work from `start` until now as `name`, keeping only the latest timing of it. */
function measuredSince(name: string, start: number): void {
  performance.clearMeasures(name);
  performance.measure(name, { start, end: performance.now() });
}
/** How far the grid reaches, in model units: beyond any view. */
const GRID_REACH = 100_000;

/** The attribute that the engine gives a connection's node beside its drawing. */
const CONNECTION_ATTRIBUTES: ReadonlySet<string> = new Set(['data-id']);

const CURSORS: Readonly<Record<ResizeDirection, string>> = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
};

/** A layer of keyed nodes: each item has one DOM node, patched or replaced when it changes. */
function keyedLayer<T extends { readonly id: string }>(
  layer: SVGGElement,
  create: (item: T) => SVGElement | undefined,
  patch: (previous: T, next: T, node: SVGElement) => boolean,
) {
  const entries = new Map<string, { item: T; node: SVGElement | undefined }>();
  return (items: readonly T[]) => {
    const seen = new Set<string>();
    let cursor: ChildNode | null = layer.firstChild;
    for (const item of items) {
      seen.add(item.id);
      const entry = entries.get(item.id);
      let node = entry?.node;
      if (entry === undefined) {
        node = create(item);
      } else if (entry.item !== item && (node === undefined || !patch(entry.item, item, node))) {
        // A new node takes the place of the old one; the cursor must not point at a removed node.
        const fresh = create(item);
        if (node !== undefined) {
          if (cursor === node) {
            cursor = fresh ?? node.nextSibling;
          }
          if (fresh === undefined) {
            node.remove();
          } else {
            node.replaceWith(fresh);
          }
        }
        node = fresh;
      }
      entries.set(item.id, { item, node });
      if (node === undefined) {
        continue;
      }
      if (node === cursor) {
        cursor = cursor.nextSibling;
      } else {
        layer.insertBefore(node, cursor);
      }
    }
    for (const [id, entry] of entries) {
      if (!seen.has(id)) {
        entry.node?.remove();
        entries.delete(id);
      }
    }
  };
}

const modifiersOf = (event: {
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}): Modifiers => ({
  toggle: event.ctrlKey || event.metaKey,
  extend: event.shiftKey,
});

const sameSelection = (a: Selection, b: Selection) =>
  a.primary === b.primary &&
  a.ids.length === b.ids.length &&
  a.ids.every((id, i) => b.ids[i] === id);

/** Draws `initial` in `host` and lets the user select, pan, zoom, drag, and draw relationships. */
/** How many diagrams were mounted: each draws with SVG IDs of its own. */
let mountedDiagrams = 0;

export function mountDiagram(host: HTMLElement, initial: Scene, options: DiagramOptions): Diagram {
  // The IDs of this diagram's clip paths, apart from those of any other drawing in the document,
  // such as the outline of the same view (drawSceneConnection).
  mountedDiagrams += 1;
  const idPrefix = `webarchi-d${String(mountedDiagrams)}-`;
  const document = host.ownerDocument;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  svg.style.display = 'block';
  svg.style.touchAction = 'none';
  // Dragging over labels must not select their text.
  svg.style.userSelect = 'none';
  const root = document.createElementNS(SVG_NS, 'g');
  const objectLayer = document.createElementNS(SVG_NS, 'g');
  const connectionLayer = document.createElementNS(SVG_NS, 'g');
  const feedbackLayer = document.createElementNS(SVG_NS, 'g');
  const selectionLayer = document.createElementNS(SVG_NS, 'g');
  selectionLayer.setAttribute('pointer-events', 'none');
  feedbackLayer.setAttribute('pointer-events', 'none');
  root.append(objectLayer, connectionLayer, feedbackLayer, selectionLayer);
  svg.append(root);
  // The diagram's own element in the host, which holds the SVG element. A pinch shows its view by
  // a transform of it, which the browser applies to the drawing as painted; the same transform of
  // the SVG element would lay the whole drawing out again, its labels with it, in every frame
  // (#267).
  const stage = document.createElement('div');
  stage.style.width = '100%';
  stage.style.height = '100%';
  stage.append(svg);
  host.append(stage);

  let scene = initial;
  let viewport: Viewport = IDENTITY;
  let mode: DiagramMode = 'select';
  /** The mode that the host set, which `mode` follows as far as a read-only diagram may. */
  let modeSet: DiagramMode = 'select';
  let gridSettings: GridSettings = options.grid ?? DEFAULT_GRID;
  /**
   * A drag of the selection: the objects it moves, where it began, and the scene it moves from;
   * with `slop`, it starts once the pointer moved that many pixels from its press.
   */
  let drag:
    | (Slopped & {
        readonly ids: readonly string[];
        readonly origin: Point;
        readonly base: Scene;
        moved: boolean;
        /** The move from `base` of the scene that the drag showed last; none before the first. */
        shown?: { readonly dx: number; readonly dy: number; readonly scene: Scene };
        /**
         * While the objects have not moved: of the moves that later ones took the place of before
         * their frame, the point farthest from the press, which the frame weighs (E1).
         */
        passed?: Point | undefined;
        /** Whether the drag went beyond its slop before the moves of the frame under way. */
        wentBefore?: boolean;
        /** What stays the same for the whole drag, worked out at its first move. */
        fixed?: DragFixed;
      })
    | undefined;
  /** A resize by a handle, which starts as a drag does. */
  let resize:
    | (Slopped & {
        readonly id: string;
        readonly direction: ResizeDirection;
        readonly origin: Point;
        readonly base: Scene;
        readonly bounds: Bounds;
        started: boolean;
        changed: boolean;
      })
    | undefined;
  /**
   * A connection being drawn: the gesture, where its press began, and whether that press was a
   * click, so that the next press ends it.
   */
  let connect: { gesture: Connect; press: Point; released: boolean } | undefined;
  /** A drag of a bendpoint handle: which, where its press began, and the scene it changes. */
  let bend:
    | (Slopped & {
        readonly handle: BendpointHandle;
        readonly base: Scene;
        readonly original: readonly Bendpoint[];
        moved: boolean;
      })
    | undefined;
  /** A drag of an end handle: which end, where its press began, and its feedback. */
  let reconnect:
    | (Slopped & {
        readonly handle: EndHandle;
        readonly lineReach: number | undefined;
        gesture: Connect;
        moved: boolean;
      })
    | undefined;
  /** A marquee under way: where it began, where the pointer is, and the keys held. */
  let marquee: { origin: Point; pointer: Point; modifiers: Modifiers } | undefined;
  /** A press on a selected object that selects it alone when it ends without a drag. */
  let pendingPress: string | undefined;
  /** A creation gesture: where it began, the container there, and where the pointer is. */
  let creation:
    | { readonly origin: Point; readonly containerId: string | undefined; pointer: Point }
    | undefined;
  /** The scene before the moves by the keys that are not reported yet, with their timer. */
  let nudgeBase: Scene | undefined;
  let nudgeTimer: ReturnType<typeof setTimeout> | undefined;
  /** A scene from outside that came during a gesture that changes the scene (see `update`). */
  let heldScene: Scene | undefined;
  /** Whether gestures that change the scene are off (see `setFrozen`). */
  let frozen = false;
  let guides: readonly Guide[] = [];
  /** The container under the pointer while dragging: an object, or the view (`undefined`); and
   * whether it differs from the container of a dragged object. */
  let dropTarget: { readonly id: string | undefined; readonly changed: boolean } | undefined;
  let spaceDown = false;
  let selected: Selection = NO_SELECTION;
  let touchOptions: TouchOptions = options.touch ?? {};
  /** The fingers on the diagram, by pointer, where they are in the window. */
  const touches = new Map<number, Point>();
  /** A pinch of two fingers: their pointers, where it began, and the diagram's place then. */
  let pinch:
    | {
        readonly a: number;
        readonly b: number;
        readonly start: PinchStart;
        readonly place: DOMRect;
      }
    | undefined;
  /**
   * The view that a pinch shows by a transform of the diagram's own element (`stage`) until it sets
   * it (#267). A change of the drawing's scale lays the whole drawing out again, its labels with
   * it, in every frame; a transform of the element moves and scales the drawing as it was painted.
   */
  let shown: Viewport | undefined;
  /**
   * The view at which the wait for the fingers' rest began, and the wait, after which the view that
   * a pinch shows is set. A change of the view beyond `PINCH_REST`, at the point between the
   * fingers, starts the wait again; a finger's jitter, or a move of another pointer, does not.
   */
  let rest: { readonly from: Viewport; readonly timer: ReturnType<typeof setTimeout> } | undefined;
  /**
   * The layer of `stage` while a pinch lasts, from its first shown view to its end, with the
   * host's own overflow to give back: a rest or a catch-up within the pinch sets the view and keeps
   * the layer (#274). Meanwhile the SVG element reaches `margin` beyond the host on each side, half
   * the host, so that a pinch that zooms out shows the drawing there instead of an empty margin;
   * its `viewBox` keeps the drawing where it was (#276).
   */
  let layer:
    | {
        readonly overflow: string;
        /** The margin that `drawBeyond` made, none when the host had no size. */
        readonly margin: Point;
      }
    | undefined;
  /** The margin of the SVG element beyond the host: the layer's, or none. */
  const marginNow = (): Point => layer?.margin ?? NO_MARGIN;
  /**
   * When the drawing began to show a pinch's view by the transform, since the view was last set:
   * from then on, `PINCH_REFRESH_MS` later, the pinch catches up (#274).
   */
  let shownSince = 0;
  /** The view that the host heard of last, so that it hears each view once. */
  let reported: Viewport | undefined;
  const report = (next: Viewport) => {
    if (reported?.x === next.x && reported.y === next.y && reported.k === next.k) {
      return;
    }
    reported = next;
    options.onViewport?.(next);
  };
  /** Ends the transform of a shown view: the drawing shows the view that is set. */
  const unshow = () => {
    shown = undefined;
    if (rest !== undefined) {
      clearTimeout(rest.timer);
      rest = undefined;
    }
    stage.style.transform = '';
  };
  /** Ends a pinch's layer: the diagram's element and its host as they were. */
  const unlayer = () => {
    unshow();
    if (layer !== undefined) {
      stage.style.willChange = '';
      stage.style.transformOrigin = '';
      host.style.overflow = layer.overflow;
      layer = undefined;
      drawWithin();
    }
  };
  /** Whether fingers of a pinch are still down: they start nothing until all are lifted. */
  let touchSpent = false;
  /**
   * What the first finger of a touch found: the selection before its press, and whether its press
   * reported a target for a viewer, so that a pinch can undo what that press selected.
   */
  let firstTouch: { readonly before: Selection; reported: boolean } | undefined;
  /** The press of a finger or pen, for its tap. */
  let press: { readonly pointerId: number; readonly client: Point } | undefined;
  /** A long press waiting for its time. */
  let longPress:
    | {
        readonly pointerId: number;
        readonly press: Point;
        readonly timer: ReturnType<typeof setTimeout>;
      }
    | undefined;
  /** The pointer whose long press was reported: the rest of its gesture is left out. */
  let longPressed: number | undefined;
  /** The last tap, for a double tap. */
  let lastTap: Tap | undefined;
  /** The type of the pointer pressed last, so that a double click of a finger can be left out. */
  let lastPointerType = 'mouse';
  /** A drag of a finger or pen that moves the view, and what lay under its press. */
  let pan:
    | {
        readonly pointerId: number;
        readonly press: Point;
        readonly viewport: Viewport;
        readonly target: DiagramTarget | undefined;
        moved: boolean;
      }
    | undefined;
  /** The connect handle as last drawn: the component it belongs to and its centre. */
  let shownPlus: { readonly id: string; readonly centre: Point } | undefined;
  /** A press on the connect handle: its gesture, where it began, and whether it moved. */
  let plus:
    | (Slopped & {
        readonly lineReach: number | undefined;
        gesture: Connect;
        moved: boolean;
      })
    | undefined;
  // Without rules, no connection can be drawn.
  const rules: ConnectRules = options.connectRules ?? {
    canStart: () => false,
    canConnect: () => false,
  };
  let readOnly = options.readOnly === true;
  let editable = !readOnly && options.onChange !== undefined;
  /** Whether the diagram is a viewer: read-only, with the host taking the presses (`onSelect`). */
  const viewer = () => readOnly && options.onSelect !== undefined;
  /**
   * The mode that the gestures follow for the mode that the host set: read-only, a tool that
   * creates or connects selects, and is in hand again once the diagram is editable.
   */
  const modeFor = (set: DiagramMode): DiagramMode =>
    readOnly && (set === 'create' || set === 'connect') ? 'select' : set;

  const placeObject = (node: SVGElement, object: SceneObject) => {
    node.setAttribute('transform', `translate(${object.bounds.x} ${object.bounds.y})`);
  };
  const updateObjects = keyedLayer<SceneObject>(
    objectLayer,
    (object) => {
      const node = createSvgElement(document, { tag: 'g', attributes: { 'data-id': object.id } });
      for (const part of drawObject(object)) {
        node.appendChild(createSvgElement(document, part));
      }
      placeObject(node, object);
      return node;
    },
    (previous, next, node) => {
      // Moving changes only the position; the drawing at (0, 0) stays the same. The drawing is the
      // figure, the label, and the style, whose font, colour, and ghosting the label is drawn with
      // (`drawObject`); a read that keeps the parts that did not change (performance plan, D1)
      // gives a new style for a change of the style alone.
      if (
        previous.figure !== next.figure ||
        previous.label !== next.label ||
        previous.style !== next.style
      ) {
        return false;
      }
      placeObject(node, next);
      return true;
    },
  );
  /**
   * The drawing of a connection that a patch made and could not use, which the new node then takes,
   * so that a connection is not drawn twice.
   */
  const unpatched = new WeakMap<SceneConnection, SvgElement | undefined>();
  const updateConnections = keyedLayer<SceneConnection>(
    connectionLayer,
    (connection) => {
      const drawing = unpatched.has(connection)
        ? unpatched.get(connection)
        : drawSceneConnection(connection, idPrefix);
      unpatched.delete(connection);
      if (drawing === undefined) {
        return undefined;
      }
      const node = createSvgElement(document, drawing);
      node.setAttribute('data-id', connection.id);
      return node;
    },
    (previous, next, node) => {
      // A connection whose route, line, or label changed keeps its node where its drawing keeps
      // its shape (performance plan, D2); a hidden one has no drawing.
      const drawing = drawSceneConnection(next, idPrefix);
      if (drawing !== undefined && patchSvgElement(node, drawing, CONNECTION_ATTRIBUTES)) {
        return true;
      }
      unpatched.set(next, drawing);
      return false;
    },
  );

  /**
   * The grid, when visible: lines every `size` units, drawn as the background of the SVG element
   * at the scale and offset of the viewport, under everything the layers draw.
   */
  const showGrid = () => {
    if (!gridSettings.visible) {
      svg.style.backgroundImage = '';
      svg.style.backgroundSize = '';
      svg.style.backgroundPosition = '';
      svg.removeAttribute('data-grid');
      return;
    }
    const size = gridSettings.size * viewport.k;
    svg.style.backgroundImage =
      'linear-gradient(to right, #d0d0d0 1px, transparent 1px), ' +
      'linear-gradient(to bottom, #d0d0d0 1px, transparent 1px)';
    svg.style.backgroundSize = `${String(size)}px ${String(size)}px`;
    // The SVG element's own box, which reaches the layer's margin beyond the host during a pinch.
    const margin = marginNow();
    svg.style.backgroundPosition = `${String(viewport.x + margin.x)}px ${String(viewport.y + margin.y)}px`;
    svg.setAttribute('data-grid', String(gridSettings.size));
  };
  /**
   * The SVG element reaches `margin` beyond the host on each side, with a `viewBox` that keeps the
   * drawing where it was, so that a pinch that zooms out shows the drawing there (#276). A box
   * that is drawn whole and clipped, unlike an overflow left visible, gives the browser a fixed
   * area to keep, rather than one it paints again as the view moves.
   */
  function drawBeyond(width: number, height: number): Point {
    if (width <= 0 || height <= 0) {
      return NO_MARGIN;
    }
    const margin = { x: Math.round(width * PINCH_MARGIN), y: Math.round(height * PINCH_MARGIN) };
    const outer = { width: width + 2 * margin.x, height: height + 2 * margin.y };
    svg.style.position = 'relative';
    svg.style.left = `${String(-margin.x)}px`;
    svg.style.top = `${String(-margin.y)}px`;
    svg.style.width = `${String(outer.width)}px`;
    svg.style.height = `${String(outer.height)}px`;
    svg.setAttribute(
      'viewBox',
      `${String(-margin.x)} ${String(-margin.y)} ${String(outer.width)} ${String(outer.height)}`,
    );
    return margin;
  }
  /** The SVG element within the host again, as without a pinch. */
  function drawWithin() {
    svg.style.position = '';
    svg.style.left = '';
    svg.style.top = '';
    svg.style.width = '';
    svg.style.height = '';
    svg.removeAttribute('viewBox');
    showGrid();
  }

  /** The selection: a border with handles at the corners and sides of an object, as GEF draws
   * it, and a handle at each point of a connection; the primary selection has dark handles, the
   * others light ones; the handles keep their size when zoomed. A junction has no handles. */
  /** Whether an object shows the handle of a direction (all eight, but for large targets). */
  const shows = (direction: ResizeDirection, bounds: Bounds) =>
    showsHandle(direction, bounds, viewport.k, touchOptions.largeTargets === true);
  /** The component whose connect handle shows: the one selected, where a connection may start. */
  const connectHandleId = (): string | undefined => {
    const id = selected.ids.length === 1 ? selected.primary : undefined;
    return touchOptions.onConnectHandle !== undefined &&
      editable &&
      !frozen &&
      mode === 'select' &&
      id !== undefined &&
      rules.canStart(id)
      ? id
      : undefined;
  };

  /**
   * The marks of each selected object as last drawn: its border and handles, with the offset of
   * each from the object's place. While the object only moves, they move with it and are not made
   * again (performance plan, E5); `key` names everything else they are drawn from.
   */
  let objectMarks = new Map<
    string,
    {
      readonly key: string;
      readonly place: Point;
      readonly nodes: readonly { readonly node: SVGElement; readonly offset: Point }[];
    }
  >();

  /** The connect handle as last drawn, kept while it belongs to the same component. */
  let plusMark: { readonly key: string; readonly node: SVGElement } | undefined;

  const showSelection = () => {
    const children: SVGElement[] = [];
    const marks: typeof objectMarks = new Map();
    const large = touchOptions.largeTargets === true;
    const size = (large ? LARGE_HANDLE : HANDLE) / viewport.k;
    const handle = (x: number, y: number, primary: boolean) =>
      createSvgElement(document, {
        tag: 'rect',
        attributes: {
          x: x - size / 2,
          y: y - size / 2,
          width: size,
          height: size,
          fill: primary ? '#000000' : '#ffffff',
          stroke: primary ? '#ffffff' : '#000000',
          'stroke-width': 1 / viewport.k,
          'data-handle': primary ? 'primary' : 'secondary',
        },
      });
    for (const id of selected.ids) {
      const primary = id === selected.primary;
      const object = scene.objects.find((each) => each.id === id);
      if (object !== undefined) {
        const { x, y, width, height } = object.bounds;
        const resizable = isResizable(object);
        const key = [primary, width, height, viewport.k, large, resizable].join(' ');
        const kept = objectMarks.get(id);
        if (kept?.key === key) {
          if (kept.place.x !== x || kept.place.y !== y) {
            for (const { node, offset } of kept.nodes) {
              node.setAttribute('x', svgNumber(x + offset.x));
              node.setAttribute('y', svgNumber(y + offset.y));
            }
          }
          marks.set(id, { ...kept, place: { x, y } });
          children.push(...kept.nodes.map(({ node }) => node));
          continue;
        }
        // Each mark with its place from the object's, by which it moves with it.
        const drawn: { readonly node: SVGElement; readonly offset: Point }[] = [
          {
            node: createSvgElement(document, {
              tag: 'rect',
              attributes: {
                x,
                y,
                width,
                height,
                fill: 'none',
                stroke: '#000000',
                'stroke-width': 1 / viewport.k,
                'stroke-dasharray': `${String(3 / viewport.k)} ${String(2 / viewport.k)}`,
              },
            }),
            offset: { x: 0, y: 0 },
          },
        ];
        if (resizable) {
          for (const [index, position] of handlePositions(object.bounds).entries()) {
            const direction = RESIZE_DIRECTIONS[index];
            if (direction !== undefined && shows(direction, object.bounds)) {
              drawn.push({
                node: handle(position.x, position.y, primary),
                offset: { x: position.x - size / 2 - x, y: position.y - size / 2 - y },
              });
            }
          }
        }
        marks.set(id, { key, place: { x, y }, nodes: drawn });
        children.push(...drawn.map(({ node }) => node));
        continue;
      }
      const connection = scene.connections.find((each) => each.id === id && !each.hidden);
      if (connection === undefined) {
        continue;
      }
      if (!editable) {
        for (const point of connection.points) {
          children.push(handle(point.x, point.y, primary));
        }
        continue;
      }
      // Its ends, as GEF's connection endpoints; its bendpoints as Archi's circles (September
      // 2025): a creation handle of 6, white with a black border for the primary selection and a
      // grey one otherwise; a move handle of 9, black with a white border, or of 8, white with a
      // grey border.
      const first = connection.points[0];
      const last = connection.points.at(-1);
      for (const point of [first, last]) {
        if (point !== undefined) {
          children.push(handle(point.x, point.y, primary));
        }
      }
      for (const bendpoint of bendpointHandles(scene, connection)) {
        const create = bendpoint.kind === 'create';
        const diameter =
          ((create ? 6 : primary ? 9 : 8) * (large ? LARGE_HANDLE / HANDLE : 1)) / viewport.k;
        children.push(
          createSvgElement(document, {
            tag: 'circle',
            attributes: {
              cx: bendpoint.at.x,
              cy: bendpoint.at.y,
              r: diameter / 2,
              fill: create || !primary ? '#ffffff' : '#000000',
              stroke: create ? (primary ? '#000000' : '#808080') : primary ? '#ffffff' : '#808080',
              'stroke-width': 1 / viewport.k,
              'data-bendpoint': bendpoint.kind,
            },
          }),
        );
      }
    }
    const plusId = connectHandleId();
    const centre =
      plusId === undefined ? undefined : connectHandlePosition(scene, plusId, viewport.k);
    shownPlus = plusId === undefined || centre === undefined ? undefined : { id: plusId, centre };
    if (plusId !== undefined && centre !== undefined) {
      // Drawn around its centre, which it moves to: it moves with its object as its marks do.
      const key = `${plusId} ${String(viewport.k)}`;
      if (plusMark?.key !== key) {
        const radius = CONNECT_HANDLE / 2 / viewport.k;
        const arm = radius / 2;
        plusMark = {
          key,
          node: createSvgElement(document, {
            tag: 'g',
            attributes: { 'data-connect-handle': plusId },
            children: [
              {
                tag: 'circle',
                attributes: {
                  cx: 0,
                  cy: 0,
                  r: radius,
                  fill: '#ffffff',
                  stroke: '#000000',
                  'stroke-width': 1 / viewport.k,
                },
              },
              {
                tag: 'path',
                attributes: {
                  d:
                    `M ${svgNumber(-arm)} 0 H ${svgNumber(arm)} ` +
                    `M 0 ${svgNumber(-arm)} V ${svgNumber(arm)}`,
                  fill: 'none',
                  stroke: '#000000',
                  'stroke-width': 1.5 / viewport.k,
                },
              },
            ],
          }),
        };
      }
      plusMark.node.setAttribute(
        'transform',
        `translate(${svgNumber(centre.x)} ${svgNumber(centre.y)})`,
      );
      children.push(plusMark.node);
    } else {
      plusMark = undefined;
    }
    objectMarks = marks;
    // The layer changes only when its marks do.
    const shown = selectionLayer.childNodes;
    if (shown.length !== children.length || children.some((node, index) => shown[index] !== node)) {
      selectionLayer.replaceChildren(...children);
    }
  };

  const render = () => {
    updateObjects(scene.objects);
    updateConnections(scene.connections);
    showSelection();
  };

  const showFeedback = () => {
    feedbackLayer.replaceChildren();
    const target =
      dropTarget?.id === undefined
        ? undefined
        : scene.objects.find((object) => object.id === dropTarget?.id);
    if (target !== undefined && canHold(target)) {
      // Archi's drop target: a blue line of 2 inside the container's bounds.
      feedbackLayer.appendChild(
        createSvgElement(document, {
          tag: 'rect',
          attributes: {
            x: target.bounds.x + 1,
            y: target.bounds.y + 1,
            width: Math.max(0, target.bounds.width - 2),
            height: Math.max(0, target.bounds.height - 2),
            fill: 'none',
            stroke: '#0000ff',
            'stroke-width': 2 / viewport.k,
            'data-drop-target': target.id,
          },
        }),
      );
    }
    for (const guide of guides) {
      feedbackLayer.appendChild(
        createSvgElement(document, {
          tag: 'line',
          attributes: {
            x1: guide.axis === 'x' ? guide.at : -GRID_REACH,
            y1: guide.axis === 'y' ? guide.at : -GRID_REACH,
            x2: guide.axis === 'x' ? guide.at : GRID_REACH,
            y2: guide.axis === 'y' ? guide.at : GRID_REACH,
            stroke: '#3399ff',
            'stroke-width': 1 / viewport.k,
            'data-guide': guide.axis,
          },
        }),
      );
    }
    if (creation !== undefined) {
      const rect = rectangleBetween(creation.origin, creation.pointer);
      if (rect.width > 0 || rect.height > 0) {
        feedbackLayer.appendChild(
          createSvgElement(document, {
            tag: 'rect',
            attributes: {
              x: rect.x,
              y: rect.y,
              width: rect.width,
              height: rect.height,
              fill: 'none',
              stroke: '#000000',
              'stroke-width': 1 / viewport.k,
              'stroke-dasharray': `${String(3 / viewport.k)} ${String(2 / viewport.k)}`,
              'data-creation': '',
            },
          }),
        );
      }
      return;
    }
    if (marquee !== undefined) {
      const rect = rectangleBetween(marquee.origin, marquee.pointer);
      feedbackLayer.appendChild(
        createSvgElement(document, {
          tag: 'rect',
          attributes: {
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
            fill: '#3399ff',
            'fill-opacity': 0.1,
            stroke: '#3399ff',
            'stroke-width': 1 / viewport.k,
            'stroke-dasharray': `${String(3 / viewport.k)} ${String(2 / viewport.k)}`,
            'data-marquee': '',
          },
        }),
      );
      return;
    }
    const active = connect ?? reconnect ?? (plus?.moved === true ? plus : undefined);
    if (active === undefined) {
      return;
    }
    const { gesture } = active;
    // The component where the connection may end shows Archi's highlight (ITargetFeedbackFigure):
    // an object a blue line of 2 inside its bounds, a connection its line in blue.
    const connectTarget =
      gesture.allowed && gesture.targetId !== undefined
        ? scene.objects.find((object) => object.id === gesture.targetId)
        : undefined;
    if (connectTarget !== undefined) {
      feedbackLayer.appendChild(
        createSvgElement(document, {
          tag: 'rect',
          attributes: {
            x: connectTarget.bounds.x + 1,
            y: connectTarget.bounds.y + 1,
            width: Math.max(0, connectTarget.bounds.width - 2),
            height: Math.max(0, connectTarget.bounds.height - 2),
            fill: 'none',
            stroke: '#0000ff',
            'stroke-width': 2 / viewport.k,
            'data-connect-target': connectTarget.id,
          },
        }),
      );
    }
    const targetConnection =
      gesture.allowed && connectTarget === undefined
        ? scene.connections.find((each) => each.id === gesture.targetId)
        : undefined;
    if (targetConnection !== undefined) {
      feedbackLayer.appendChild(
        createSvgElement(document, {
          tag: 'polyline',
          attributes: {
            points: targetConnection.points
              .map((point) => `${String(point.x)},${String(point.y)}`)
              .join(' '),
            fill: 'none',
            stroke: '#0000ff',
            'stroke-width': 2 / viewport.k,
            'data-connect-target': targetConnection.id,
          },
        }),
      );
    }
    // GEF's feedback: a line from the source to the pointer.
    feedbackLayer.appendChild(
      createSvgElement(document, {
        tag: 'line',
        attributes: {
          x1: gesture.from.x,
          y1: gesture.from.y,
          x2: gesture.pointer.x,
          y2: gesture.pointer.y,
          stroke: '#000000',
          'stroke-width': 1 / viewport.k,
          'data-connect-line': '',
        },
      }),
    );
  };

  /**
   * Ends drawing a connection where the pointer is, and reports it: at the component that takes it,
   * or for a tool that ends anywhere at the point; otherwise without a connection.
   */
  const endConnect = (client: Point, toggle: boolean) => {
    if (connect === undefined) {
      return;
    }
    const at = modelPoint(client);
    const over = connectTo(connect.gesture, scene, at, rules);
    connect = undefined;
    svg.style.cursor = '';
    showFeedback();
    const ended = { sourceId: over.sourceId, at, client, toggle };
    options.onConnect?.(
      over.allowed && over.targetId !== undefined
        ? { ...ended, targetId: over.targetId }
        : rules.endsAnywhere === true
          ? ended
          : undefined,
    );
  };

  /** Where a press on the background began, for a viewer, until it ends. */
  let backgroundPress: { x: number; y: number } | undefined;

  /** A point of the window from the top left of a rectangle on the screen. */
  const offsetIn = (client: Point, rect: DOMRect): Point => ({
    x: client.x - rect.left,
    y: client.y - rect.top,
  });
  /**
   * A point of the window in the coordinates of the area, which the view that is set transforms.
   * While a pinch shows its view, `stage` scales the SVG element on the screen, whose own units
   * stay those of the view that is set (#267).
   */
  const localOf = (client: Point): Point => {
    const { x, y } = offsetIn(client, svg.getBoundingClientRect());
    const scale = shown === undefined ? 1 : shown.k / viewport.k;
    // During a pinch the SVG element reaches the layer's margin beyond the host (#276).
    const margin = marginNow();
    return { x: x / scale - margin.x, y: y / scale - margin.y };
  };
  const modelPoint = (client: Point): Point => toModel(viewport, localOf(client));
  /** Whether a pointer is a finger or a pen, which the touch gestures are for. */
  const coarseOf = (event: PointerEvent) =>
    event.pointerType === 'touch' || event.pointerType === 'pen';
  /** Whether a press of this kind of pointer selects several (`TouchOptions.multiSelect`). */
  const selectsSeverally = (event: PointerEvent) =>
    coarseOf(event) && touchOptions.multiSelect === true && mode === 'select';
  /** Whether the large targets apply to a press of this kind of pointer. */
  const largeFor = (coarse: boolean) => coarse && touchOptions.largeTargets === true;
  /** How far a handle reaches, in model units, for a press of this kind of pointer. */
  const reachOf = (coarse: boolean) => (largeFor(coarse) ? LARGE_TARGET / 2 : HANDLE) / viewport.k;
  /** How far, in pixels, a drag of this kind of pointer moves before it starts. */
  const slopOf = (coarse: boolean, mouse: number) => (largeFor(coarse) ? TAP_TOLERANCE : mouse);
  /**
   * How far a connection's line reaches, in model units, for this kind of pointer: wider for a
   * finger or pen with large targets, else the engine's default.
   */
  const lineReachOf = (coarse: boolean) =>
    largeFor(coarse) ? Math.max(4, CONNECTION_REACH / viewport.k) : undefined;
  /** The object or connection under a point, with the reach of a finger or pen when it is one. */
  const targetFor = (client: Point, coarse: boolean): DiagramTarget | undefined => {
    const at = modelPoint(client);
    // Connections lie above the objects, so they are hit first.
    const connection = connectionAt(scene, at, lineReachOf(coarse));
    if (connection !== undefined) {
      return { id: connection.id, kind: 'connection' };
    }
    const object = objectAt(scene, at);
    return object === undefined ? undefined : { id: object.id, kind: 'object' };
  };
  const targetAt = (client: Point) => targetFor(client, false);

  /**
   * Takes a scene from outside into use: what the selection held that the scene lacks leaves it,
   * and the owner hears of both.
   */
  const takeScene = (nextScene: Scene) => {
    const start = performance.now();
    // Drawing a connection and moving its end go on over the new scene, from where their source
    // or their connection is now; they end, without a change, once it is gone.
    if (connect !== undefined) {
      const from = anchorOf(nextScene, connect.gesture.sourceId);
      if (from === undefined) {
        connect = undefined;
        svg.style.cursor = '';
        options.onConnect?.(undefined);
      } else {
        connect = { ...connect, gesture: { ...connect.gesture, from } };
      }
    }
    // A press on the connect handle goes on from where its source is now, and ends without a report
    // once the source is gone.
    if (plus !== undefined) {
      const from = anchorOf(nextScene, plus.gesture.sourceId);
      if (from === undefined) {
        plus = undefined;
        svg.style.cursor = '';
      } else {
        plus.gesture = { ...plus.gesture, from };
      }
    }
    if (reconnect !== undefined) {
      const { connectionId, end } = reconnect.handle;
      const moving = nextScene.connections.find((each) => each.id === connectionId && !each.hidden);
      const fixed = end === 'source' ? moving?.points.at(-1) : moving?.points[0];
      if (fixed === undefined) {
        reconnect = undefined;
        svg.style.cursor = '';
      } else {
        reconnect.gesture = { ...reconnect.gesture, from: fixed };
      }
    }
    scene = nextScene;
    render();
    showFeedback();
    changeSelection(keptSelection(scene, selected));
    measuredSince(UPDATE_MEASURE, start);
    options.onSceneShown?.(scene);
  };
  /**
   * The end of a gesture: a scene held during it is taken into use when the gesture changed
   * nothing, and dropped when it reported a change, since a newer scene follows its edit.
   */
  /** Whether a gesture that can change the scene is under way, as reported through `onGesture`. */
  let gestureUnderWay = false;
  const beginGesture = () => {
    if (!gestureUnderWay) {
      gestureUnderWay = true;
      options.onGesture?.(true);
    }
  };
  const gestureOver = () => {
    if (gestureUnderWay) {
      gestureUnderWay = false;
      options.onGesture?.(false);
    }
  };
  const endGesture = (changed: boolean) => {
    // Moves by the keys that have not rested yet still hold the scene: their own end
    // (`flushNudge`) takes or drops it and reports the end, so `onGesture` stays true exactly
    // while `update` holds a scene, also after a cancel, a freeze, or a change of mode (#448).
    if (nudgeBase !== undefined) {
      return;
    }
    const held = heldScene;
    heldScene = undefined;
    if (held !== undefined && !changed) {
      takeScene(held);
    }
    gestureOver();
  };

  const changeSelection = (next: Selection) => {
    if (sameSelection(selected, next)) {
      return;
    }
    selected = next;
    showSelection();
    options.onSelectionChange?.(selected);
  };

  /** Reports the moves by the keys so far, as one change. */
  const flushNudge = () => {
    if (nudgeTimer !== undefined) {
      clearTimeout(nudgeTimer);
      nudgeTimer = undefined;
    }
    if (nudgeBase !== undefined) {
      const base = nudgeBase;
      nudgeBase = undefined;
      if (base !== scene) {
        options.onChange?.(scene, base);
      }
      endGesture(base !== scene);
    }
  };

  // Pan on the background: for a viewer with a drag, else with the space bar held or the middle
  // button; the wheel zooms. Objects, connections, and the marquee take their own gestures.
  const zoomBehaviour = zoom<SVGSVGElement, unknown>()
    .scaleExtent([MIN_SCALE, MAX_SCALE])
    // The area is the host's, which the SVG fills.
    .extent(() => [
      [0, 0],
      [host.clientWidth, host.clientHeight],
    ])
    .filter((event: Event) => {
      if (event.type === 'wheel') {
        return true;
      }
      if (!(event instanceof MouseEvent)) {
        return false;
      }
      if (event.button === 1) {
        return !viewer();
      }
      if (event.button !== 0) {
        return false;
      }
      if (!viewer() && !spaceDown) {
        return false;
      }
      return targetAt({ x: event.clientX, y: event.clientY }) === undefined;
    })
    .on('zoom', (event: D3ZoomEvent<SVGSVGElement, unknown>) => {
      // A view that is set ends the transform by which a pinch showed one; the layer stays while
      // the pinch lasts (#267).
      if (shown !== undefined) {
        unshow();
      }
      const scaled = event.transform.k !== viewport.k;
      viewport = { x: event.transform.x, y: event.transform.y, k: event.transform.k };
      root.setAttribute('transform', event.transform.toString());
      if (scaled) {
        showSelection();
      }
      showGrid();
      report(viewport);
    });
  const selection = select(svg);
  selection.call(zoomBehaviour);
  // d3's zoom also zooms in on a double click that its filter lets through, as a viewer's on the
  // background and anyone's with the space bar held: a default of the library that no gesture of
  // the diagram asks for. A double click is the diagram's own (`onDoubleClick`), and never zooms
  // (#300).
  selection.on('dblclick.zoom', null);
  const setViewport = (next: Viewport) => {
    zoomBehaviour.transform(selection, zoomIdentity.translate(next.x, next.y).scale(next.k));
  };
  /** Sets the view that a pinch shows, once: the drawing is laid out again for it (#267). */
  const settleShown = () => {
    if (shown !== undefined) {
      setViewport(shown);
    }
  };
  /**
   * Shows a pinch's view by a transform of the diagram's element from the view that is set, so
   * that the browser moves and scales the drawing as it was painted, without laying it out again
   * (#267). The element is a layer of its own meanwhile, which the browser moves without painting
   * it again. The host follows the view (`viewport()`, `onViewport`); the view is set once the
   * fingers rest, when the pinch catches up while they move (`pinchTo`, #274), or when it ends.
   */
  const showViewport = (next: Viewport, between: Point, area: DOMRect) => {
    if (shown === undefined) {
      shownSince = performance.now();
    }
    shown = next;
    const scale = next.k / viewport.k;
    if (layer === undefined) {
      // The area's size from the pinch's start: a read of the host here would lay it out.
      const width = Math.round(area.width);
      const height = Math.round(area.height);
      const overflow = host.style.overflow;
      // A larger drawing stays within the diagram's place, over nothing beside it.
      host.style.overflow = 'hidden';
      const margin = drawBeyond(width, height);
      layer = { overflow, margin };
      showGrid();
      stage.style.willChange = 'transform';
      stage.style.transformOrigin = '0 0';
    }
    stage.style.transform = `translate(${String(next.x - scale * viewport.x)}px, ${String(next.y - scale * viewport.y)}px) scale(${String(scale)})`;
    if (rest === undefined || beyondRest(rest.from, next, between)) {
      if (rest !== undefined) {
        clearTimeout(rest.timer);
      }
      rest = {
        from: next,
        timer: setTimeout(() => {
          rest = undefined;
          settleShown();
        }, PINCH_SETTLE_MS),
      };
    }
    report(next);
  };
  /** Ends a pinch: the view that it showed is set, and the layer ends. */
  const endPinch = () => {
    pinch = undefined;
    settleShown();
    unlayer();
  };

  const capture = (event: PointerEvent) => {
    event.preventDefault();
    try {
      svg.setPointerCapture(event.pointerId);
    } catch {
      // The pointer is no longer active (or the event is synthetic); the gesture still works
      // while the pointer stays over the diagram.
    }
  };

  const clearLongPress = () => {
    if (longPress !== undefined) {
      clearTimeout(longPress.timer);
      longPress = undefined;
    }
  };
  /** Waits for a long press of a finger or pen, which ends what its press began. */
  const awaitLongPress = (pointerId: number, client: Point) => {
    clearLongPress();
    if (touchOptions.onLongPress === undefined || mode !== 'select') {
      return;
    }
    const timer = setTimeout(() => {
      longPress = undefined;
      // Options without a long press, set since the press, leave the gesture as it is.
      const report = touchOptions.onLongPress;
      if (report === undefined) {
        return;
      }
      const target = targetFor(client, true);
      cancelGesture();
      longPressed = pointerId;
      lastTap = undefined;
      report({ target, at: modelPoint(client), client });
    }, LONG_PRESS_MS);
    longPress = { pointerId, press: client, timer };
  };
  /**
   * The connect handle as drawn at a point, with the reach of the pointer, and how far the point
   * lies from its centre. What is drawn decides, so that rules that changed since the last redraw
   * do not leave a drawn handle deaf or an undrawn one live.
   */
  const connectHandleAt = (
    at: Point,
    coarse: boolean,
  ): { readonly id: string; readonly distance: number } | undefined => {
    if (shownPlus === undefined || frozen || mode !== 'select') {
      return undefined;
    }
    const distance = Math.hypot(at.x - shownPlus.centre.x, at.y - shownPlus.centre.y);
    const reach = (largeFor(coarse) ? LARGE_TARGET : CONNECT_HANDLE) / 2 / viewport.k;
    return distance <= reach ? { id: shownPlus.id, distance } : undefined;
  };
  /**
   * The handles of the selection at a point, with the reach of the pointer, and which of them a
   * press takes: where their reaches overlap, as a finger's do, the nearest; between equally near
   * ones, an end before a bendpoint before a resize handle. The hover cursor and the press agree.
   */
  const handlesAt = (at: Point, coarse: boolean) => {
    const reach = reachOf(coarse);
    const reachedEnd =
      editable && options.onReconnect !== undefined
        ? endHandleAt(scene, selected, at, reach)
        : undefined;
    // Inside the object that an end of a selected connection meets, its handle reaches as far as
    // a mouse's, as an object's own handles do, so that the object stays to drag.
    const endConnection = scene.connections.find((each) => each.id === reachedEnd?.connectionId);
    const endObject = scene.objects.find(
      (each) =>
        each.id ===
        (reachedEnd?.end === 'source' ? endConnection?.sourceId : endConnection?.targetId),
    );
    const insideEnd =
      endObject !== undefined &&
      at.x > endObject.bounds.x &&
      at.x < endObject.bounds.x + endObject.bounds.width &&
      at.y > endObject.bounds.y &&
      at.y < endObject.bounds.y + endObject.bounds.height;
    const endHandle =
      reachedEnd !== undefined &&
      insideEnd &&
      Math.max(Math.abs(at.x - reachedEnd.at.x), Math.abs(at.y - reachedEnd.at.y)) >
        HANDLE / viewport.k
        ? undefined
        : reachedEnd;
    const bendpointHandle = editable ? bendpointHandleAt(scene, selected, at, reach) : undefined;
    // Inside an object, its handles reach as far as a mouse's, so that it stays to drag.
    const handle = editable
      ? handleAt(scene, selected, at, reach, shows, HANDLE / viewport.k)
      : undefined;
    const resized = scene.objects.find((each) => each.id === handle?.id);
    const handleCentre =
      handle === undefined || resized === undefined
        ? undefined
        : handlePositions(resized.bounds)[RESIZE_DIRECTIONS.indexOf(handle.direction)];
    const distanceTo = (point: Point | undefined) =>
      point === undefined ? Infinity : Math.hypot(at.x - point.x, at.y - point.y);
    const nearestHandle = (
      [
        { kind: 'end', distance: distanceTo(endHandle?.at) },
        { kind: 'bend', distance: distanceTo(bendpointHandle?.at) },
        { kind: 'resize', distance: distanceTo(handleCentre) },
      ] as const
    ).reduce((best, each) => (each.distance < best.distance ? each : best));
    return { endHandle, bendpointHandle, handle, nearest: nearestHandle };
  };
  /** Starts moving the view with a finger or pen; a tap selects what lay under it. */
  const startPan = (event: PointerEvent, client: Point, target: DiagramTarget | undefined) => {
    pan = { pointerId: event.pointerId, press: client, viewport, target, moved: false };
    capture(event);
  };

  /** Undoes what the first finger's press selected, when a pinch takes its place. */
  const undoFirstTouch = () => {
    const first = firstTouch;
    firstTouch = undefined;
    if (first === undefined) {
      return;
    }
    if (!viewer()) {
      changeSelection(keptSelection(scene, first.before));
    } else if (first.reported) {
      const id = first.before.primary;
      const kind = scene.objects.some((each) => each.id === id)
        ? 'object'
        : scene.connections.some((each) => each.id === id)
          ? 'connection'
          : undefined;
      options.onSelect?.(id === undefined || kind === undefined ? undefined : { id, kind });
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    handleMoves();
    const client = { x: event.clientX, y: event.clientY };
    if (longPressed === event.pointerId) {
      // A new press of a pointer whose long press was reported: its old gesture is over.
      longPressed = undefined;
    }
    if (event.pointerType === 'touch') {
      touches.set(event.pointerId, client);
      // Every finger's release comes to the diagram, also of a press that starts nothing, so that
      // `touches` never keeps a lifted finger.
      try {
        svg.setPointerCapture(event.pointerId);
      } catch {
        // The pointer is no longer active, or the event is synthetic.
      }
      if (touchOptions.pinch === true && touches.size >= 2) {
        // A second finger ends what the first began; the first two pinch until both are lifted.
        capture(event);
        if (pinch === undefined) {
          cancelGesture();
          undoFirstTouch();
          longPressed = undefined;
          const [first, second] = [...touches.entries()];
          // The diagram's place for the whole pinch: its element is transformed while it lasts.
          const rect = svg.getBoundingClientRect();
          if (first !== undefined && second !== undefined) {
            pinch = {
              a: first[0],
              b: second[0],
              start: { viewport, a: offsetIn(first[1], rect), b: offsetIn(second[1], rect) },
              place: rect,
            };
          }
        }
        touchSpent = true;
        return;
      }
      if (touchSpent) {
        return;
      }
      firstTouch = touches.size === 1 ? { before: selected, reported: false } : undefined;
    }
    lastPointerType = event.pointerType;
    backgroundPress = undefined;
    pendingPress = undefined;
    if (event.button !== 0 || (spaceDown && !viewer())) {
      return;
    }
    const coarse = coarseOf(event);
    if (coarse) {
      press = { pointerId: event.pointerId, client };
      awaitLongPress(event.pointerId, client);
    }
    const at = modelPoint(client);
    const target = targetFor(client, coarse);
    const panning = coarse && touchOptions.panOnDrag === true && mode === 'select';
    // Selecting several: taps add and take out, and the background draws a marquee that adds.
    const severally = selectsSeverally(event);
    if (viewer()) {
      if (panning) {
        startPan(event, client, target);
        return;
      }
      // A press selects an object or connection at once, as GEF's selection tool does. A press on
      // the background starts a pan, so it selects nothing only once it ends where it began.
      if (target !== undefined) {
        if (firstTouch !== undefined) {
          firstTouch.reported = true;
        }
        options.onSelect?.(target);
      } else {
        backgroundPress = client;
      }
      return;
    }
    flushNudge();
    if (frozen) {
      if (panning) {
        startPan(event, client, target);
        return;
      }
      // A press selects, as in read-only mode; nothing else starts.
      if (target !== undefined) {
        changeSelection(pressSelection(selected, target.id, modifiersOf(event)));
      }
      return;
    }
    if (mode === 'create') {
      // GEF's CreationTool locks the target under the press; the place snaps to the grid.
      const snappedAt = gridSettings.snap
        ? {
            x: Math.round(at.x / gridSettings.size) * gridSettings.size,
            y: Math.round(at.y / gridSettings.size) * gridSettings.size,
          }
        : { x: Math.round(at.x), y: Math.round(at.y) };
      creation = {
        origin: snappedAt,
        containerId: containerAt(scene, at, new Set()),
        pointer: snappedAt,
      };
      capture(event);
      return;
    }
    if (mode === 'connect') {
      capture(event);
      if (connect !== undefined) {
        // The second click of click and click.
        endConnect(client, event.ctrlKey || event.metaKey);
        return;
      }
      const gesture = startConnect(scene, at, rules);
      if (gesture !== undefined) {
        connect = { gesture, press: client, released: false };
        showFeedback();
      }
      return;
    }
    const { endHandle, bendpointHandle, handle, nearest: nearestHandle } = handlesAt(at, coarse);
    // The connect handle of the selected component, its tap or its drag, unless a handle of the
    // selection lies nearer to the press.
    const plusHit = connectHandleAt(at, coarse);
    const nearer = plusHit !== undefined && nearestHandle.distance < plusHit.distance;
    const plusFrom = plusHit === undefined || nearer ? undefined : anchorOf(scene, plusHit.id);
    if (plusHit !== undefined && plusFrom !== undefined) {
      plus = {
        press: client,
        slop: slopOf(coarse, CLICK_TOLERANCE),
        lineReach: lineReachOf(coarse),
        gesture: { sourceId: plusHit.id, from: plusFrom, pointer: at, allowed: false },
        moved: false,
      };
      capture(event);
      return;
    }
    // An end handle of a selected connection moves that end (reconnect).
    if (endHandle !== undefined && nearestHandle.kind === 'end') {
      const connection = scene.connections.find((each) => each.id === endHandle.connectionId);
      const fixed = endHandle.end === 'source' ? connection?.points.at(-1) : connection?.points[0];
      if (fixed !== undefined) {
        reconnect = {
          handle: endHandle,
          press: client,
          slop: slopOf(coarse, CLICK_TOLERANCE),
          lineReach: lineReachOf(coarse),
          gesture: { sourceId: endHandle.connectionId, from: fixed, pointer: at, allowed: false },
          moved: false,
        };
        capture(event);
        return;
      }
    }
    // A bendpoint handle of a selected connection adds or moves a bendpoint.
    const bent = scene.connections.find((each) => each.id === bendpointHandle?.connectionId);
    if (bendpointHandle !== undefined && bent !== undefined && nearestHandle.kind === 'bend') {
      bend = {
        handle: bendpointHandle,
        press: client,
        slop: slopOf(coarse, CLICK_TOLERANCE),
        base: scene,
        original: bent.bendpoints,
        moved: false,
      };
      beginGesture();
      capture(event);
      return;
    }
    // A handle of a selected object resizes it.
    if (handle !== undefined) {
      const object = scene.objects.find((each) => each.id === handle.id);
      if (object !== undefined) {
        resize = {
          id: handle.id,
          direction: handle.direction,
          origin: at,
          base: scene,
          bounds: object.bounds,
          press: client,
          slop: slopOf(coarse, 0),
          started: false,
          changed: false,
        };
        beginGesture();
        capture(event);
        return;
      }
    }
    // A finger or pen moves the view from what is not selected, and from the background unless
    // it selects several.
    if (panning && (target === undefined ? !severally : !selected.ids.includes(target.id))) {
      startPan(event, client, target);
      return;
    }
    if (target === undefined) {
      marquee = {
        origin: at,
        pointer: at,
        modifiers: severally ? { extend: true } : modifiersOf(event),
      };
      capture(event);
      showFeedback();
      return;
    }
    const modifiers = modifiersOf(event);
    const plain = modifiers.toggle !== true && modifiers.extend !== true;
    const wasSelected = selected.ids.includes(target.id);
    if (plain && wasSelected) {
      // The selection stays for a drag of all of it; a click alone selects this one (GEF's
      // SelectEditPartTracker selects on the release), or takes it out when selecting several.
      pendingPress = target.id;
      changeSelection({ ids: selected.ids, primary: target.id });
    } else {
      changeSelection(
        pressSelection(selected, target.id, severally ? { toggle: true } : modifiers),
      );
    }
    if (plain && target.kind === 'object' && editable && (wasSelected || !severally)) {
      drag = {
        ids: topLevelIds(scene, selected.ids),
        origin: at,
        base: scene,
        press: client,
        slop: slopOf(coarse, 0),
        moved: false,
      };
      beginGesture();
      capture(event);
    }
  };
  /**
   * Whether a gesture that waits for its pointer to move beyond its slop has started: it has when
   * it started before, or now that the pointer moved beyond it. From then on, it is no long press
   * and its release no tap.
   */
  /**
   * Whether a gesture has started: it moved beyond its slop, at this move or an earlier one.
   * `onPointerMove` made such a gesture no long press and no tap as the move came.
   */
  const starts = (gesture: Slopped, started: boolean, client: Point) =>
    started || gesture.went === true || beyond(gesture.press, client, gesture.slop);
  /**
   * Where a drag takes its objects for the pointer at a model point: the move snapped to the grid
   * or the guides, the container under the pointer, and the move kept within the objects' own
   * container when they do not leave it.
   */
  const dragMove = (
    gesture: NonNullable<typeof drag>,
    at: Point,
  ): {
    readonly dx: number;
    readonly dy: number;
    readonly guides: readonly Guide[];
    readonly target: string | undefined;
    readonly leaving: boolean;
  } => {
    const first = gesture.base.objects.find((each) => each.id === gesture.ids[0]);
    if (gesture.fixed === undefined) {
      const moving = withNested(gesture.base, gesture.ids);
      gesture.fixed = {
        moving,
        parents: new Map(gesture.base.objects.map((object) => [object.id, object.parentId])),
        others: gesture.base.objects
          .filter((object) => !moving.has(object.id))
          .map((object) => object.bounds),
      };
    }
    const { fixed } = gesture;
    let dx = at.x - gesture.origin.x;
    let dy = at.y - gesture.origin.y;
    let shownGuides: readonly Guide[] = [];
    if (first !== undefined) {
      if (gridSettings.snap) {
        ({ dx, dy } = gridMove(first.bounds, dx, dy, gridSettings.size));
      } else if (gridSettings.guides) {
        const snappedMove = guideMove(
          first.bounds,
          dx,
          dy,
          fixed.others,
          GUIDE_THRESHOLD / viewport.k,
        );
        ({ dx, dy } = snappedMove);
        shownGuides = snappedMove.guides;
      }
    }
    // The container under the pointer takes the drop (ContainerHighlightEditPolicy shows it);
    // an object leaves its own container only for another one.
    const target = containerAt(gesture.base, at, fixed.moving);
    const leaving = gesture.ids.some((id) => fixed.parents.get(id) !== target);
    if (!leaving) {
      ({ dx, dy } = limitedMove(gesture.base, gesture.ids, dx, dy));
    }
    return { dx, dy, guides: shownGuides, target, leaving };
  };
  /**
   * Whether the drawing with its margin covers the whole area under the view that a pinch would
   * show by the transform: its scale and its move together, as the fingers both spread and move
   * (#276). The margin is the layer's, or the one it would make.
   */
  const covers = (next: Viewport, area: DOMRect) => {
    const width = Math.round(area.width);
    const height = Math.round(area.height);
    const margin = layer?.margin ?? {
      x: Math.round(width * PINCH_MARGIN),
      y: Math.round(height * PINCH_MARGIN),
    };
    const scale = next.k / viewport.k;
    const x = next.x - scale * viewport.x;
    const y = next.y - scale * viewport.y;
    return (
      x - scale * margin.x <= 0 &&
      y - scale * margin.y <= 0 &&
      x + scale * (width + margin.x) >= width &&
      y + scale * (height + margin.y) >= height
    );
  };
  /** Where a finger on the diagram went. */
  const noteTouch = (event: PointerEvent) => {
    if (event.pointerType === 'touch' && touches.has(event.pointerId)) {
      touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
  };
  /**
   * The moves of a pinch's frame together (#267): the fingers go where they went, and the view
   * changes once, from both. A large view shows it by a transform until the fingers rest or lift,
   * or until `PINCH_REFRESH_MS` have passed since it was last set (#274); a smaller one is set at
   * once (#271). The diagram's place is the one of the pinch's start: a
   * read of it in the frame would lay out the drawing, and the transform moves it.
   */
  const pinchTo = (moves: readonly PointerEvent[], gesture: NonNullable<typeof pinch>) => {
    for (const move of moves) {
      noteTouch(move);
    }
    const a = touches.get(gesture.a);
    const b = touches.get(gesture.b);
    if (a !== undefined && b !== undefined) {
      const localA = offsetIn(a, gesture.place);
      const localB = offsetIn(b, gesture.place);
      const next = pinchViewport(gesture.start, localA, localB);
      const between = { x: (localA.x + localB.x) / 2, y: (localA.y + localB.y) / 2 };
      if (scene.objects.length < PINCH_TRANSFORM_FROM) {
        // A smaller view is set in every frame, as sharp as the drawing, within a frame (#271).
        setViewport(next);
      } else if (shown === undefined && !beyondRest(viewport, next, between)) {
        // Fingers at rest after the view was set, whose jitter moves nothing: nothing to show, and
        // no wait to start again (#274).
      } else if (
        (shown !== undefined && performance.now() - shownSince >= PINCH_REFRESH_MS) ||
        !covers(next, gesture.place)
      ) {
        // A pinch that goes on catches up, and so does one whose view the drawing with its margin
        // no longer covers, as it zooms out or moves (#276): its view is set in this frame, and
        // shown by the transform again from the next (#274).
        setViewport(next);
      } else {
        showViewport(next, between, gesture.place);
      }
    }
  };
  /** One pointer move, as the frame that takes the moves handles it; a pinch's take `pinchTo`. */
  const handleMove = (event: PointerEvent) => {
    const client = { x: event.clientX, y: event.clientY };
    noteTouch(event);
    if ((touchSpent && event.pointerType === 'touch') || longPressed === event.pointerId) {
      return;
    }
    // A pointer that went beyond a tap is no tap and no long press: `onPointerMove` noted it.
    if (pan?.pointerId === event.pointerId) {
      if (!pan.moved && withinTap(pan.press, client)) {
        return;
      }
      pan.moved = true;
      setViewport({
        x: pan.viewport.x + client.x - pan.press.x,
        y: pan.viewport.y + client.y - pan.press.y,
        k: pan.viewport.k,
      });
      return;
    }
    const at = modelPoint(client);
    if (plus !== undefined) {
      if (!starts(plus, plus.moved, client)) {
        return;
      }
      plus.moved = true;
      plus.gesture = connectTo(plus.gesture, scene, at, rules, plus.lineReach);
      svg.style.cursor = plus.gesture.allowed ? 'crosshair' : '';
      showFeedback();
      return;
    }
    if (reconnect !== undefined) {
      if (!starts(reconnect, reconnect.moved, client)) {
        return;
      }
      reconnect.moved = true;
      const { connectionId, end } = reconnect.handle;
      // Not to the connection itself: what lies under it.
      const over = componentAt(
        { ...scene, connections: scene.connections.filter((each) => each.id !== connectionId) },
        at,
        reconnect.lineReach,
      );
      const allowed =
        over !== undefined && (options.canReconnect?.(connectionId, end, over) ?? false);
      reconnect.gesture = {
        sourceId: reconnect.gesture.sourceId,
        from: reconnect.gesture.from,
        pointer: at,
        ...(over === undefined ? {} : { targetId: over }),
        allowed,
      };
      svg.style.cursor = allowed ? 'crosshair' : 'not-allowed';
      showFeedback();
      return;
    }
    if (bend !== undefined) {
      if (!starts(bend, bend.moved, client)) {
        return;
      }
      bend.moved = true;
      const point = gridSettings.snap && !event.altKey ? snappedPoint(at, gridSettings.size) : at;
      const connection = bend.base.connections.find(
        (each) => each.id === bend?.handle.connectionId,
      );
      const references =
        connection === undefined ? undefined : endReferences(bend.base, connection);
      if (connection === undefined || references === undefined) {
        return;
      }
      const { index, kind } = bend.handle;
      const bendpoints = [...bend.original];
      const moved = bendpointFrom(references.from, references.to, point);
      if (kind === 'create') {
        bendpoints.splice(index, 0, moved);
      } else {
        const before = connection.points[index];
        const after = connection.points[index + 2];
        const straight =
          before !== undefined &&
          after !== undefined &&
          straightens(before, after, point, STRAIGHT_TOLERANCE / viewport.k);
        bendpoints.splice(index, 1, ...(straight ? [] : [moved]));
      }
      scene = withBendpoints(bend.base, connection.id, bendpoints);
      render();
      return;
    }
    if (
      drag === undefined &&
      resize === undefined &&
      connect === undefined &&
      marquee === undefined &&
      creation === undefined
    ) {
      if (editable && mode === 'connect') {
        // GEF's disabled cursor where no connection can start.
        const over = componentAt(scene, at);
        svg.style.cursor = over !== undefined && rules.canStart(over) ? 'crosshair' : 'not-allowed';
      } else if (editable && mode !== 'create') {
        // The handle that a press here would take shows its cursor.
        const { handle, nearest } = handlesAt(at, false);
        svg.style.cursor =
          nearest.kind === 'bend' && nearest.distance !== Infinity
            ? 'move'
            : nearest.kind === 'resize' && handle !== undefined
              ? CURSORS[handle.direction]
              : spaceDown
                ? 'grab'
                : '';
      }
      return;
    }
    if (creation !== undefined) {
      const pointer = gridSettings.snap
        ? {
            x: Math.round(at.x / gridSettings.size) * gridSettings.size,
            y: Math.round(at.y / gridSettings.size) * gridSettings.size,
          }
        : { x: Math.round(at.x), y: Math.round(at.y) };
      creation.pointer = pointer;
      showFeedback();
    } else if (marquee !== undefined) {
      marquee = { ...marquee, pointer: at };
      showFeedback();
    } else if (drag !== undefined) {
      if (!starts(drag, drag.moved, client)) {
        return;
      }
      const move = dragMove(drag, at);
      const { dx, dy } = move;
      guides = move.guides;
      dropTarget = { id: move.target, changed: move.leaving };
      if (dx !== 0 || dy !== 0) {
        pendingPress = undefined;
        drag.moved = true;
      }
      // The same place as the scene shown builds no new scene (performance plan, E2); the
      // container under the pointer and its feedback follow the pointer itself.
      // A scene that something else changed since is built again; the keys no longer can during
      // a drag (#477), so this only guards.
      const rounded = { dx: Math.round(dx), dy: Math.round(dy) };
      if (
        drag.shown?.dx !== rounded.dx ||
        drag.shown.dy !== rounded.dy ||
        drag.shown.scene !== scene
      ) {
        scene = moveSelection(drag.base, drag.ids, rounded.dx, rounded.dy);
        drag.shown = { ...rounded, scene };
        render();
      }
      showFeedback();
    } else if (resize !== undefined) {
      if (!starts(resize, resize.started, client)) {
        return;
      }
      resize.started = true;
      let bounds = resizedBounds(
        resize.bounds,
        resize.direction,
        at.x - resize.origin.x,
        at.y - resize.origin.y,
      );
      if (gridSettings.snap) {
        bounds = gridResize(bounds, resize.direction, gridSettings.size);
      }
      bounds = withinContainer(resize.base, resize.id, bounds);
      resize.changed =
        bounds.x !== resize.bounds.x ||
        bounds.y !== resize.bounds.y ||
        bounds.width !== resize.bounds.width ||
        bounds.height !== resize.bounds.height;
      scene = resizeObject(resize.base, resize.id, bounds);
      render();
    } else if (connect !== undefined) {
      connect = { ...connect, gesture: connectTo(connect.gesture, scene, at, rules) };
      svg.style.cursor =
        connect.gesture.allowed || rules.endsAnywhere === true ? 'crosshair' : 'not-allowed';
      showFeedback();
    }
  };
  /**
   * The pointer moves not handled yet, the last one of each pointer (performance plan, E1): a
   * pointer reports more moves than the screen shows frames, so the moves are taken together and
   * handled once per frame. Every other event of the pointer, the wheel, and the keys, and every
   * call of the host that changes the diagram, handles them first, so that a release ends a
   * gesture where its last move took it, and a zoom comes after the moves made before it. The work of a frame is timed in the
   * browser's performance timeline (`MOVES_MEASURE`).
   */
  const waitingMoves = new Map<number, PointerEvent>();
  let movesFrame: number | undefined;
  /** Runs a step of a frame; one that fails ends its gesture, and is reported after it. */
  const guarded = (step: () => void) => {
    try {
      step();
    } catch (error) {
      // A move that fails, half done, ends its gesture without its result, as a cancel does,
      // and is reported as an uncaught error after the event or call that took it, which still
      // runs.
      cancelGesture();
      setTimeout(() => {
        throw error;
      });
    }
  };
  /**
   * A drag whose objects have not moved yet is no click once one of its moves would have moved
   * them, also a move that a later one took the place of before the frame, when the pointer came
   * back: the farthest of those is weighed as it would have been in a frame of its own.
   */
  const weighPassed = (gesture: NonNullable<typeof drag>, client: Point) => {
    if (
      gesture.moved ||
      !(gesture.wentBefore === true || beyond(gesture.press, client, gesture.slop))
    ) {
      return;
    }
    const { dx, dy } = dragMove(gesture, modelPoint(client));
    if (dx !== 0 || dy !== 0) {
      pendingPress = undefined;
      gesture.moved = true;
    }
  };
  const handleMoves = () => {
    if (movesFrame !== undefined) {
      const asked = movesFrame;
      movesFrame = undefined;
      cancelAnimationFrame(asked);
    }
    const passed = drag?.passed;
    if (drag !== undefined) {
      drag.passed = undefined;
    }
    if (waitingMoves.size === 0 && passed === undefined) {
      return;
    }
    const moves = [...waitingMoves.values()];
    waitingMoves.clear();
    const start = performance.now();
    const gesture = drag;
    if (gesture !== undefined && passed !== undefined) {
      guarded(() => {
        weighPassed(gesture, passed);
      });
    }
    const pinched = pinch;
    if (pinched !== undefined) {
      guarded(() => {
        pinchTo(moves, pinched);
      });
    } else {
      for (const move of moves) {
        guarded(() => {
          handleMove(move);
        });
      }
    }
    if (drag !== undefined) {
      drag.wentBefore = drag.went === true;
    }
    measuredSince(MOVES_MEASURE, start);
  };
  const onPointerMove = (event: PointerEvent) => {
    // What a gesture takes from the way that a pointer went, rather than from where it is when the
    // frame comes, is noted at every move: a pointer that went beyond a tap is no tap, wherever it
    // is released, whatever it began, and no long press, and it moves the view; beyond a gesture's
    // slop, the gesture starts.
    if (
      pinch === undefined &&
      !(touchSpent && event.pointerType === 'touch') &&
      longPressed !== event.pointerId
    ) {
      const client = { x: event.clientX, y: event.clientY };
      if (press?.pointerId === event.pointerId && !withinTap(press.client, client)) {
        press = undefined;
      }
      if (longPress?.pointerId === event.pointerId && !withinTap(longPress.press, client)) {
        clearLongPress();
      }
      if (pan?.pointerId === event.pointerId && !withinTap(pan.press, client)) {
        pan.moved = true;
      }
      for (const gesture of [drag, resize, bend, reconnect, plus]) {
        if (gesture !== undefined && beyond(gesture.press, client, gesture.slop)) {
          // A gesture that moved is no long press and no tap, as `starts` says at its frame.
          gesture.went = true;
          clearLongPress();
          press = undefined;
        }
      }
    }
    // The last move of a pointer comes last, after the other pointers' moves.
    const earlier = waitingMoves.get(event.pointerId);
    const gesture = drag;
    if (earlier !== undefined && gesture?.moved === false) {
      const point = { x: earlier.clientX, y: earlier.clientY };
      const from = (at: Point) => Math.hypot(at.x - gesture.press.x, at.y - gesture.press.y);
      if (gesture.passed === undefined || from(point) > from(gesture.passed)) {
        gesture.passed = point;
      }
    }
    waitingMoves.delete(event.pointerId);
    waitingMoves.set(event.pointerId, event);
    if (movesFrame === undefined) {
      // A frame that runs at once, as a test's may, has handled the moves before this returns.
      const request = { ran: false };
      const asked = requestAnimationFrame(() => {
        request.ran = true;
        movesFrame = undefined;
        handleMoves();
      });
      movesFrame = request.ran ? undefined : asked;
    }
  };
  /** Ends a gesture without its result: a dragged object goes back to where it was. */
  const cancelGesture = () => {
    backgroundPress = undefined;
    pendingPress = undefined;
    clearLongPress();
    press = undefined;
    pan = undefined;
    if (pinch !== undefined) {
      // The view stays where the pinch took it; the fingers start nothing until they are lifted.
      endPinch();
      touchSpent = touches.size > 0;
    }
    if (plus !== undefined) {
      plus = undefined;
      svg.style.cursor = '';
    }
    guides = [];
    dropTarget = undefined;
    creation = undefined;
    if (drag !== undefined) {
      scene = drag.base;
      drag = undefined;
      render();
    }
    if (resize !== undefined) {
      scene = resize.base;
      resize = undefined;
      render();
    }
    if (bend !== undefined) {
      scene = bend.base;
      bend = undefined;
      render();
    }
    if (reconnect !== undefined) {
      reconnect = undefined;
      svg.style.cursor = '';
    }
    if (connect !== undefined || marquee !== undefined) {
      connect = undefined;
      marquee = undefined;
      svg.style.cursor = '';
    }
    showFeedback();
    endGesture(false);
  };
  /** Notes a tap of a finger or pen, and reports the second of a double tap. */
  const noteTap = (client: Point) => {
    if (touchOptions.onDoubleTap === undefined || mode !== 'select') {
      return;
    }
    const tap = { time: Date.now(), at: client };
    if (isDoubleTap(lastTap, tap)) {
      lastTap = undefined;
      touchOptions.onDoubleTap({ target: targetFor(client, true), at: modelPoint(client), client });
    } else {
      lastTap = tap;
    }
  };
  // The browser releases the pointer capture by itself after pointerup and pointercancel.
  const onPointerUp = (event: PointerEvent) => {
    // The last moves first: the release ends the gesture where they took it.
    handleMoves();
    const client = { x: event.clientX, y: event.clientY };
    if (event.pointerType === 'touch') {
      touches.delete(event.pointerId);
    }
    if (pinch !== undefined && (event.pointerId === pinch.a || event.pointerId === pinch.b)) {
      endPinch();
    }
    if (touches.size === 0) {
      firstTouch = undefined;
    }
    const wasLongPressed = longPressed === event.pointerId;
    if (wasLongPressed) {
      longPressed = undefined;
    }
    if (touchSpent && event.pointerType === 'touch') {
      touchSpent = touches.size > 0;
      return;
    }
    if (longPress?.pointerId === event.pointerId) {
      clearLongPress();
    }
    if (wasLongPressed) {
      press = undefined;
      return;
    }
    const tapped =
      press?.pointerId === event.pointerId && withinTap(press.client, client) && plus === undefined;
    if (press?.pointerId === event.pointerId) {
      press = undefined;
    }
    release(event);
    if (tapped) {
      noteTap(client);
    }
  };
  /** The end of what a press began. */
  const release = (event: PointerEvent) => {
    if (pan?.pointerId === event.pointerId) {
      const { moved, target } = pan;
      pan = undefined;
      if (!moved) {
        // What lay under the press may have left the scene since: the tap is then one on the
        // background.
        const tapped = [...scene.objects, ...scene.connections].some(
          (each) => each.id === target?.id,
        )
          ? target
          : undefined;
        if (viewer()) {
          options.onSelect?.(tapped);
        } else {
          changeSelection(
            tapped === undefined
              ? NO_SELECTION
              : pressSelection(selected, tapped.id, { toggle: selectsSeverally(event) }),
          );
        }
      }
      return;
    }
    if (plus !== undefined) {
      const { gesture, moved, lineReach } = plus;
      plus = undefined;
      svg.style.cursor = '';
      showFeedback();
      if (!moved) {
        touchOptions.onConnectHandle?.({ kind: 'tap', sourceId: gesture.sourceId });
        return;
      }
      const client = { x: event.clientX, y: event.clientY };
      const at = modelPoint(client);
      const ended = connectTo(gesture, scene, at, rules, lineReach);
      touchOptions.onConnectHandle?.({
        kind: 'drag',
        sourceId: ended.sourceId,
        ...(ended.targetId === undefined ? {} : { targetId: ended.targetId }),
        allowed: ended.allowed,
        at,
        client,
      });
      return;
    }
    const background = backgroundPress;
    backgroundPress = undefined;
    if (
      background !== undefined &&
      Math.hypot(event.clientX - background.x, event.clientY - background.y) <= CLICK_TOLERANCE
    ) {
      options.onSelect?.(undefined);
    }
    if (creation !== undefined) {
      const { origin, pointer, containerId } = creation;
      creation = undefined;
      showFeedback();
      const rect = rectangleBetween(origin, pointer);
      const click = Math.hypot(rect.width, rect.height) * viewport.k <= CLICK_TOLERANCE;
      options.onCreate?.({
        containerId,
        bounds: click
          ? { x: origin.x, y: origin.y, width: 0, height: 0 }
          : {
              x: rect.x,
              y: rect.y,
              width: Math.max(MIN_SIZE, rect.width),
              height: Math.max(MIN_SIZE, rect.height),
            },
      });
      return;
    }
    if (marquee !== undefined) {
      const { origin, pointer, modifiers } = marquee;
      marquee = undefined;
      showFeedback();
      const rect = rectangleBetween(origin, pointer);
      const click = Math.hypot(rect.width, rect.height) * viewport.k <= CLICK_TOLERANCE;
      if (click) {
        if (modifiers.toggle !== true && modifiers.extend !== true) {
          changeSelection(NO_SELECTION);
        }
      } else {
        changeSelection(
          marqueeResult(selected, marqueeSelection(scene, rect, mode === 'marquee'), modifiers),
        );
      }
      return;
    }
    if (
      pendingPress !== undefined &&
      [...scene.objects, ...scene.connections].some((each) => each.id === pendingPress)
    ) {
      const id = pendingPress;
      pendingPress = undefined;
      const severally = selectsSeverally(event);
      changeSelection(
        severally ? pressSelection(selected, id, { toggle: true }) : { ids: [id], primary: id },
      );
      // A click on the label of an object that was selected already edits it. Pointer events
      // carry no click count, so the second click of a double click asks as well, and the double
      // click once more; the editor keeps the edit it has.
      // A shell that takes a finger's double tap decides itself what a tap on a label does.
      const object = scene.objects.find((each) => each.id === id);
      // Read-only, no label is asked to be edited.
      if (
        object !== undefined &&
        !readOnly &&
        !severally &&
        !(coarseOf(event) && touchOptions.onDoubleTap !== undefined) &&
        clickedLabel(scene, object, modelPoint({ x: event.clientX, y: event.clientY }))
      ) {
        options.onEdit?.({ id, kind: 'object' });
      }
    }
    pendingPress = undefined;
    if (drag !== undefined) {
      const { moved, ids, base } = drag;
      const target = dropTarget;
      drag = undefined;
      dropTarget = undefined;
      guides = [];
      if (moved && target?.changed === true) {
        scene = reparentObjects(scene, ids, target.id);
        render();
      }
      showFeedback();
      if (moved) {
        options.onChange?.(scene, base, event.timeStamp);
      }
      endGesture(moved);
    } else if (reconnect !== undefined) {
      const { handle, gesture, moved } = reconnect;
      reconnect = undefined;
      svg.style.cursor = '';
      showFeedback();
      if (moved && gesture.allowed && gesture.targetId !== undefined) {
        options.onReconnect?.({
          connectionId: handle.connectionId,
          end: handle.end,
          componentId: gesture.targetId,
        });
      }
    } else if (bend !== undefined) {
      const { moved, base } = bend;
      bend = undefined;
      if (moved) {
        options.onChange?.(scene, base, event.timeStamp);
      }
      endGesture(moved);
    } else if (resize !== undefined) {
      const { changed, base } = resize;
      resize = undefined;
      if (changed) {
        options.onChange?.(scene, base, event.timeStamp);
      }
      endGesture(changed);
    } else if (connect !== undefined && !connect.released) {
      // A drag ends where it is released; a click waits for the second click.
      const moved =
        Math.hypot(event.clientX - connect.press.x, event.clientY - connect.press.y) >
        CLICK_TOLERANCE;
      if (moved) {
        endConnect({ x: event.clientX, y: event.clientY }, event.ctrlKey || event.metaKey);
      } else {
        connect = { ...connect, released: true };
      }
    }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    handleMoves();
    if (event.key === ' ' && !spaceDown) {
      spaceDown = true;
      svg.style.cursor = 'grab';
    }
  };
  /** The space bar is no longer held, as far as the diagram can know. */
  const releaseSpace = () => {
    if (spaceDown) {
      spaceDown = false;
      svg.style.cursor = '';
    }
  };
  const onKeyUp = (event: KeyboardEvent) => {
    handleMoves();
    if (event.key === ' ') {
      releaseSpace();
    }
  };
  /**
   * The release of the space bar comes to whatever has the focus then. Once the focus leaves the
   * diagram, by a click elsewhere, another window, or another tab, the diagram never hears it, so
   * it takes the key as released: held on, it would turn every later drag on the background into
   * a move of the view and take every press from the selection tool (#328).
   */
  const onFocusOut = (event: FocusEvent) => {
    if (!(event.relatedTarget instanceof Node) || !host.contains(event.relatedTarget)) {
      releaseSpace();
    }
  };
  const onWindowBlur = () => {
    releaseSpace();
  };
  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      releaseSpace();
    }
  };
  /**
   * A double click edits the label under it, or opens the object or connection (REQ_OPEN); on the
   * background it is the host's, in the select mode, and nothing otherwise, as in Archi, whose
   * diagram takes no REQ_OPEN. Read-only, it opens what is under it, also on a label, and is the
   * host's on the background all the same (#300).
   */
  const onDoubleClick = (event: MouseEvent) => {
    handleMoves();
    if (event.button !== 0 || mode === 'create' || mode === 'connect') {
      return;
    }
    // A finger's or pen's double tap is reported as such, not as its double click as well.
    if (touchOptions.onDoubleTap !== undefined && lastPointerType !== 'mouse') {
      return;
    }
    const client = { x: event.clientX, y: event.clientY };
    const target = targetAt(client);
    if (target === undefined) {
      if (mode === 'select') {
        options.onOpenBackground?.({ target, at: modelPoint(client), client });
      }
      return;
    }
    const object = scene.objects.find((each) => each.id === target.id);
    if (!readOnly && object !== undefined && clickedLabel(scene, object, modelPoint(client))) {
      options.onEdit?.(target);
    } else {
      options.onOpen?.(target);
    }
  };
  /**
   * The diagram lost a pointer's capture without its release, such as when its element left the
   * page or another element or the system took the pointer: what the pointer began ends without
   * its result, whether it is a finger, a mouse, or a pen. A finger also leaves `touches`, and a
   * pinch it was part of ends. The browser reports the capture as lost after a release as well;
   * the release already did all that, and nothing is left to end.
   */
  const onLostCapture = (event: PointerEvent) => {
    handleMoves();
    if (event.pointerType !== 'touch') {
      // A mouse or pen: every gesture that a held button carries ends, where it would otherwise
      // follow the pointer without a button held (#328). After a release none of these is under
      // way, and a connection that waits for its second click stays.
      if (
        drag !== undefined ||
        resize !== undefined ||
        bend !== undefined ||
        reconnect !== undefined ||
        marquee !== undefined ||
        creation !== undefined ||
        pan !== undefined ||
        plus !== undefined ||
        (connect !== undefined && !connect.released)
      ) {
        cancelGesture();
      }
      return;
    }
    if (!touches.delete(event.pointerId)) {
      return;
    }
    if (pinch !== undefined && (event.pointerId === pinch.a || event.pointerId === pinch.b)) {
      endPinch();
    }
    touchSpent = touchSpent && touches.size > 0;
    if (longPressed === event.pointerId) {
      longPressed = undefined;
    }
    // What the finger began ends without its result, as on a cancel.
    cancelGesture();
  };
  /** The browser took a pointer away: what it began ends without its result. */
  const onPointerCancel = (event: PointerEvent) => {
    handleMoves();
    touches.delete(event.pointerId);
    if (pinch !== undefined && (event.pointerId === pinch.a || event.pointerId === pinch.b)) {
      endPinch();
    }
    touchSpent = touchSpent && touches.size > 0;
    if (longPressed === event.pointerId) {
      longPressed = undefined;
    }
    cancelGesture();
  };
  svg.addEventListener('pointerdown', onPointerDown);
  svg.addEventListener('pointermove', onPointerMove);
  svg.addEventListener('pointerup', onPointerUp);
  svg.addEventListener('dblclick', onDoubleClick);
  svg.addEventListener('pointercancel', onPointerCancel);
  svg.addEventListener('lostpointercapture', onLostCapture);
  host.addEventListener('keydown', onKeyDown);
  host.addEventListener('keyup', onKeyUp);
  host.addEventListener('focusout', onFocusOut);
  window.addEventListener('blur', onWindowBlur);
  document.addEventListener('visibilitychange', onVisibilityChange);
  // A wheel zooms or pans at once (d3's zoom, on the SVG element): the moves before it are
  // handled first, at the view they were made in. Taken on the way down, before d3 takes it.
  // A pinch's shown view is set first, from which d3 zooms (#267).
  const beforeWheel = () => {
    handleMoves();
    settleShown();
  };
  host.addEventListener('wheel', beforeWheel, { capture: true, passive: true });

  const fit = () => {
    setViewport(fitViewport(sceneExtent(scene), host.clientWidth, host.clientHeight));
  };
  /** The point of the model in the centre of the area. */
  const centreOfView = (): Point =>
    toModel(viewport, { x: host.clientWidth / 2, y: host.clientHeight / 2 });
  const panTo = (centre: Point, k = viewport.k) => {
    setViewport({
      x: host.clientWidth / 2 - centre.x * k,
      y: host.clientHeight / 2 - centre.y * k,
      k,
    });
  };
  const boundsOf = (id: string): Bounds | undefined => {
    const object = scene.objects.find((each) => each.id === id);
    if (object !== undefined) {
      return object.bounds;
    }
    const points = scene.connections.find((each) => each.id === id)?.points ?? [];
    if (points.length === 0) {
      return undefined;
    }
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
  };

  showGrid();
  render();
  return {
    svg,
    scene: () => scene,
    // The view on the screen: during a pinch, the one it shows (#267).
    viewport: () => shown ?? viewport,
    size: () => ({ width: host.clientWidth, height: host.clientHeight }),
    select(ids, primary) {
      handleMoves();
      selected = keptSelection(scene, { ids: [...ids], primary: primary ?? ids.at(-1) });
      showSelection();
    },
    selection: () => selected,
    selectAll() {
      handleMoves();
      selected = selectAll(scene);
      showSelection();
      return selected;
    },
    targetAt,
    pointAt: modelPoint,
    containerAt: (client) => containerAt(scene, modelPoint(client), new Set()),
    cancel() {
      handleMoves();
      cancelGesture();
    },
    setFrozen(next) {
      handleMoves();
      frozen = next;
      if (next) {
        cancelGesture();
      }
      showSelection();
    },
    setReadOnly(next) {
      handleMoves();
      if (next === readOnly) {
        return;
      }
      // What is under way was begun under the other rule: the moves by the keys that were not
      // reported yet go back, which a reader's diagram would otherwise show without their edit,
      // and a gesture ends without its result; a scene held meanwhile is taken into use.
      if (nudgeTimer !== undefined) {
        clearTimeout(nudgeTimer);
        nudgeTimer = undefined;
      }
      if (nudgeBase !== undefined) {
        scene = nudgeBase;
        nudgeBase = undefined;
        render();
      }
      cancelGesture();
      readOnly = next;
      editable = !readOnly && options.onChange !== undefined;
      // A tool that creates or connects shows its cursor only while it is in hand.
      mode = modeFor(modeSet);
      svg.style.cursor = mode === 'create' || mode === 'connect' ? 'crosshair' : '';
      showSelection();
    },
    grid: () => gridSettings,
    setGrid(settings) {
      handleMoves();
      gridSettings = settings;
      showGrid();
    },
    nudge(dx, dy) {
      handleMoves();
      if (!editable || frozen) {
        return;
      }
      // A pointer's gesture that changes the scene takes no move by the keys, as GEF's drag
      // tracker takes the arrow keys only while no drag by the mouse is under way (#477): moves
      // made meanwhile would be reported after a cancel of the gesture, against the gesture's
      // intermediate scene, or reported a second time beside the gesture's own change. Moves
      // that wait to rest when a press begins such a gesture are reported at that press.
      if (drag !== undefined || resize !== undefined || bend !== undefined) {
        return;
      }
      const ids = topLevelIds(scene, selected.ids);
      if (ids.length === 0) {
        return;
      }
      if (nudgeBase === undefined) {
        nudgeBase = scene;
        beginGesture();
      }
      const limited = limitedMove(scene, ids, dx, dy);
      scene = moveSelection(scene, ids, limited.dx, limited.dy);
      render();
      if (nudgeTimer !== undefined) {
        clearTimeout(nudgeTimer);
      }
      nudgeTimer = setTimeout(flushNudge, NUDGE_REST_MS);
    },
    flush() {
      handleMoves();
      flushNudge();
    },
    reveal(id) {
      handleMoves();
      // From the view on the screen, which a pinch may show without having set it (#267).
      settleShown();
      const bounds = boundsOf(id);
      if (bounds === undefined) {
        return;
      }
      const topLeft = toModel(viewport, { x: 0, y: 0 });
      const bottomRight = toModel(viewport, { x: host.clientWidth, y: host.clientHeight });
      const inView =
        bounds.x >= topLeft.x &&
        bounds.y >= topLeft.y &&
        bounds.x + bounds.width <= bottomRight.x &&
        bounds.y + bounds.height <= bottomRight.y;
      if (!inView) {
        panTo({ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 });
      }
    },
    zoomTo(scale) {
      handleMoves();
      settleShown();
      panTo(centreOfView(), Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale)));
    },
    panTo(centre) {
      handleMoves();
      settleShown();
      panTo(centre);
    },
    update(nextScene) {
      handleMoves();
      // A gesture that changes the scene goes on with the scene it started on; the scene from
      // outside waits for its end (the user's choice, 2026-10-14). A marquee, a creation, drawing
      // a connection, and moving its end, which change nothing until they end, go on over the new
      // scene.
      if (
        drag !== undefined ||
        resize !== undefined ||
        bend !== undefined ||
        nudgeBase !== undefined
      ) {
        heldScene = nextScene;
        return;
      }
      takeScene(nextScene);
    },
    setMode(nextMode) {
      handleMoves();
      cancelGesture();
      modeSet = nextMode;
      mode = modeFor(modeSet);
      svg.style.cursor = mode === 'create' || mode === 'connect' ? 'crosshair' : '';
      showSelection();
    },
    setTouch(touch) {
      handleMoves();
      touchOptions = touch;
      // A long press waiting under the old options is no gesture of the new ones, and neither is
      // a pinch that they no longer allow; its fingers start nothing until they are lifted.
      clearLongPress();
      if (pinch !== undefined && touch.pinch !== true) {
        endPinch();
        touchSpent = touches.size > 0;
      }
      showSelection();
    },
    fit() {
      handleMoves();
      fit();
    },
    destroy() {
      // Nothing is taken into use any more: the moves by the keys are reported, and that is all;
      // a pointer gesture under way ends for the host without its result, and so do its moves
      // that wait for a frame.
      waitingMoves.clear();
      if (movesFrame !== undefined) {
        cancelAnimationFrame(movesFrame);
        movesFrame = undefined;
      }
      heldScene = undefined;
      flushNudge();
      heldScene = undefined;
      gestureOver();
      clearLongPress();
      unlayer();
      selection.on('.zoom', null);
      svg.removeEventListener('pointerdown', onPointerDown);
      svg.removeEventListener('pointermove', onPointerMove);
      svg.removeEventListener('pointerup', onPointerUp);
      svg.removeEventListener('dblclick', onDoubleClick);
      svg.removeEventListener('pointercancel', onPointerCancel);
      svg.removeEventListener('lostpointercapture', onLostCapture);
      host.removeEventListener('keydown', onKeyDown);
      host.removeEventListener('keyup', onKeyUp);
      host.removeEventListener('focusout', onFocusOut);
      window.removeEventListener('blur', onWindowBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      host.removeEventListener('wheel', beforeWheel, { capture: true });
      svg.remove();
      stage.remove();
    },
  };
}
