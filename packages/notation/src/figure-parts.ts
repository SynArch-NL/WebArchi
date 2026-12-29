// What the figures of the notation share: their types, and the parts they are drawn with, ported
// from Archi (MIT, THIRD_PARTY_NOTICES.md), in com.archimatetool.editor/…/diagram/figures/:
//   AbstractDiagramModelObjectFigure          applyLineWidthOffset, setLineStyle
//   AbstractTextControlContainerFigure        calculateTextControlBounds, text margins, and
//                                             getFigurePositionFromTextPosition
//   elements/DeliverableFigure                getFigurePath (the wave of a deliverable)
//   IconicDelegate                            drawIcon: where an image goes, and the cover fill
// and the arcs of SWT's `Path.addArc`, rebuilt from their documented behaviour.
//
// Archi draws with SWT on pixels; SVG draws on the edges between pixels. A line of width w that
// Archi draws inside the bounds lies here at w / 2 inside them, which covers the same pixels. A
// figure that Archi draws on its bounds as they are moves half a pixel (`onPixels`).

import type { LegendOptions } from '@webarchi/core';

import type { Corner } from './anchors.ts';
import { toInt, type Bounds } from './geometry.ts';
import { pathData, svgElement, type SvgElement } from './svg.ts';
import {
  TEXT_ALIGNMENT_CENTER,
  TEXT_ALIGNMENT_LEFT,
  TEXT_ALIGNMENT_RIGHT,
  TEXT_POSITION_CENTRE,
  TEXT_POSITION_TOP,
  type Font,
  type LabelBox,
} from './text.ts';

/** The style of a figure with Archi's defaults applied. */
export interface FigureStyle {
  readonly fillColour: string;
  readonly lineColour: string;
  /** Fill opacity, 0 to 255. */
  readonly alpha: number;
  /** Line opacity, 0 to 255. */
  readonly lineAlpha: number;
  readonly lineWidth: number;
  /** 0 solid, 1 dashed, 2 dotted, 3 none. */
  readonly lineStyle: number;
  readonly iconColour: string;
  readonly iconVisible: boolean;
  readonly font: Font;
  readonly fontColour: string;
  readonly textAlignment: number;
  readonly textPosition: number;
  /** The direction of the gradient: -1 none, 0 top, 1 left, 2 right, 3 bottom. */
  readonly gradient: number;
  /** Drawn faded, as Archi draws what the viewpoint of its view does not allow. */
  readonly ghosted: boolean;
}

/** What a figure is drawn from. */
export interface FigureInput {
  /** The class of the diagram object, for example `DiagramModelArchimateObject`. */
  readonly objectClass: string;
  /** The class of the element that the object shows, if any, for example `BusinessProcess`. */
  readonly elementClass?: string;
  /** Archi's figure type of an element: 0 a box with an icon, 1 the element's own shape. */
  readonly figureType: number;
  /** The absolute bounds, with the default size already applied (see `defaultSize`). */
  readonly bounds: Bounds;
  readonly style: FigureStyle;
  /** The text of the label: the name, or the content of a note. */
  readonly text: string;
  /** The border type of a group (0 tabbed, 1 rectangle) or a note (0 dog-ear, 1 rectangle, 2 none). */
  readonly borderType?: number;
  /** The type of a junction: `and` or `or`. */
  readonly junctionType?: string;
  /** The image that the object shows, if it has one that could be loaded. */
  readonly image?: FigureImage;
  /** The class of the view that a view reference refers to, for its icon. */
  readonly referencedClass?: string;
  /** The border colour of an image object; without it, no border. */
  readonly borderColour?: string;
  /** The legend that a note shows, if it is a legend: a note with the feature `legend`. */
  readonly legend?: FigureLegend;
}

/** One row of a legend: a class, or a specialization, with its label and the colour of its icon. */
export interface LegendEntry {
  /** The class, or the ID of the specialization, that the row stands for. */
  readonly key: string;
  readonly label: string;
  /** The class whose icon the row shows: the concept's, or the specialization's concept class. */
  readonly iconClass: string;
  /** The fill of the icon, by the legend's colour scheme; none for the scheme None. */
  readonly background?: string;
  /** The image of a specialization, which the row shows instead of the class's icon. */
  readonly imagePath?: string;
}

/** An image of the model, loaded, for a specialization's icon. */
export interface LegendImage {
  readonly href: string;
  readonly width: number;
  readonly height: number;
}

/** What a legend's figure draws: its entries, its options, and the images of specializations. */
export interface FigureLegend {
  readonly entries: readonly LegendEntry[];
  readonly options: LegendOptions;
  /** The images of the model that loaded, by their path. */
  readonly images?: ReadonlyMap<string, LegendImage>;
}

/** An image that a figure shows (`IIconic`): its source, natural size, and position. */
export interface FigureImage {
  readonly href: string;
  readonly width: number;
  readonly height: number;
  /** Archi's image position: 0 to 8 from the top left to the bottom right, 9 to fill. */
  readonly position: number;
}

/** How far an image moves at each side of its area (`IconicDelegate.setOffsets`). */
export interface ImageOffsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/** Where a figure draws its image, as each figure of Archi calls `drawIconImage`. */
export interface ImagePlacement {
  /** The area that positions the image. */
  readonly area: Bounds;
  /** The bounds that clip the image, and that an image in the fill position covers. */
  readonly clip: Bounds;
  readonly offsets?: ImageOffsets;
  /**
   * How many of the figure's shapes come before the image (1 by default). Archi draws the image
   * between the fill and the outline of the figure, so the last of them is split: its fill below
   * the image, its outline above it.
   */
  readonly after?: number;
  /** Whether the last shape before the image is split (true by default). */
  readonly split?: boolean;
}

export const IMAGE_POSITION_TOP_RIGHT = 2;
export const IMAGE_POSITION_FILL = 9;

/** How connections meet a figure: Archi's orthogonal anchor with its corner, or an ellipse. */
export type FigureAnchor =
  { readonly kind: 'orthogonal'; readonly corner: Corner } | { readonly kind: 'ellipse' };

export interface Figure {
  /** The drawing of the figure, without its label, in absolute coordinates. */
  readonly shapes: readonly SvgElement[];
  readonly anchor: FigureAnchor;
  /** Where the label goes, if the figure has one. */
  readonly label?: LabelBox;
  /** `archi` when drawn as Archi draws it; `placeholder` when the notation lacks the figure yet. */
  readonly fidelity: 'archi' | 'placeholder';
  /** Where an image goes; without it, in the whole bounds after the first shape. */
  readonly image?: ImagePlacement;
}

export const LINE_STYLE_SOLID = 0;
export const LINE_STYLE_DASHED = 1;
export const LINE_STYLE_DOTTED = 2;
export const LINE_STYLE_NONE = 3;

export const NO_CORNER: Corner = { width: 0, height: 0 };
export const ROUNDED_ARC: Corner = { width: 20, height: 20 };

/**
 * The style of an object that the viewpoint of its view does not allow, as Archi draws a disabled
 * figure (`AbstractDiagramModelObjectFigure.getAlpha`, `getLineAlpha`, `getIconColor`, and the
 * disabled text of draw2d, rebuilt): fill and line at an alpha of at most 100, the icon light grey,
 * and the text grey. Archi's image of the kitchen sink's viewpoint view shows the grey of the icon
 * (`kitchen-sink/id-view-viewpoint.png` of tests/gui/fixtures/archi-images/), and the one that
 * `GHOSTED_LINE` of scene.ts names shows the grey of the text (#312).
 */
export function ghost(style: FigureStyle): FigureStyle {
  return {
    ...style,
    alpha: Math.min(100, style.alpha),
    lineAlpha: 100,
    iconColour: '#c0c0c0',
    fontColour: '#a0a0a0',
    ghosted: true,
  };
}

/**
 * The gradient of a fill (`FigureUtils.createGradient`): from the fill colour to white, in the
 * direction of the style, past the far side by 15% so that it does not reach pure white. It spans
 * the box of the shape it fills.
 */
export function gradientOf(style: FigureStyle): { id: string; definition: SvgElement } | undefined {
  if (style.gradient < 0 || style.gradient > 3) {
    return undefined;
  }
  const vectors: Readonly<Record<number, readonly [number, number, number, number]>> = {
    0: [0, 0, 0, 1.15],
    1: [0, 0, 1.15, 0],
    2: [1, 0, -0.15, 0],
    3: [0, 1, 0, -0.15],
  };
  const [x1, y1, x2, y2] = vectors[style.gradient] ?? [0, 0, 0, 1.15];
  const id = `webarchi-gradient-${String(style.gradient)}-${style.fillColour.replace('#', '')}`;
  return {
    id,
    definition: svgElement('defs', {}, [
      svgElement('linearGradient', { id, x1, y1, x2, y2 }, [
        svgElement('stop', { offset: 0, 'stop-color': style.fillColour }),
        svgElement('stop', { offset: 1, 'stop-color': '#ffffff' }),
      ]),
    ]),
  };
}

/** The fill of the fill colour: the colour itself, or its gradient. */
function fillPaint(style: FigureStyle, fill: string): string {
  const gradient = fill === style.fillColour ? gradientOf(style) : undefined;
  return gradient === undefined ? fill : `url(#${gradient.id})`;
}

/** The text margin of Archi's text control. */
export const TEXT_MARGIN = 4;

export type Attributes = Record<string, string | number | undefined>;

/** The rectangle that Archi draws a figure's outline on (`applyLineWidthOffset`), in SVG terms. */
export function outlineRect(bounds: Bounds, lineWidth: number, outline = true): Bounds {
  if (!outline || bounds.width < 5 || bounds.height < 5) {
    return bounds;
  }
  return {
    x: bounds.x + lineWidth / 2,
    y: bounds.y + lineWidth / 2,
    width: bounds.width - lineWidth,
    height: bounds.height - lineWidth,
  };
}

/**
 * The rectangle of `applyLineWidthOffset` as Archi draws an image in it, in SVG terms: the bounds
 * less the line width, translated by half of it, rounded down to a whole pixel, as Archi does at
 * scale 1 (for a line width of 3 since 5.12).
 */
export function imageRect(bounds: Bounds, lineWidth: number, outline = true): Bounds {
  if (!outline || bounds.width < 5 || bounds.height < 5) {
    return bounds;
  }
  const offset = Math.floor(lineWidth / 2);
  return {
    x: bounds.x + offset,
    y: bounds.y + offset,
    width: bounds.width - lineWidth,
    height: bounds.height - lineWidth,
  };
}

/**
 * The bounds of a figure as Archi draws an image in them after `applyLineWidthOffset`: that call
 * translates the graphics too, by half an odd line width, rounded down at scale 1, so with a line
 * width of 3 the image lies 1 pixel right of and below the bounds, and so does its clip. An even
 * line width shrinks the rectangle of the outline instead and translates nothing.
 */
export function movedBounds(bounds: Bounds, lineWidth: number, outline = true): Bounds {
  if (!outline || lineWidth % 2 === 0 || bounds.width < 5 || bounds.height < 5) {
    return bounds;
  }
  const offset = Math.floor(lineWidth / 2);
  return { ...bounds, x: bounds.x + offset, y: bounds.y + offset };
}

/**
 * The size of an image in one of the nine positions: its natural size, or, when it is larger than
 * the bounds that show it, scaled down to fit in them with its aspect ratio (#215). The side that
 * limits it takes the bounds' size exactly, the other its proportion, rounded. Archi draws it at
 * its natural size and clips it (`IconicDelegate` without a maximum size), so that a large image,
 * such as a specialization's picture, shows as a small part of itself; WebArchi deviates
 * deliberately, at the user's request of 2026-11-25. The model's data does not change. Bounds
 * without room give no size.
 */
export function fittedImageSize(
  image: { readonly width: number; readonly height: number },
  bounds: { readonly width: number; readonly height: number },
): { readonly width: number; readonly height: number } {
  if (bounds.width <= 0 || bounds.height <= 0) {
    return { width: 0, height: 0 };
  }
  if (image.width <= bounds.width && image.height <= bounds.height) {
    return { width: image.width, height: image.height };
  }
  return image.width * bounds.height >= image.height * bounds.width
    ? {
        width: bounds.width,
        height: Math.max(1, Math.round((image.height * bounds.width) / image.width)),
      }
    : {
        width: Math.max(1, Math.round((image.width * bounds.height) / image.height)),
        height: bounds.height,
      };
}

/**
 * Where an image in one of the nine positions can lie whole: its area within the clip bounds, less
 * the offsets of the sides that the position lies against, as Archi moves an image by the offset of
 * a side only in the positions at that side (`IconicDelegate.drawIcon`).
 */
function imageRoom(area: Bounds, clip: Bounds, offsets: ImageOffsets, position: number): Bounds {
  const column = position % 3;
  const row = Math.floor(position / 3);
  const left = Math.max(area.x + (column === 0 ? Math.max(0, offsets.left) : 0), clip.x);
  const top = Math.max(area.y + (row === 0 ? Math.max(0, offsets.top) : 0), clip.y);
  const right = Math.min(
    area.x + area.width + (column === 2 ? Math.min(0, offsets.right) : 0),
    clip.x + clip.width,
  );
  const bottom = Math.min(
    area.y + area.height + (row === 2 ? Math.min(0, offsets.bottom) : 0),
    clip.y + clip.height,
  );
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** The top left of an image of a size in one of the nine positions of its room. */
function placedInRoom(
  room: Bounds,
  size: { readonly width: number; readonly height: number },
  position: number,
): readonly [number, number] {
  const column = position % 3;
  const row = Math.floor(position / 3);
  const x =
    column === 0
      ? room.x
      : column === 1
        ? room.x + toInt((room.width - size.width) / 2)
        : room.x + room.width - size.width;
  const y =
    row === 0
      ? room.y
      : row === 1
        ? room.y + toInt((room.height - size.height) / 2)
        : room.y + room.height - size.height;
  return [x, y];
}

/**
 * The image of a figure as `IconicDelegate.drawIcon` draws it: in one of nine positions of its
 * area, moved by the offsets of that side, or covering the clip bounds in the fill position; always
 * clipped to those bounds, and always opaque. In the nine positions it has its natural size, or,
 * larger than the room it has there, the size that fits in it (`fittedImageSize`, `imageRoom`; a
 * deviation from Archi).
 */
export function imageShapes(image: FigureImage, placement: ImagePlacement): SvgElement[] {
  const { area, clip } = placement;
  const offsets = placement.offsets ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const room =
    image.position === IMAGE_POSITION_FILL
      ? undefined
      : imageRoom(area, clip, offsets, image.position);
  let { width, height } = room === undefined ? image : fittedImageSize(image, room);
  // An image scaled down lies in the room that it was fitted to; one at its natural size where
  // Archi puts it.
  const scaled = room !== undefined && (width !== image.width || height !== image.height);
  const left = area.x + offsets.left;
  const centre = area.x + toInt((area.width - width) / 2);
  const right = area.x + area.width - width + offsets.right;
  const top = area.y + offsets.top;
  const middle = area.y + toInt((area.height - height) / 2);
  const bottom = area.y + area.height - height + offsets.bottom;
  const positions: readonly (readonly [number, number])[] = [
    [left, top],
    [centre, top],
    [right, top],
    [left, middle],
    [centre, middle],
    [right, middle],
    [left, bottom],
    [centre, bottom],
    [right, bottom],
  ];
  let [x, y] = scaled
    ? placedInRoom(room, { width, height }, image.position)
    : (positions[image.position] ?? [area.x, area.y]);
  if (image.position === IMAGE_POSITION_FILL) {
    // The cover fill, in Java's float arithmetic.
    const imageRatio = Math.fround(image.width / image.height);
    const figureRatio = Math.fround(clip.width / clip.height);
    width = toInt(imageRatio < figureRatio ? clip.width : Math.fround(clip.height * imageRatio));
    height = toInt(imageRatio < figureRatio ? Math.fround(clip.width / imageRatio) : clip.height);
    x = clip.x - toInt(width / 2) + toInt(clip.width / 2);
    y = clip.y - toInt(height / 2) + toInt(clip.height / 2);
  }
  return [
    svgElement(
      'svg',
      { x: clip.x, y: clip.y, width: clip.width, height: clip.height, overflow: 'hidden' },
      [
        svgElement('image', {
          x: x - clip.x,
          y: y - clip.y,
          width: Math.max(0, width),
          height: Math.max(0, height),
          href: image.href,
          preserveAspectRatio: 'none',
        }),
      ],
    ),
  ];
}

const STROKE_ATTRIBUTES: ReadonlySet<string> = new Set([
  'stroke-width',
  'stroke-opacity',
  'stroke-dasharray',
  'stroke-linecap',
  'stroke-linejoin',
]);

/** The attributes of an element without the given ones. */
const without = (
  attributes: SvgElement['attributes'],
  drop: (name: string) => boolean,
): Record<string, string | number> =>
  Object.fromEntries(Object.entries(attributes).filter(([name]) => !drop(name)));

/** The fill of a shape without its outline, or nothing if it has no fill. */
function fillPart(shape: SvgElement): SvgElement | undefined {
  if (shape.tag === 'g') {
    const children = (shape.children ?? []).flatMap((child) => fillPart(child) ?? []);
    return children.length === 0 ? undefined : { ...shape, children };
  }
  if (shape.attributes.fill === 'none') {
    return undefined;
  }
  const attributes = {
    ...without(shape.attributes, (name) => STROKE_ATTRIBUTES.has(name)),
    stroke: 'none',
  };
  return { ...shape, attributes };
}

/** The outline of a shape without its fill, or nothing if it has no outline. */
function outlinePart(shape: SvgElement): SvgElement | undefined {
  if (shape.tag === 'g') {
    const children = (shape.children ?? []).flatMap((child) => outlinePart(child) ?? []);
    return children.length === 0 ? undefined : { ...shape, children };
  }
  const { stroke } = shape.attributes;
  if (stroke === undefined || stroke === 'none') {
    return undefined;
  }
  const attributes = {
    ...without(shape.attributes, (name) => name === 'fill-opacity'),
    fill: 'none',
  };
  return { ...shape, attributes };
}

/** The shapes of a figure with its image put where its placement says. */
export function withImage(
  shapes: readonly SvgElement[],
  image: readonly SvgElement[],
  placement: ImagePlacement,
): SvgElement[] {
  const after = Math.min(placement.after ?? 1, shapes.length);
  const before = shapes.slice(0, after);
  const rest = shapes.slice(after);
  const last = before.at(-1);
  if (placement.split === false || last === undefined) {
    return [...before, ...image, ...rest];
  }
  const fill = fillPart(last);
  const outline = outlinePart(last);
  return [
    ...before.slice(0, -1),
    ...(fill === undefined ? [] : [fill]),
    ...image,
    ...(outline === undefined ? [] : [outline]),
    ...rest,
  ];
}

/** Draw2d's `Rectangle.shrink`: in by `amount` on every side. */
export function shrink(bounds: Bounds, amount: number): Bounds {
  return {
    x: bounds.x + amount,
    y: bounds.y + amount,
    width: bounds.width - 2 * amount,
    height: bounds.height - 2 * amount,
  };
}

/**
 * The part of a figure's bounds that its own shape takes, so that the shape keeps its proportions
 * (`getFigurePositionFromTextPosition`): `ratio` wide for each unit of height, moved away from the
 * text.
 */
export function figurePosition(rect: Bounds, ratio: number, style: FigureStyle): Bounds {
  if (rect.height * ratio <= rect.width) {
    const width = toInt(rect.height * ratio);
    const x =
      style.textAlignment === TEXT_ALIGNMENT_CENTER
        ? rect.x + toInt((rect.width - width) / 2)
        : style.textAlignment === TEXT_ALIGNMENT_LEFT
          ? rect.x + rect.width - width
          : rect.x;
    return { ...rect, x, width };
  }
  const height = toInt(rect.width / ratio);
  const y =
    style.textPosition === TEXT_POSITION_TOP
      ? rect.y + rect.height - height
      : style.textPosition === TEXT_POSITION_CENTRE
        ? rect.y + toInt((rect.height - height) / 2)
        : rect.y;
  return { ...rect, y, height };
}

export function opacity(value: number): number | undefined {
  return value >= 255 ? undefined : Math.max(0, value) / 255;
}

/** The dashes of an outline (`setLineStyle`). */
export function dash(style: FigureStyle): string | undefined {
  return style.lineStyle === LINE_STYLE_DASHED
    ? '8 4'
    : style.lineStyle === LINE_STYLE_DOTTED
      ? '2 4'
      : undefined;
}

/** The paint of a part: `fill` is a colour or `none`; the outline follows the line style. */
export function paint(style: FigureStyle, fill: string, outline = true): Attributes {
  const stroke = outline && style.lineStyle !== LINE_STYLE_NONE;
  return {
    fill: fillPaint(style, fill),
    'fill-opacity': fill === 'none' ? undefined : opacity(style.alpha),
    stroke: stroke ? style.lineColour : 'none',
    'stroke-width': stroke ? style.lineWidth : undefined,
    'stroke-opacity': stroke ? opacity(style.lineAlpha) : undefined,
    'stroke-dasharray': stroke ? dash(style) : undefined,
  };
}

/** The paint of a filled part without an outline. */
export function fillOnly(style: FigureStyle, fill = style.fillColour): Attributes {
  return { fill: fillPaint(style, fill), 'fill-opacity': opacity(style.alpha), stroke: 'none' };
}

/** The paint of an outline: solid and always drawn, as the own figures of elements draw it. */
export function strokeOnly(style: FigureStyle, width = style.lineWidth): Attributes {
  return {
    fill: 'none',
    stroke: style.lineColour,
    'stroke-width': width,
    'stroke-opacity': opacity(style.lineAlpha),
  };
}

export function rectShape(rect: Bounds, attributes: Attributes, arc = NO_CORNER): SvgElement {
  return svgElement('rect', {
    x: rect.x,
    y: rect.y,
    width: Math.max(0, rect.width),
    height: Math.max(0, rect.height),
    rx: arc.width > 0 ? arc.width / 2 : undefined,
    ry: arc.height > 0 ? arc.height / 2 : undefined,
    ...attributes,
  });
}

export function pathShape(parts: readonly (string | number)[], attributes: Attributes): SvgElement {
  return svgElement('path', { d: pathData(parts), ...attributes });
}

/** The ellipse in a box, as SWT's ovals and full arcs. */
export function ellipseShape(rect: Bounds, attributes: Attributes): SvgElement {
  return svgElement('ellipse', {
    cx: rect.x + rect.width / 2,
    cy: rect.y + rect.height / 2,
    rx: Math.max(0, rect.width / 2),
    ry: Math.max(0, rect.height / 2),
    ...attributes,
  });
}

/**
 * The shapes of a figure that Archi draws on its bounds as they are, not on an outline rectangle:
 * moved half a pixel for an odd line width, so that a line covers the pixels that Archi's covers.
 */
export function onPixels(shapes: readonly SvgElement[], lineWidth: number): SvgElement[] {
  return lineWidth % 2 === 1
    ? [svgElement('g', { transform: 'translate(0.5 0.5)' }, shapes)]
    : [...shapes];
}

/**
 * The path of an arc of the ellipse in the box (x, y, width, height), as SWT's `Path.addArc`:
 * from `start` degrees (0 at three o'clock), counter-clockwise for a positive `extent`. In the
 * middle of a path, `join` is `L`: SWT connects an arc to the point before it.
 */
export function arcParts(
  x: number,
  y: number,
  width: number,
  height: number,
  start: number,
  extent: number,
  join: 'M' | 'L' = 'M',
): (string | number)[] {
  const rx = width / 2;
  const ry = height / 2;
  const at = (degrees: number) => ({
    x: x + rx + rx * Math.cos((degrees * Math.PI) / 180),
    y: y + ry - ry * Math.sin((degrees * Math.PI) / 180),
  });
  const from = at(start);
  const to = at(start + extent);
  return [
    join,
    from.x,
    from.y,
    'A',
    rx,
    ry,
    0,
    Math.abs(extent) > 180 ? 1 : 0,
    extent > 0 ? 0 : 1,
    to.x,
    to.y,
  ];
}

/** The outline of a deliverable in a box, with a wave at its bottom (`getFigurePath`). */
export function waveParts(rect: Bounds, curve: number, inset: number): (string | number)[] {
  const { x, y, width, height } = rect;
  const bottom = y + height;
  const right = x + width;
  const curveY = bottom - curve;
  return [
    'M',
    x + inset,
    y + inset,
    'L',
    x + inset,
    curveY - 1,
    'Q',
    x + toInt(width / 4),
    bottom + curve - inset,
    x + toInt(width / 2) + 1,
    curveY,
    'Q',
    right - toInt(width / 4),
    curveY - curve - 1,
    right - inset,
    curveY,
    'L',
    x + width - inset,
    y + inset,
    'Z',
  ];
}

export function labelBox(
  bounds: Bounds,
  style: FigureStyle,
  marginWidth = TEXT_MARGIN,
  marginHeight = TEXT_MARGIN,
): LabelBox {
  return {
    bounds,
    marginWidth,
    marginHeight,
    alignment: style.textAlignment,
    position: style.textPosition,
  };
}

/**
 * The text box of Archi's text control (`calculateTextControlBounds` without a delegate): with
 * the text at the top, narrower for the icon on the side of the text.
 */
export function textBoxWithIcon(
  input: FigureInput,
  iconOffset: number,
  marginHeight = TEXT_MARGIN,
): LabelBox {
  const { bounds, style } = input;
  let { x, width } = bounds;
  if (iconOffset > 0 && style.iconVisible && style.textPosition === TEXT_POSITION_TOP) {
    const offset = iconOffset - TEXT_MARGIN;
    if (style.textAlignment === TEXT_ALIGNMENT_CENTER) {
      x += offset;
      width -= offset * 2;
    } else if (style.textAlignment === TEXT_ALIGNMENT_RIGHT) {
      width -= offset;
    }
  }
  return labelBox(
    { x, y: bounds.y, width, height: bounds.height },
    style,
    TEXT_MARGIN,
    marginHeight,
  );
}
