// The DOM binding of the engine: an SVG element in the page that draws a scene, keeps it up to
// date with as few DOM changes as possible, pans and zooms with d3-zoom, and turns pointer events
// into the gestures of `interactions.ts`. Every change stays on the local copy of the scene;
// `onChange` hands it to the caller.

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

export interface DiagramOptions {
  /** The relationship types allowed between two concepts, for drawing a relationship. */
  readonly rules: RelationshipRules;
  /** Called with the scene after a gesture changed it. */
  readonly onChange?: (scene: Scene) => void;
  /** The ID of a new connection and its relationship. */
  readonly newId?: () => string;
}

export interface Diagram {
  readonly svg: SVGSVGElement;
  scene(): Scene;
  viewport(): Viewport;
  update(scene: Scene): void;
  setMode(mode: DiagramMode): void;
  fit(): void;
  destroy(): void;
}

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
  root.append(objectLayer, connectionLayer, feedbackLayer);
  svg.append(root);
  host.append(svg);

  let scene = initial;
  let viewport: Viewport = IDENTITY;
  let mode: DiagramMode = 'select';
  let drag: Drag | undefined;
  let connect: Connect | undefined;
  let next = 0;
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

  const render = () => {
    updateObjects(scene.objects);
    updateConnections(scene.connections);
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

  const modelPoint = (event: PointerEvent): Point => {
    const rect = svg.getBoundingClientRect();
    return toModel(viewport, { x: event.clientX - rect.left, y: event.clientY - rect.top });
  };

  // Pan on the background and with the wheel; objects and connections take their own gestures.
  const zoomBehaviour = zoom<SVGSVGElement, unknown>()
    .scaleExtent([MIN_SCALE, MAX_SCALE])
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
      viewport = { x: event.transform.x, y: event.transform.y, k: event.transform.k };
      root.setAttribute('transform', event.transform.toString());
    });
  const selection = select(svg);
  selection.call(zoomBehaviour);

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) {
      return;
    }
    const at = modelPoint(event);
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
    const at = modelPoint(event);
    if (drag !== undefined) {
      scene = dragTo(drag, at);
      render();
    } else if (connect !== undefined) {
      connect = connectTo(connect, scene, at, options.rules);
      showFeedback();
    }
  };
  /** Ends a gesture without its result: a dragged object goes back to where it was. */
  const cancelGesture = () => {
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
  const onPointerUp = () => {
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

  const fit = () => {
    const fitted = fitViewport(sceneExtent(scene), host.clientWidth, host.clientHeight);
    zoomBehaviour.transform(selection, zoomIdentity.translate(fitted.x, fitted.y).scale(fitted.k));
  };

  render();
  return {
    svg,
    scene: () => scene,
    viewport: () => viewport,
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
