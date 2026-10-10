// What the figures of the notation share: their types, and the parts they are drawn with, ported
// from Archi (MIT, THIRD_PARTY_NOTICES.md), in com.archimatetool.editor/…/diagram/figures/:
//   AbstractDiagramModelObjectFigure          applyLineWidthOffset, setLineStyle
//   AbstractTextControlContainerFigure        calculateTextControlBounds, text margins, and
//                                             getFigurePositionFromTextPosition
//   elements/DeliverableFigure                getFigurePath (the wave of a deliverable)
// and the arcs of SWT's `Path.addArc`, rebuilt from their documented behaviour.
//
// Archi draws with SWT on pixels; SVG draws on the edges between pixels. A line of width w that
// Archi draws inside the bounds lies here at w / 2 inside them, which covers the same pixels. A
// figure that Archi draws on its bounds as they are moves half a pixel (`onPixels`).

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
}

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
 * and the text grey.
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
