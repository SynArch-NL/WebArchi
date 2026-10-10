// The DOM binding of the engine: an SVG element in the page that draws a scene, keeps it up to
// date with as few DOM changes as possible, pans and zooms with d3-zoom, and turns pointer events
// into the gestures of `interactions.ts`. Every change stays on the local copy of the scene;
// `onChange` hands it to the caller. Read-only, a press selects instead: `onSelect` reports the
// object or connection under the pointer, or nothing for a click on the background, which a drag
// pans; `select` shows a selection with GEF-like handles (rebuilt, no GEF code; archi-analysis
// §4.13).

import { select } from 'd3-selection';
import { zoom, zoomIdentity, type D3ZoomEvent } from 'd3-zoom';

import {
  drawObject,
  drawSceneConnection,
  sceneExtent,
  svgNumber,
  type Point,
  type Scene,
  type SceneConnection,
  type SceneObject,
  type SvgElement,
} from '@webarchi/notation';

import {
  connectTo,
  connectionAt,
  dragTo,
  finishConnect,
  objectAt,
  startConnect,
  startDrag,
  type Connect,
  type Drag,
  type RelationshipRules,
} from './interactions.ts';
import { IDENTITY, MAX_SCALE, MIN_SCALE, fitViewport, toModel, type Viewport } from './viewport.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** A DOM element from the notation's description of an SVG element. */
export function createSvgElement(document: Document, element: SvgElement): SVGElement {
  const node = document.createElementNS(SVG_NS, element.tag);
  for (const [name, value] of Object.entries(element.attributes)) {
    node.setAttribute(name, typeof value === 'number' ? svgNumber(value) : value);
  }
  if (element.text !== undefined) {
    node.textContent = element.text;
  }
  for (const child of element.children ?? []) {
    node.appendChild(createSvgElement(document, child));
  }
  return node;
}

export type DiagramMode = 'select' | 'connect';

/** What a press selected: an object or a connection of the scene. */
export interface DiagramTarget {
  readonly id: string;
  readonly kind: 'object' | 'connection';
}

export interface DiagramOptions {
  /** The relationship types allowed between two concepts, for drawing a relationship. */
  readonly rules?: RelationshipRules;
  /** Called with the scene after a gesture changed it. */
  readonly onChange?: (scene: Scene) => void;
  /** The ID of a new connection and its relationship. */
  readonly newId?: () => string;
  /** No gestures change the scene: a press selects what is under the pointer. */
  readonly readOnly?: boolean;
  /** Called on a press in read-only mode, with the target, or nothing on the background. */
  readonly onSelect?: (target: DiagramTarget | undefined) => void;
  /** Called whenever the viewport changes: by panning, zooming, or fitting. */
  readonly onViewport?: (viewport: Viewport) => void;
}

export interface Diagram {
  readonly svg: SVGSVGElement;
  scene(): Scene;
  viewport(): Viewport;
  /** The size of the diagram's area on screen, in pixels. */
  size(): { readonly width: number; readonly height: number };
  update(scene: Scene): void;
  setMode(mode: DiagramMode): void;
  /** Shows these objects and connections as selected; others are not. */
  select(ids: readonly string[]): void;
  /** Scrolls the diagram so that the object or connection is in view, if it is not. */
  reveal(id: string): void;
  fit(): void;
  /** Zooms to a scale around the centre of the area, within the engine's limits. */
  zoomTo(scale: number): void;
  /** Puts a point of the model in the centre of the area, at the current scale. */
  panTo(centre: Point): void;
  destroy(): void;
}

const HANDLE = 6;
/** How far, in pixels, a press on the background may move and still count as a click. */
const CLICK_TOLERANCE = 3;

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

/** Draws `initial` in `host` and lets the user pan, zoom, drag, and draw relationships. */
export function mountDiagram(host: HTMLElement, initial: Scene, options: DiagramOptions): Diagram {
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
  root.append(objectLayer, connectionLayer, feedbackLayer, selectionLayer);
  svg.append(root);
  host.append(svg);

  let scene = initial;
  let viewport: Viewport = IDENTITY;
  let mode: DiagramMode = 'select';
  let drag: Drag | undefined;
  let connect: Connect | undefined;
  let next = 0;
  let selected: readonly string[] = [];
  // Without rules, no relationship can be drawn.
  const rules: RelationshipRules = options.rules ?? (() => []);
  const newId = options.newId ?? (() => `new-${String(++next)}`);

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
      // Moving changes only the position; the drawing at (0, 0) stays the same.
      if (previous.figure !== next.figure || previous.label !== next.label) {
        return false;
      }
      placeObject(node, next);
      return true;
    },
  );
  const updateConnections = keyedLayer<SceneConnection>(
    connectionLayer,
    (connection) => {
      const drawing = drawSceneConnection(connection);
      if (drawing === undefined) {
        return undefined;
      }
      const node = createSvgElement(document, drawing);
      node.setAttribute('data-id', connection.id);
      return node;
    },
    () => false,
  );

  /** The selection: a border with handles at the corners and sides of an object, as GEF draws
   * it, and a handle at each point of a connection; the handles keep their size when zoomed. */
  const showSelection = () => {
    selectionLayer.replaceChildren();
    const size = HANDLE / viewport.k;
    const handle = (x: number, y: number) =>
      createSvgElement(document, {
        tag: 'rect',
        attributes: {
          x: x - size / 2,
          y: y - size / 2,
          width: size,
          height: size,
          fill: '#000000',
          stroke: '#ffffff',
          'stroke-width': 1 / viewport.k,
        },
      });
    for (const id of selected) {
      const object = scene.objects.find((each) => each.id === id);
      if (object !== undefined) {
        const { x, y, width, height } = object.bounds;
        selectionLayer.appendChild(
          createSvgElement(document, {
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
        );
        for (const [hx, hy] of [
          [x, y],
          [x + width / 2, y],
          [x + width, y],
          [x + width, y + height / 2],
          [x + width, y + height],
          [x + width / 2, y + height],
          [x, y + height],
          [x, y + height / 2],
        ] as const) {
          selectionLayer.appendChild(handle(hx, hy));
        }
        continue;
      }
      const connection = scene.connections.find((each) => each.id === id && !each.hidden);
      for (const point of connection?.points ?? []) {
        selectionLayer.appendChild(handle(point.x, point.y));
      }
    }
  };

  const render = () => {
    updateObjects(scene.objects);
    updateConnections(scene.connections);
    showSelection();
  };

  const showFeedback = () => {
    feedbackLayer.replaceChildren();
    if (connect === undefined) {
      return;
    }
    const allowed = connect.types.length > 0;
    const colour = connect.targetId === undefined ? '#808080' : allowed ? '#008000' : '#c00000';
    feedbackLayer.appendChild(
      createSvgElement(document, {
        tag: 'line',
        attributes: {
          x1: connect.from.x,
          y1: connect.from.y,
          x2: connect.pointer.x,
          y2: connect.pointer.y,
          stroke: colour,
          'stroke-width': 1.5,
          'stroke-dasharray': '4 2',
        },
      }),
    );
    if (connect.targetId !== undefined) {
      feedbackLayer.appendChild(
        createSvgElement(document, {
          tag: 'text',
          attributes: {
            x: connect.pointer.x + 8,
            y: connect.pointer.y - 8,
            'font-family': 'Segoe UI, sans-serif',
            'font-size': 12,
            fill: colour,
          },
          text: allowed ? (connect.types[0] ?? '') : 'Not allowed',
        }),
      );
    }
  };

  /** Where a press on the background began, read-only, until it ends. */
  let backgroundPress: { x: number; y: number } | undefined;

  const modelPoint = (event: PointerEvent): Point => {
    const rect = svg.getBoundingClientRect();
    return toModel(viewport, { x: event.clientX - rect.left, y: event.clientY - rect.top });
  };

  // Pan on the background and with the wheel; objects and connections take their own gestures.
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
      if (!(event instanceof MouseEvent) || event.button !== 0) {
        return false;
      }
      const rect = svg.getBoundingClientRect();
      const at = toModel(viewport, { x: event.clientX - rect.left, y: event.clientY - rect.top });
      return objectAt(scene, at) === undefined && connectionAt(scene, at) === undefined;
    })
    .on('zoom', (event: D3ZoomEvent<SVGSVGElement, unknown>) => {
      const scaled = event.transform.k !== viewport.k;
      viewport = { x: event.transform.x, y: event.transform.y, k: event.transform.k };
      root.setAttribute('transform', event.transform.toString());
      if (scaled) {
        showSelection();
      }
      options.onViewport?.(viewport);
    });
  const selection = select(svg);
  selection.call(zoomBehaviour);

  const onPointerDown = (event: PointerEvent) => {
    backgroundPress = undefined;
    if (event.button !== 0) {
      return;
    }
    const at = modelPoint(event);
    if (options.readOnly === true) {
      // A press selects an object or connection at once, as GEF's selection tool does;
      // connections lie above the objects, so they are hit first. A press on the background
      // starts a pan, so it selects nothing only once it ends where it began.
      const connection = connectionAt(scene, at);
      const object = connection === undefined ? objectAt(scene, at) : undefined;
      if (connection !== undefined) {
        options.onSelect?.({ id: connection.id, kind: 'connection' });
      } else if (object !== undefined) {
        options.onSelect?.({ id: object.id, kind: 'object' });
      } else {
        backgroundPress = { x: event.clientX, y: event.clientY };
      }
      return;
    }
    if (mode === 'connect') {
      connect = startConnect(scene, at);
    } else {
      drag = startDrag(scene, at);
    }
    if (drag !== undefined || connect !== undefined) {
      event.preventDefault();
      try {
        svg.setPointerCapture(event.pointerId);
      } catch {
        // The pointer is no longer active (or the event is synthetic); the gesture still works
        // while the pointer stays over the diagram.
      }
      showFeedback();
    }
  };
  const onPointerMove = (event: PointerEvent) => {
    if (drag === undefined && connect === undefined) {
      return;
    }
    const at = modelPoint(event);
    if (drag !== undefined) {
      scene = dragTo(drag, at);
      render();
    } else if (connect !== undefined) {
      connect = connectTo(connect, scene, at, rules);
      showFeedback();
    }
  };
  /** Ends a gesture without its result: a dragged object goes back to where it was. */
  const cancelGesture = () => {
    backgroundPress = undefined;
    if (drag !== undefined) {
      scene = drag.base;
      drag = undefined;
      render();
    }
    if (connect !== undefined) {
      connect = undefined;
      showFeedback();
    }
  };
  // The browser releases the pointer capture by itself after pointerup and pointercancel.
  const onPointerUp = (event: PointerEvent) => {
    const press = backgroundPress;
    backgroundPress = undefined;
    if (
      press !== undefined &&
      Math.hypot(event.clientX - press.x, event.clientY - press.y) <= CLICK_TOLERANCE
    ) {
      options.onSelect?.(undefined);
    }
    if (drag !== undefined) {
      drag = undefined;
      options.onChange?.(scene);
    } else if (connect !== undefined) {
      const added = finishConnect(connect, scene, newId());
      connect = undefined;
      showFeedback();
      if (added !== undefined) {
        scene = added;
        render();
        options.onChange?.(scene);
      }
    }
  };
  svg.addEventListener('pointerdown', onPointerDown);
  svg.addEventListener('pointermove', onPointerMove);
  svg.addEventListener('pointerup', onPointerUp);
  svg.addEventListener('pointercancel', cancelGesture);

  const setViewport = (next: Viewport) => {
    zoomBehaviour.transform(selection, zoomIdentity.translate(next.x, next.y).scale(next.k));
  };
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
  const boundsOf = (id: string) => {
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

  render();
  return {
    svg,
    scene: () => scene,
    viewport: () => viewport,
    size: () => ({ width: host.clientWidth, height: host.clientHeight }),
    select(ids) {
      selected = [...ids];
      showSelection();
    },
    reveal(id) {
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
      panTo(centreOfView(), Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale)));
    },
    panTo(centre) {
      panTo(centre);
    },
    update(nextScene) {
      // A scene from outside wins over a gesture in progress.
      drag = undefined;
      connect = undefined;
      showFeedback();
      scene = nextScene;
      render();
    },
    setMode(nextMode) {
      cancelGesture();
      mode = nextMode;
    },
    fit,
    destroy() {
      selection.on('.zoom', null);
      svg.removeEventListener('pointerdown', onPointerDown);
      svg.removeEventListener('pointermove', onPointerMove);
      svg.removeEventListener('pointerup', onPointerUp);
      svg.removeEventListener('pointercancel', cancelGesture);
      svg.remove();
    },
  };
}
