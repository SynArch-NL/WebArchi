// The drawing of the parts of a scene, the same for every diagram engine: an engine only places
// and updates these drawings. Also the image of a whole view, as Archi exports one.
//
// Based on Archi (MIT, THIRD_PARTY_NOTICES.md):
//   com.archimatetool.editor/…/diagram/util/DiagramUtils.java            createImage: the extent
//     of the figures with a margin of 10, or 100 by 100 for an empty view
//   com.archimatetool.export.svg/…/AbstractExportProvider.java           getViewportBounds, the
//     same area for the SVG export
// The extent of a connection, its points with its decorations, is rebuilt from the behaviour of
// draw2d's polyline connection (EPL-2.0), without its code.

import { drawConnectionLabel, placeConnectionLabel } from './connection-labels.ts';
import { decorationPoints, drawConnection, type Decoration } from './connections.ts';
import type { Bounds, Point } from './geometry.ts';
import type { Scene, SceneConnection, SceneObject } from './scene.ts';
import { svgElement, svgMarkup, type SvgElement } from './svg.ts';
import { drawLabel } from './text.ts';

/**
 * The drawing of an object at (0, 0): its figure and its label. The label is clipped to its box,
 * as draw2d clips it; a nested `svg` element does that without an id.
 */
export function drawObject(object: SceneObject): SvgElement[] {
  const shapes = [...object.figure.shapes];
  const box = object.figure.label?.bounds;
  if (object.label.length === 0 || box === undefined) {
    return shapes;
  }
  const label = drawLabel(
    object.label,
    object.style.font,
    object.style.fontColour,
    object.style.ghosted,
  );
  return [
    ...shapes,
    svgElement(
      'svg',
      {
        x: box.x,
        y: box.y,
        width: Math.max(0, box.width),
        height: Math.max(0, box.height),
        overflow: 'hidden',
      },
      [svgElement('g', { transform: `translate(${-box.x} ${-box.y})` }, [label])],
    ),
  ];
}

/**
 * The drawing of a connection, or nothing for a connection that is hidden or has no route: its
 * line with its curves and jumps, its decorations, and its label, with the line left out under it.
 */
/**
 * An ID as the name of an SVG element: letters, digits, and hyphens as they are, and every other
 * character as its code point between underscores, so that two IDs never give one name.
 */
export function idSafe(id: string): string {
  return id.replace(
    /[^A-Za-z0-9-]/gu,
    (character) => `_${(character.codePointAt(0) ?? 0).toString(16)}_`,
  );
}

/** The prefix of the SVG IDs of a standalone drawing, such as an exported image. */
export const DEFAULT_ID_PREFIX = 'webarchi-';

/**
 * The drawing of a connection with its label. A label cuts a hole in its line with a clip path,
 * whose geometry is the route of the connection; its ID starts with `idPrefix`. Two drawings of a
 * scene in one document (the view and its outline) need prefixes of their own, since an
 * `url(#...)` reference resolves to the first element with the ID in the document: with one ID,
 * a line drawn along a new route would be clipped by the clip path of an older one.
 */
export function drawSceneConnection(
  connection: SceneConnection,
  idPrefix: string = DEFAULT_ID_PREFIX,
): SvgElement | undefined {
  if (connection.hidden || connection.points.length < 2) {
    return undefined;
  }
  const line = connection.line.length >= 2 ? connection.line : connection.points;
  const label = connection.label;
  const place =
    label === undefined
      ? undefined
      : placeConnectionLabel(label, connection.points, connection.ends);
  if (label === undefined || place === undefined) {
    return drawConnection(
      connection.points,
      connection.style,
      connection.lineColour,
      connection.lineWidth,
      line,
    );
  }
  const id = `${idPrefix}label-${idSafe(connection.id)}`;
  const xs = line.map((point) => point.x);
  const ys = line.map((point) => point.y);
  const left = Math.min(...xs, place.x) - 20;
  const top = Math.min(...ys, place.y) - 20;
  const right = Math.max(...xs, place.x + place.width) + 20;
  const bottom = Math.max(...ys, place.y + place.height) + 20;
  const hole = { x: place.x - 1, y: place.y, width: place.width + 2, height: place.height };
  return svgElement('g', {}, [
    svgElement('defs', {}, [
      svgElement('clipPath', { id }, [
        svgElement('path', {
          d: `M ${String(left)} ${String(top)} H ${String(right)} V ${String(bottom)} H ${String(left)} Z M ${String(hole.x)} ${String(hole.y)} h ${String(hole.width)} v ${String(hole.height)} h ${String(-hole.width)} Z`,
          'clip-rule': 'evenodd',
        }),
      ]),
    ]),
    drawConnection(
      connection.points,
      connection.style,
      connection.lineColour,
      connection.lineWidth,
      line,
      `url(#${id})`,
    ),
    drawConnectionLabel(label, place),
  ]);
}

/**
 * The drawing of a whole scene: the objects in paint order, each at its bounds, then the
 * connections; the IDs of its clip paths start with `idPrefix` (see `drawSceneConnection`).
 */
export function drawScene(scene: Scene, idPrefix: string = DEFAULT_ID_PREFIX): SvgElement[] {
  return [
    ...scene.objects.map((object) =>
      svgElement(
        'g',
        { transform: `translate(${String(object.bounds.x)} ${String(object.bounds.y)})` },
        drawObject(object),
      ),
    ),
    ...scene.connections.flatMap((connection) => drawSceneConnection(connection, idPrefix) ?? []),
  ];
}

/** Archi's margin around the image of a view. */
export const IMAGE_MARGIN = 10;

function boxAround(points: readonly Point[]): Bounds | undefined {
  if (points.length === 0) {
    return undefined;
  }
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** The points that a decoration covers at an end of a connection. */
function decorationExtent(decoration: Decoration, tip: Point, from: Point): Point[] {
  if (decoration.ball === true) {
    const r = decoration.scaleX;
    return [
      { x: tip.x - 2 * r, y: tip.y - 2 * r },
      { x: tip.x + 2 * r, y: tip.y + 2 * r },
    ];
  }
  return decorationPoints(decoration, tip, from);
}

/**
 * The box of what a connection draws: its line, its decorations, and its label, 10 wider on every
 * side for the jumps (`RoundedPolylineConnection.getBounds`).
 */
function connectionBox(connection: SceneConnection): Bounds | undefined {
  const { points, style } = connection;
  if (connection.hidden || points.length < 2) {
    return undefined;
  }
  const covered = [...points, ...connection.line];
  const place =
    connection.label === undefined
      ? undefined
      : placeConnectionLabel(connection.label, points, connection.ends);
  if (place !== undefined) {
    covered.push(
      { x: place.x, y: place.y },
      { x: place.x + place.width, y: place.y + place.height },
    );
  }
  const [first, second] = points;
  const last = points.at(-1);
  const beforeLast = points.at(-2);
  if (style.source !== undefined && first !== undefined && second !== undefined) {
    covered.push(...decorationExtent(style.source, first, second));
  }
  if (style.target !== undefined && last !== undefined && beforeLast !== undefined) {
    covered.push(...decorationExtent(style.target, last, beforeLast));
  }
  const box = boxAround(covered);
  return box === undefined
    ? undefined
    : { x: box.x - 10, y: box.y - 10, width: box.width + 20, height: box.height + 20 };
}

/**
 * The area of a view's image, as Archi exports it: what the view draws with a margin of 10 on
 * every side, or 100 by 100 at the origin for a view that draws nothing.
 */
export function imageBounds(scene: Scene): Bounds {
  const boxes = [
    ...scene.objects.map((object) => object.bounds),
    ...scene.connections.flatMap((connection) => connectionBox(connection) ?? []),
  ];
  if (boxes.length === 0) {
    return { x: 0, y: 0, width: 100, height: 100 };
  }
  const x = Math.floor(Math.min(...boxes.map((box) => box.x)));
  const y = Math.floor(Math.min(...boxes.map((box) => box.y)));
  const right = Math.ceil(Math.max(...boxes.map((box) => box.x + box.width)));
  const bottom = Math.ceil(Math.max(...boxes.map((box) => box.y + box.height)));
  return {
    x: x - IMAGE_MARGIN,
    y: y - IMAGE_MARGIN,
    width: right - x + 2 * IMAGE_MARGIN,
    height: bottom - y + 2 * IMAGE_MARGIN,
  };
}

/**
 * How often the figures of a scene draw each image, by where they find it: an object that shows
 * an image draws it once, and so does a legend for each entry that lists one. A document holds
 * an image as often (`sceneSvgDocument`).
 */
export function sceneImageUses(scene: Scene): Map<string, number> {
  const uses = new Map<string, number>();
  const visit = (element: SvgElement) => {
    if (element.tag === 'image' && typeof element.attributes.href === 'string') {
      uses.set(element.attributes.href, (uses.get(element.attributes.href) ?? 0) + 1);
    }
    element.children?.forEach(visit);
  };
  for (const object of scene.objects) {
    object.figure.shapes.forEach(visit);
  }
  return uses;
}

/** Every image that the figures of a scene draw, by where they find it, each once. */
export function sceneImageHrefs(scene: Scene): string[] {
  return [...sceneImageUses(scene).keys()];
}

/** An element with the images it draws found elsewhere: `hrefs` maps each to its new place. */
function withHrefs(element: SvgElement, hrefs: ReadonlyMap<string, string>): SvgElement {
  const href = element.tag === 'image' ? element.attributes.href : undefined;
  const replaced = typeof href === 'string' ? hrefs.get(href) : undefined;
  return {
    ...element,
    ...(replaced === undefined ? {} : { attributes: { ...element.attributes, href: replaced } }),
    ...(element.children === undefined
      ? {}
      : { children: element.children.map((child) => withHrefs(child, hrefs)) }),
  };
}

/**
 * A view as a standalone SVG document, the image that Archi exports: its area (`imageBounds`) as
 * the view box, at `scale` (1 by default), on `background` if one is given. `hrefs` puts the
 * images of the view elsewhere, such as in data URLs, so that the document holds them.
 */
export function sceneSvgDocument(
  scene: Scene,
  options: {
    readonly scale?: number;
    readonly background?: string;
    readonly hrefs?: ReadonlyMap<string, string>;
  } = {},
): { readonly markup: string; readonly bounds: Bounds } {
  const bounds = imageBounds(scene);
  const scale = options.scale ?? 1;
  const document = svgElement(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      width: bounds.width * scale,
      height: bounds.height * scale,
      viewBox: `${String(bounds.x)} ${String(bounds.y)} ${String(bounds.width)} ${String(bounds.height)}`,
    },
    [
      ...(options.background === undefined
        ? []
        : [svgElement('rect', { ...bounds, fill: options.background })]),
      ...drawScene(scene),
    ],
  );
  return {
    markup: svgMarkup(options.hrefs === undefined ? document : withHrefs(document, options.hrefs)),
    bounds,
  };
}
