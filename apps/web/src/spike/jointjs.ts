// Prototype B of the spike of iteration 6: JointJS core (@joint/core, MPL-2.0) on the same scene
// as the own engine. JointJS keeps its own graph of elements and links; this module keeps that
// graph in step with the page's local copy of the view, in both directions.
//
// What JointJS does here: rendering, element dragging with embedding (nested elements move with
// their parent), links bound to elements and to links (link-to-link), the connection gesture with
// validation, and the paper transform. What stays with the notation: Archi's geometry. Anchors
// are JointJS anchor functions that answer the route of the scene, which follows Archi's
// orthogonal anchor and bendpoint formula; while a new link is drawn they apply the same anchors.

import { dia, g, shapes } from '@joint/core';

import type { ConceptRef, ConceptType } from '@webarchi/core';
import type { DiagramMode, RelationshipRules } from '@webarchi/diagram';
import {
  addConnection,
  centre,
  connectionStyle,
  drawObject,
  ellipseAnchor,
  lineAnchor,
  moveObject,
  orthogonalAnchor,
  type Decoration,
  type Point,
  type Scene,
  type SceneConnection,
  type SceneObject,
  type SvgElement,
} from '@webarchi/notation';

import { numbersOf, timeStep, type DrawnGeometry, type EnginePane } from './panes.ts';

/** The notation's description of SVG as JointJS markup. */
function markup(element: SvgElement): dia.MarkupNodeJSON {
  return {
    tagName: element.tag,
    attributes: element.attributes,
    ...(element.children === undefined ? {} : { children: element.children.map(markup) }),
    ...(element.text === undefined ? {} : { textContent: element.text }),
  };
}

/**
 * A decoration as a JointJS marker. JointJS turns a marker so that its x axis points from the
 * end into the link, at both ends; the notation's template points the other way.
 */
function marker(
  decoration: Decoration | undefined,
  colour: string,
): Record<string, unknown> | null {
  if (decoration === undefined) {
    return null;
  }
  if (decoration.ball === true) {
    return {
      type: 'circle',
      cx: decoration.scaleX,
      r: decoration.scaleX + 0.5,
      fill: colour,
      stroke: 'none',
    };
  }
  const points = decoration.template.map(
    (point) => `${String(-point.x * decoration.scaleX)} ${String(-point.y * decoration.scaleY)}`,
  );
  return {
    type: 'path',
    d: `M ${points.join(' L ')}${decoration.closed ? ' Z' : ''}`,
    fill: decoration.closed ? (decoration.fill === 'white' ? '#ffffff' : colour) : 'none',
    stroke: colour,
    'stroke-width': 1,
  };
}

const shift = (point: Point) => ({ x: point.x + 0.5, y: point.y + 0.5 });

function linkAttributes(connection: SceneConnection) {
  return {
    line: {
      stroke: connection.lineColour,
      strokeWidth: connection.lineWidth,
      strokeDasharray: connection.style.dash ?? 'none',
      sourceMarker: marker(connection.style.source, connection.lineColour),
      targetMarker: marker(connection.style.target, connection.lineColour),
    },
  };
}

/** Prototype B: the scene in a JointJS paper. */
export function jointPane(
  host: HTMLElement,
  status: HTMLElement,
  rules: RelationshipRules,
  onChange: (scene: Scene) => void,
  fitOnShow = true,
): EnginePane {
  let scene: Scene | undefined;
  let rendered: Promise<void> = Promise.resolve();
  let mode: DiagramMode = 'select';
  const shown = new Map<string, unknown>();

  // The scene by id, built once per scene: anchors look up every link end on every render.
  let index:
    | {
        readonly scene: Scene;
        readonly objects: ReadonlyMap<string, SceneObject>;
        readonly connections: ReadonlyMap<string, SceneConnection>;
      }
    | undefined;
  const indexed = () => {
    if (scene === undefined) {
      return undefined;
    }
    if (index?.scene !== scene) {
      index = {
        scene,
        objects: new Map(scene.objects.map((object) => [object.id, object])),
        connections: new Map(scene.connections.map((connection) => [connection.id, connection])),
      };
    }
    return index;
  };
  const objectOf = (id: string) => indexed()?.objects.get(id);
  const connectionOf = (id: string) => indexed()?.connections.get(id);
  const conceptOf = (id: string): ConceptRef | undefined => {
    const object = objectOf(id);
    if (object?.elementId !== undefined && object.elementClass !== undefined) {
      return { id: object.elementId, type: object.elementClass as ConceptType };
    }
    const connection = connectionOf(id);
    return connection?.relationshipId === undefined || connection.relationshipClass === undefined
      ? undefined
      : { id: connection.relationshipId, type: connection.relationshipClass as ConceptType };
  };

  /** The reference point of an end: the centre of its object, or the middle of its connection. */
  const referenceOf = (view: dia.CellView): Point | undefined => {
    const id = String(view.model.id);
    const object = objectOf(id);
    if (object !== undefined) {
      return centre(object.bounds);
    }
    const points = connectionOf(id)?.points ?? [];
    return points.length >= 2 ? lineAnchor(points).reference : undefined;
  };

  // The end of a route as the scene has it; for a link that the scene does not know yet (one being
  // drawn), Archi's anchor towards the reference that JointJS gives.
  const archiAnchor = (
    endView: dia.CellView,
    _magnet: SVGElement,
    reference: g.Point | SVGElement,
    _options: unknown,
    endType: dia.LinkEnd,
    linkView: dia.LinkView,
  ): g.Point => {
    const route = connectionOf(String(linkView.model.id))?.points;
    const end = endType === 'source' ? route?.[0] : route?.at(-1);
    if (end !== undefined) {
      return new g.Point(shift(end));
    }
    const towards =
      reference instanceof SVGElement
        ? (referenceOf(viewOf(reference) ?? endView) ?? { x: 0, y: 0 })
        : { x: reference.x, y: reference.y };
    const object = objectOf(String(endView.model.id));
    if (object !== undefined) {
      const anchor =
        object.figure.anchor.kind === 'ellipse'
          ? ellipseAnchor(object.bounds)
          : orthogonalAnchor(object.bounds, object.figure.anchor.corner);
      return new g.Point(shift(anchor.location(towards)));
    }
    return new g.Point(shift(referenceOf(endView) ?? towards));
  };

  const graph = new dia.Graph({}, { cellNamespace: shapes });
  // JointJS declares these lookups as always finding something; they do not.
  const cellOf = (id: string) => graph.getCell(id) as dia.Cell | undefined;
  const viewOf = (node: SVGElement) => paper.findView(node) as dia.CellView | undefined;
  const paper: dia.Paper = new dia.Paper({
    el: host,
    model: graph,
    width: '100%',
    height: '100%',
    gridSize: 1,
    async: true,
    sorting: dia.Paper.sorting.APPROX,
    cellViewNamespace: shapes,
    defaultAnchor: archiAnchor,
    defaultLinkAnchor: archiAnchor,
    defaultConnectionPoint: { name: 'anchor' },
    linkPinning: false,
    defaultLink: () =>
      new shapes.standard.Link({
        attrs: { line: { stroke: '#008000', strokeDasharray: '4 2', targetMarker: null } },
      }),
    interactive: () =>
      mode === 'select'
        ? {
            elementMove: true,
            addLinkFromMagnet: false,
            linkMove: false,
            vertexAdd: false,
            vertexMove: false,
            arrowheadMove: false,
            labelMove: false,
          }
        : {
            elementMove: false,
            addLinkFromMagnet: true,
            linkMove: false,
            vertexAdd: false,
            vertexMove: false,
            arrowheadMove: false,
            labelMove: false,
          },
    // The rules decide which targets a new relationship may have: an element or a relationship.
    validateConnection: (sourceView, _ms, targetView, _mt, end) => {
      if (end !== 'target' || sourceView === targetView) {
        return false;
      }
      const source = conceptOf(String(sourceView.model.id));
      const target = conceptOf(String(targetView.model.id));
      return source !== undefined && target !== undefined && rules(source, target).length > 0;
    },
  });

  // Dragging: JointJS moves the element and everything embedded in it; the scene follows.
  let drag: { readonly id: string; readonly base: Scene; readonly from: g.Point } | undefined;
  paper.on('element:pointerdown', (view: dia.ElementView) => {
    if (mode === 'select' && scene !== undefined) {
      const element = view.model;
      drag = { id: String(element.id), base: scene, from: element.position() };
    }
  });
  paper.on('element:pointermove', (view: dia.ElementView) => {
    if (drag === undefined) {
      return;
    }
    const position = view.model.position();
    const previous = scene;
    scene = moveObject(drag.base, drag.id, position.x - drag.from.x, position.y - drag.from.y);
    syncLinks(previous);
  });
  paper.on('element:pointerup', () => {
    if (drag !== undefined && scene !== undefined) {
      drag = undefined;
      onChange(scene);
    }
  });

  // Drawing a relationship: a link from a magnet, connected where the rules allow it.
  paper.on('link:connect', (linkView: dia.LinkView) => {
    const link = linkView.model;
    const sourceId = String(link.source().id ?? '');
    const targetId = String(link.target().id ?? '');
    const source = conceptOf(sourceId);
    const target = conceptOf(targetId);
    const type =
      source === undefined || target === undefined ? undefined : rules(source, target)[0];
    if (scene === undefined || type === undefined) {
      link.remove();
      return;
    }
    const id = String(link.id);
    scene = addConnection(scene, {
      id,
      eClass: 'DiagramModelArchimateConnection',
      sourceId,
      targetId,
      relationshipId: id,
      relationshipClass: type,
      bendpoints: [],
      style: connectionStyle({ eClass: type }),
      lineColour: '#000000',
      lineWidth: 1,
      text: '',
    });
    const added = connectionOf(id);
    if (added !== undefined) {
      shown.set(id, added);
      link.attr(linkAttributes(added));
      link.set('z', 1_000_000);
    }
    onChange(scene);
  });

  // Pan on the background and zoom with the wheel; JointJS core has no gesture for either.
  let pan:
    | { readonly x: number; readonly y: number; readonly tx: number; readonly ty: number }
    | undefined;
  paper.on('blank:pointerdown', (event: dia.Event) => {
    const { tx, ty } = paper.translate();
    pan = { x: event.clientX ?? 0, y: event.clientY ?? 0, tx, ty };
  });
  paper.on('blank:pointermove', (event: dia.Event) => {
    if (pan !== undefined) {
      paper.translate(pan.tx + (event.clientX ?? 0) - pan.x, pan.ty + (event.clientY ?? 0) - pan.y);
    }
  });
  paper.on('blank:pointerup', () => {
    pan = undefined;
  });
  const zoom = (event: dia.Event, x: number, y: number, delta: number) => {
    event.preventDefault();
    const scale = Math.min(8, Math.max(0.1, paper.scale().sx * (delta > 0 ? 1.1 : 1 / 1.1)));
    paper.scaleUniformAtPoint(scale, { x, y });
  };
  paper.on('blank:mousewheel', zoom);
  paper.on(
    'cell:mousewheel',
    (_view: dia.CellView, event: dia.Event, x: number, y: number, delta: number) => {
      zoom(event, x, y, delta);
    },
  );

  /** The vertices of the links whose connections changed. */
  function syncLinks(previous: Scene | undefined) {
    if (scene === undefined) {
      return;
    }
    const before = new Map(previous?.connections.map((connection) => [connection.id, connection]));
    for (const connection of scene.connections) {
      if (before.get(connection.id) === connection) {
        continue;
      }
      const link = cellOf(connection.id);
      if (link?.isLink() === true) {
        link.vertices(connection.points.slice(1, -1).map(shift));
        shown.set(connection.id, connection);
      }
    }
  }

  /** The whole scene as cells: elements in paint order, embedded as nested; links above them. */
  function load(next: Scene) {
    const started = performance.now();
    const cells: dia.Cell[] = [];
    next.objects.forEach((object, index) => {
      cells.push(
        new dia.Element({
          id: object.id,
          type: 'webarchi.Figure',
          position: { x: object.bounds.x, y: object.bounds.y },
          size: { width: object.bounds.width, height: object.bounds.height },
          z: index + 1,
          // The drawing in a group that is the magnet: JointJS finds magnets inside a cell only.
          markup: [
            {
              tagName: 'g',
              selector: 'body',
              attributes: { magnet: 'true', cursor: 'move' },
              children: drawObject(object).map(markup),
            },
          ],
        }),
      );
      shown.set(object.id, object);
    });
    const offset = next.objects.length + 1;
    next.connections.forEach((connection, index) => {
      if (connection.hidden || connection.points.length < 2) {
        return;
      }
      cells.push(
        new shapes.standard.Link({
          id: connection.id,
          source: { id: connection.sourceId },
          target: { id: connection.targetId },
          vertices: connection.points.slice(1, -1).map(shift),
          z: offset + index,
          attrs: linkAttributes(connection),
        }),
      );
      shown.set(connection.id, connection);
    });
    rendered = new Promise((resolve) => {
      paper.once('render:done', () => {
        status.textContent = `First render ${(performance.now() - started).toFixed(1)} ms`;
        resolve();
      });
    });
    graph.resetCells(cells);
    for (const object of next.objects) {
      const parent = object.parentId === undefined ? undefined : cellOf(object.parentId);
      const child = cellOf(object.id);
      if (parent !== undefined && child !== undefined) {
        parent.embed(child);
      }
    }
  }

  /** Bring the cells in step with a scene changed elsewhere: positions, routes, new links. */
  function update(next: Scene) {
    const previous = scene;
    scene = next;
    for (const object of next.objects) {
      if (shown.get(object.id) === object) {
        continue;
      }
      const element = cellOf(object.id);
      if (element?.isElement() === true) {
        element.position(object.bounds.x, object.bounds.y);
      }
      shown.set(object.id, object);
    }
    for (const connection of next.connections) {
      if (shown.get(connection.id) === connection || connection.hidden) {
        continue;
      }
      if (cellOf(connection.id) === undefined && connection.points.length >= 2) {
        graph.addCell(
          new shapes.standard.Link({
            id: connection.id,
            source: { id: connection.sourceId },
            target: { id: connection.targetId },
            z: 1_000_000,
            attrs: linkAttributes(connection),
          }),
        );
      }
    }
    syncLinks(previous);
  }

  const fit = () => {
    paper.transformToFitContent({
      padding: 20,
      maxScale: 1,
      horizontalAlign: 'left',
      verticalAlign: 'top',
      useModelGeometry: true,
    });
  };

  return {
    title: 'B: JointJS core',
    show(next) {
      if (scene === undefined) {
        scene = next;
        load(next);
        if (fitOnShow) {
          fit();
        }
      } else if (scene !== next) {
        update(next);
      }
    },
    // After the first render, an update is drawn on the next frame: wait for it if one is due.
    ready: () =>
      paper.hasScheduledUpdates()
        ? new Promise<void>((resolve) => {
            paper.once('render:done', () => {
              resolve();
            });
          })
        : rendered,
    setMode(next) {
      mode = next;
      drag = undefined;
    },
    fit,
    geometry(): DrawnGeometry {
      const objects = new Map(
        [...host.querySelectorAll('.joint-element')].map((node) => {
          const [x = Number.NaN, y = Number.NaN] = numbersOf(node.getAttribute('transform'));
          return [node.getAttribute('model-id') ?? '', { x, y }];
        }),
      );
      const routes = new Map(
        [...host.querySelectorAll('.joint-link')].map((node) => [
          node.getAttribute('model-id') ?? '',
          numbersOf(node.querySelector('[joint-selector=line]')?.getAttribute('d') ?? null),
        ]),
      );
      return { objects, routes };
    },
    async drag(id, dx, dy, steps) {
      const node = host.querySelector(`.joint-element[model-id="${CSS.escape(id)}"]`);
      if (node === null) {
        return [];
      }
      // Inside the element, at its top left, clear of what is embedded in it; JointJS listens
      // to the mouse, and to the document while dragging.
      const rect = node.getBoundingClientRect();
      const start = { x: rect.left + 4, y: rect.top + 4 };
      const mouse = (type: string, x: number, y: number, buttons: number) =>
        new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: x,
          clientY: y,
          button: 0,
          buttons,
          view: window,
        });
      (document.elementFromPoint(start.x, start.y) ?? node).dispatchEvent(
        mouse('mousedown', start.x, start.y, 1),
      );
      const times = [];
      for (let step = 1; step <= steps; step++) {
        times.push(
          await timeStep(() => {
            document.dispatchEvent(
              mouse('mousemove', start.x + (dx * step) / steps, start.y + (dy * step) / steps, 1),
            );
          }),
        );
      }
      document.dispatchEvent(mouse('mouseup', start.x + dx, start.y + dy, 0));
      return times;
    },
    destroy() {
      paper.remove();
      graph.clear();
    },
  };
}
