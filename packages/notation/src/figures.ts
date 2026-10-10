// The figures of diagram objects as drawing primitives, ported from Archi (MIT,
// THIRD_PARTY_NOTICES.md), in com.archimatetool.editor/…/diagram/figures/:
//   AbstractDiagramModelObjectFigure          applyLineWidthOffset, getFillColor, getLineColor
//   AbstractTextControlContainerFigure        calculateTextControlBounds, text margins
//   RectangleFigureDelegate, RoundedRectangleFigureDelegate (arc 20 by 20)
//   elements/ProcessFigureDelegate, ServiceFigureDelegate, BoxFigureDelegate
//   elements/DeviceFigure, ApplicationComponentFigure (figure type 1), JunctionFigure
//   elements/*Figure                          which delegate figure type 0 uses
//   elements/AbstractMotivationFigure         figure type 0 of motivation elements (an octagon)
//   elements/GroupingFigure                   figure type 0 of a grouping, and its text box
//   diagram/GroupFigure, diagram/NoteFigure
// and the default sizes of com.archimatetool.editor/…/ui/factory/**/*UIProvider (getDefaultSize).
//
// Archi draws with SWT on pixels; SVG draws on the edges between pixels. A line of width w that
// Archi draws inside the bounds lies here at w / 2 inside them, which covers the same pixels.
// Not yet here (iteration 8): the own figures (figure type 1) of the other element types (they
// are drawn as a rectangle and marked `placeholder`), gradients, images, and the figures of
// sketch and canvas views.

import {
  darkerColour,
  defaultFillColour,
  defaultLineColour,
  derivedLineColour,
} from './colours.ts';
import { toInt, type Bounds } from './geometry.ts';
import { iconOf } from './icons.ts';
import type { Corner } from './anchors.ts';
import { pathData, svgElement, type SvgElement } from './svg.ts';
import {
  DEFAULT_FONT,
  TEXT_ALIGNMENT_CENTER,
  TEXT_ALIGNMENT_RIGHT,
  TEXT_POSITION_TOP,
  parseFont,
  type Font,
  type LabelBox,
  type TextMeasure,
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
}

/** The parts of a diagram object that its style comes from (a subset of the core model). */
export interface StyledObject {
  readonly eClass: string;
  readonly fillColor?: string;
  readonly lineColor?: string;
  readonly alpha?: number;
  readonly lineWidth?: number;
  readonly font?: string;
  readonly fontColor?: string;
  readonly textAlignment?: number;
  readonly textPosition?: number;
  readonly imagePath?: string;
  readonly features?: readonly { readonly name: string; readonly value: string }[];
}

const LINE_STYLE_SOLID = 0;
const LINE_STYLE_DASHED = 1;
const LINE_STYLE_DOTTED = 2;
const LINE_STYLE_NONE = 3;
const ICON_VISIBLE_ALWAYS = 1;
const ICON_VISIBLE_NEVER = 2;

function feature(object: StyledObject, name: string): string | undefined {
  return object.features?.find((candidate) => candidate.name === name)?.value;
}

function integerFeature(object: StyledObject, name: string, defaultValue: number): number {
  const value = Number(feature(object, name));
  return Number.isInteger(value) ? value : defaultValue;
}

const isSet = (value: string | undefined): value is string =>
  value !== undefined && value.trim() !== '';

/**
 * The style of a diagram object, with Archi's defaults: the fill colour of its element class
 * (`elementClass`) or of its own class, and a line colour derived from the fill colour unless the
 * object says otherwise (`deriveElementLineColor`).
 */
export function resolveStyle(object: StyledObject, elementClass?: string): FigureStyle {
  const colourClass = elementClass ?? object.eClass;
  const fillColour = isSet(object.fillColor) ? object.fillColor : defaultFillColour(colourClass);
  const deriveLineColour = feature(object, 'deriveElementLineColor') !== 'false';
  const lineColour = deriveLineColour
    ? derivedLineColour(fillColour)
    : isSet(object.lineColor)
      ? object.lineColor
      : defaultLineColour(colourClass);
  const iconVisibility = integerFeature(object, 'iconVisible', 0);
  const iconColour = feature(object, 'iconColor');
  // A grouping is dashed unless it says otherwise (GroupingUIProvider.getDefaultFeatureValue).
  const lineStyle = integerFeature(
    object,
    'lineStyle',
    elementClass === 'Grouping' ? LINE_STYLE_DASHED : -1,
  );
  return {
    fillColour,
    lineColour,
    alpha: object.alpha ?? 255,
    lineAlpha: integerFeature(object, 'lineAlpha', 255),
    lineWidth: object.lineWidth ?? 1,
    lineStyle:
      lineStyle >= LINE_STYLE_SOLID && lineStyle <= LINE_STYLE_NONE ? lineStyle : LINE_STYLE_SOLID,
    iconColour: isSet(iconColour) ? iconColour : '#000000',
    iconVisible:
      iconVisibility === ICON_VISIBLE_ALWAYS ||
      (iconVisibility !== ICON_VISIBLE_NEVER && !isSet(object.imagePath)),
    font: isSet(object.font) ? parseFont(object.font) : DEFAULT_FONT,
    fontColour: isSet(object.fontColor) ? object.fontColor : '#000000',
    textAlignment: object.textAlignment ?? TEXT_ALIGNMENT_CENTER,
    textPosition: object.textPosition ?? TEXT_POSITION_TOP,
  };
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

const NO_CORNER: Corner = { width: 0, height: 0 };
const ROUNDED_ARC: Corner = { width: 20, height: 20 };

const ROUNDED_FIGURE_0 = new Set(
  ['Business', 'Application', 'Technology']
    .flatMap((layer) =>
      ['Process', 'Function', 'Interaction', 'Event', 'Service'].map((kind) => layer + kind),
    )
    .concat(['ImplementationEvent', 'Capability', 'CourseOfAction', 'ValueStream', 'WorkPackage']),
);
const RECTANGLE_FIGURE_0 = new Set(
  ['Business', 'Application', 'Technology']
    .flatMap((layer) => ['Collaboration', 'Interface'].map((kind) => layer + kind))
    .concat([
      'BusinessActor',
      'BusinessRole',
      'BusinessObject',
      'Contract',
      'Product',
      'ApplicationComponent',
      'DataObject',
      'Artifact',
      'CommunicationNetwork',
      'Device',
      'DistributionNetwork',
      'Equipment',
      'Facility',
      'Material',
      'Node',
      'SystemSoftware',
      'Resource',
      'Deliverable',
      'Gap',
      'Plateau',
      'Location',
      'Representation',
      'Path',
      'Grouping',
    ]),
);
/** The elements whose figure type 0 is the octagon of AbstractMotivationFigure. */
const MOTIVATION_FIGURE_0 = new Set([
  'Stakeholder',
  'Driver',
  'Assessment',
  'Goal',
  'Outcome',
  'Principle',
  'Requirement',
  'Constraint',
  'Meaning',
  'Value',
]);
const MOTIVATION_INSET = 10;
const PROCESSES = new Set(['BusinessProcess', 'ApplicationProcess', 'TechnologyProcess']);
const SERVICES = new Set(['BusinessService', 'ApplicationService', 'TechnologyService']);

/** Archi's default size of an object whose bounds have a width or height of -1. */
export function defaultSize(
  objectClass: string,
  elementClass?: string,
  figureType = 0,
): { width: number; height: number } {
  if (objectClass === 'DiagramModelGroup') {
    return { width: 400, height: 140 };
  }
  if (objectClass === 'DiagramModelNote') {
    return { width: 185, height: 80 };
  }
  if (objectClass === 'DiagramModelImage') {
    return { width: 200, height: 150 };
  }
  if (elementClass === 'Junction') {
    return { width: 15, height: 15 };
  }
  const square =
    figureType === 1 &&
    (elementClass === 'Principle' || elementClass?.endsWith('Function') === true);
  return square ? { width: 55, height: 55 } : { width: 120, height: 55 };
}

/** The rectangle that Archi draws a figure's outline on (`applyLineWidthOffset`), in SVG terms. */
function outlineRect(bounds: Bounds, lineWidth: number, outline: boolean): Bounds {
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

function opacity(value: number): number | undefined {
  return value >= 255 ? undefined : Math.max(0, value) / 255;
}

function dash(style: FigureStyle): string | undefined {
  return style.lineStyle === LINE_STYLE_DASHED
    ? '8 4'
    : style.lineStyle === LINE_STYLE_DOTTED
      ? '2 4'
      : undefined;
}

/** The paint of a filled and outlined part. */
/** The paint of a part: `fill` is a colour or `none`. */
function paint(style: FigureStyle, fill: string, outline = true) {
  const stroke = outline && style.lineStyle !== LINE_STYLE_NONE;
  return {
    fill,
    'fill-opacity': fill === 'none' ? undefined : opacity(style.alpha),
    stroke: stroke ? style.lineColour : 'none',
    'stroke-width': stroke ? style.lineWidth : undefined,
    'stroke-opacity': stroke ? opacity(style.lineAlpha) : undefined,
    'stroke-dasharray': stroke ? dash(style) : undefined,
  };
}

function rectShape(
  rect: Bounds,
  attributes: Record<string, string | number | undefined>,
  arc = NO_CORNER,
) {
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

function pathShape(
  parts: readonly (string | number)[],
  attributes: Record<string, string | number | undefined>,
) {
  return svgElement('path', { d: pathData(parts), ...attributes });
}

/** The text box of Archi's text control (`calculateTextControlBounds` without a delegate). */
function textBoxWithIcon(input: FigureInput, iconOffset: number): LabelBox {
  const { bounds, style } = input;
  const margin = 4;
  let { x, width } = bounds;
  if (iconOffset > 0 && style.iconVisible && style.textPosition === TEXT_POSITION_TOP) {
    const offset = iconOffset - margin;
    if (style.textAlignment === TEXT_ALIGNMENT_CENTER) {
      x += offset;
      width -= offset * 2;
    } else if (style.textAlignment === TEXT_ALIGNMENT_RIGHT) {
      width -= offset;
    }
  }
  return labelBox({ x, y: bounds.y, width, height: bounds.height }, style, margin, margin);
}

function labelBox(
  bounds: Bounds,
  style: FigureStyle,
  marginWidth: number,
  marginHeight: number,
): LabelBox {
  return {
    bounds,
    marginWidth,
    marginHeight,
    alignment: style.textAlignment,
    position: style.textPosition,
  };
}

function iconShapes(input: FigureInput, elementClass: string): SvgElement[] {
  const icon = iconOf(elementClass);
  if (icon === undefined || !input.style.iconVisible) {
    return [];
  }
  const origin = icon.origin(input.bounds);
  return [
    svgElement(
      'g',
      {
        transform: `translate(${origin.x + 0.5} ${origin.y + 0.5})`,
        fill: 'none',
        stroke: input.style.iconColour,
        // Some icons fill a part with the icon colour.
        color: input.style.iconColour,
        'stroke-width': 1,
      },
      icon.draw(),
    ),
  ];
}

/** The octagon of a motivation element in figure type 0 (`createFigurePath`). */
function octagonShape(rect: Bounds, attributes: Record<string, string | number | undefined>) {
  const { x, y, width, height } = rect;
  const inset = MOTIVATION_INSET;
  return pathShape(
    [
      'M',
      x + inset,
      y,
      'L',
      x + width - inset,
      y,
      'L',
      x + width,
      y + inset,
      'L',
      x + width,
      y + height - inset,
      'L',
      x + width - inset,
      y + height,
      'L',
      x + inset,
      y + height,
      'L',
      x,
      y + height - inset,
      'L',
      x,
      y + inset,
      'Z',
    ],
    attributes,
  );
}

/**
 * The text box of a grouping (`calculateTextControlBounds` of GroupingFigure): a little higher at
 * the top, and narrower for its icon only when the text is on the right.
 */
function groupingTextBox(input: FigureInput, iconOffset: number): LabelBox {
  const { bounds, style } = input;
  const margin = 4;
  if (style.textPosition !== TEXT_POSITION_TOP) {
    return labelBox(bounds, style, margin, margin);
  }
  const narrower =
    style.iconVisible && style.textAlignment === TEXT_ALIGNMENT_RIGHT ? iconOffset - margin : 0;
  return labelBox(
    { ...bounds, y: bounds.y + 5 - margin - 3, width: bounds.width - narrower },
    style,
    margin,
    margin,
  );
}

/**
 * Figure type 0: a rectangle, a rounded rectangle, or the octagon of a motivation element, with
 * the icon of the element.
 */
function boxFigure(input: FigureInput, elementClass: string): Figure {
  const { bounds, style } = input;
  const rounded = ROUNDED_FIGURE_0.has(elementClass);
  const motivation = MOTIVATION_FIGURE_0.has(elementClass);
  const known = rounded || motivation || RECTANGLE_FIGURE_0.has(elementClass);
  const arc = rounded ? ROUNDED_ARC : NO_CORNER;
  const outline = style.lineStyle !== LINE_STYLE_NONE;
  const icon = iconOf(elementClass);
  const rect = outlineRect(bounds, style.lineWidth, outline);
  return {
    shapes: [
      motivation
        ? octagonShape(rect, paint(style, style.fillColour))
        : rectShape(rect, paint(style, style.fillColour), arc),
      ...iconShapes(input, elementClass),
    ],
    anchor: { kind: 'orthogonal', corner: arc },
    label:
      elementClass === 'Grouping'
        ? groupingTextBox(input, icon?.offset ?? 20)
        : textBoxWithIcon(input, icon?.offset ?? 20),
    fidelity: known && icon !== undefined ? 'archi' : 'placeholder',
  };
}

/** Figure type 1 of a process: an arrow (`ProcessFigureDelegate`). */
function processFigure(input: FigureInput): Figure {
  const { bounds, style } = input;
  const rect = outlineRect(bounds, style.lineWidth, true);
  const { x, y, width, height } = rect;
  const x1 = x + Math.fround(width * Math.fround(0.7));
  const y1 = y + toInt(height / 5);
  const y2 = y + height - toInt(height / 5);
  const lineOffset = style.lineWidth / 2;
  const text =
    style.textPosition === TEXT_POSITION_TOP
      ? { ...bounds, y: bounds.y + toInt(bounds.height / 5) }
      : bounds;
  return {
    shapes: [
      pathShape(
        [
          'M',
          x,
          y1,
          'L',
          x1,
          y1,
          'L',
          x1,
          y + lineOffset,
          'L',
          x + width,
          y + toInt(height / 2),
          'L',
          x1,
          y + height - lineOffset,
          'L',
          x1,
          y2,
          'L',
          x,
          y2,
          'Z',
        ],
        paint(style, style.fillColour),
      ),
    ],
    anchor: { kind: 'orthogonal', corner: NO_CORNER },
    label: labelBox(text, style, 4, 4),
    fidelity: 'archi',
  };
}

/** Figure type 1 of a service: a rounded rectangle with round ends (`ServiceFigureDelegate`). */
function serviceFigure(input: FigureInput): Figure {
  const { bounds, style } = input;
  const arc = {
    width: Math.min(bounds.height, toInt((bounds.width * 8) / 10)),
    height: bounds.height,
  };
  return {
    shapes: [
      rectShape(outlineRect(bounds, style.lineWidth, true), paint(style, style.fillColour), arc),
    ],
    anchor: { kind: 'orthogonal', corner: arc },
    label: labelBox(bounds, style, 4, 4),
    fidelity: 'archi',
  };
}

const BOX_EDGE = 14;

/** Figure type 1 of a node: a box in perspective (`BoxFigureDelegate`). */
function nodeFigure(input: FigureInput): Figure {
  const { bounds, style } = input;
  const { x, y, width, height } = outlineRect(bounds, style.lineWidth, true);
  const e = BOX_EDGE;
  const outline = [
    'M',
    x,
    y + e,
    'L',
    x + e,
    y,
    'L',
    x + width,
    y,
    'L',
    x + width,
    y + height - e,
    'L',
    x + width - e,
    y + height,
    'L',
    x,
    y + height,
    'Z',
  ];
  // The text box (BoxFigureDelegate.calculateTextControlBounds).
  const iconOffset = 0; // Figure type 1 has no icon.
  const edgeOffset = e + 1;
  let text = { ...bounds };
  if (style.textPosition === TEXT_POSITION_TOP) {
    text = { ...text, y: text.y + e };
  } else if (style.textPosition === 1) {
    text = { ...text, y: text.y + toInt(e / 2) };
  }
  if (style.textAlignment === TEXT_ALIGNMENT_CENTER) {
    text =
      style.textPosition === TEXT_POSITION_TOP
        ? { ...text, x: text.x + iconOffset, width: text.width - iconOffset * 2 - edgeOffset }
        : { ...text, width: text.width - edgeOffset };
  } else if (style.textAlignment === TEXT_ALIGNMENT_RIGHT) {
    text =
      style.textPosition === TEXT_POSITION_TOP
        ? { ...text, width: text.width - (iconOffset + toInt(edgeOffset / 2)) }
        : { ...text, width: text.width - edgeOffset };
  }
  return {
    shapes: [
      pathShape(outline, { ...paint(style, darkerColour(style.fillColour)), stroke: 'none' }),
      rectShape(
        { x, y: y + e, width: width - e, height: height - e },
        {
          ...paint(style, style.fillColour),
          stroke: 'none',
        },
      ),
      pathShape(outline, paint(style, 'none')),
      pathShape(
        [
          'M',
          x,
          y + e,
          'L',
          x + width - e,
          y + e,
          'L',
          x + width,
          y,
          'M',
          x + width - e,
          y + e,
          'L',
          x + width - e,
          y + height,
        ],
        paint(style, 'none'),
      ),
    ],
    anchor: { kind: 'orthogonal', corner: NO_CORNER },
    label: labelBox(text, style, 4, 4),
    fidelity: 'archi',
  };
}

/** Figure type 1 of a device: a screen on a stand (`DeviceFigure`). */
function deviceFigure(input: FigureInput): Figure {
  const { bounds, style } = input;
  const { x, y, width, height } = outlineRect(bounds, style.lineWidth, true);
  const indent = toInt(height / 5);
  const lw = style.lineWidth;
  const top = { x, y, width, height: height - indent + 1 };
  const stand = [
    'M',
    x + lw,
    y + height,
    'L',
    x + 15 + 1,
    y + height - indent + 1,
    'L',
    x + width - 15,
    y + height - indent + 1,
    'L',
    x + width - lw,
    y + height,
    'Z',
  ];
  return {
    shapes: [
      rectShape(top, paint(style, style.fillColour), { width: 30, height: 30 }),
      pathShape(stand, paint(style, darkerColour(style.fillColour))),
    ],
    anchor: { kind: 'orthogonal', corner: NO_CORNER },
    label: labelBox(bounds, style, 4, 4),
    fidelity: 'archi',
  };
}

/** Figure type 1 of an application component: a box with two tabs (`ApplicationComponentFigure`). */
function componentFigure(input: FigureInput): Figure {
  const { bounds, style } = input;
  const { x, y, width, height } = outlineRect(bounds, style.lineWidth, true);
  const indent = 10;
  const darker = darkerColour(style.fillColour);
  return {
    shapes: [
      rectShape(
        { x: x + indent, y, width: width - indent, height },
        { ...paint(style, style.fillColour), stroke: 'none' },
      ),
      pathShape(
        [
          'M',
          x + indent,
          y + 10,
          'L',
          x + indent,
          y,
          'L',
          x + width,
          y,
          'L',
          x + width,
          y + height,
          'L',
          x + indent,
          y + height,
          'L',
          x + indent,
          y + 43,
          'M',
          x + indent,
          y + 23,
          'L',
          x + indent,
          y + 30,
        ],
        paint(style, 'none'),
      ),
      rectShape({ x, y: y + 10, width: indent * 2, height: 13 }, paint(style, darker)),
      rectShape({ x, y: y + 30, width: indent * 2, height: 13 }, paint(style, darker)),
    ],
    anchor: { kind: 'orthogonal', corner: NO_CORNER },
    label: labelBox({ ...bounds, x: bounds.x + 18, width: bounds.width - 18 }, style, 4, 4),
    fidelity: 'archi',
  };
}

const GROUP_TOPBAR_HEIGHT = 18;

/** A group, with a tab unless its border is a rectangle (`GroupFigure`). */
function groupFigure(input: FigureInput, measure: TextMeasure): Figure {
  const { bounds, style } = input;
  const outline = style.lineStyle !== LINE_STYLE_NONE;
  const rect = outlineRect(bounds, style.lineWidth, outline);
  const lineHeight = measure.lineHeight(style.font);
  // The text box sits a little higher at the top: 5 minus the margin minus the font's leading,
  // which is at least 3.
  const text =
    style.textPosition === TEXT_POSITION_TOP ? { ...bounds, y: bounds.y + 5 - 4 - 3 } : bounds;
  const label = labelBox(text, style, 4, 4);
  if (input.borderType === 1) {
    return {
      shapes: [rectShape(rect, paint(style, style.fillColour))],
      anchor: { kind: 'orthogonal', corner: NO_CORNER },
      label,
      fidelity: 'archi',
    };
  }
  let tabWidth = toInt(rect.width / 2);
  let tabHeight = GROUP_TOPBAR_HEIGHT;
  if (style.textPosition === TEXT_POSITION_TOP) {
    const textWidth = Math.ceil(measure.width(input.text, style.font));
    tabWidth = Math.min(Math.max(tabWidth, textWidth + 8), rect.width);
    tabHeight = Math.max(GROUP_TOPBAR_HEIGHT, lineHeight);
  }
  const { x, y, width, height } = rect;
  return {
    shapes: [
      rectShape(
        { x, y, width: tabWidth, height: tabHeight },
        {
          ...paint(style, darkerColour(style.fillColour)),
          stroke: 'none',
        },
      ),
      rectShape(
        { x, y: y + tabHeight, width, height: height - tabHeight },
        paint(style, style.fillColour),
      ),
      pathShape(
        [
          'M',
          x,
          y + tabHeight,
          'L',
          x,
          y,
          'L',
          x + tabWidth - 1,
          y,
          'L',
          x + tabWidth - 1,
          y + tabHeight,
        ],
        paint(style, 'none'),
      ),
    ],
    anchor: { kind: 'orthogonal', corner: NO_CORNER },
    label,
    fidelity: 'archi',
  };
}

/** A note: a dog-ear, a rectangle, or no border (`NoteFigure`). */
function noteFigure(input: FigureInput): Figure {
  const { bounds, style } = input;
  const border = input.borderType ?? 0;
  const outline = border !== 2 && style.lineStyle !== LINE_STYLE_NONE;
  const rect = outlineRect(bounds, style.lineWidth, outline);
  const { x, y, width, height } = rect;
  const shape =
    border === 0
      ? pathShape(
          [
            'M',
            x,
            y,
            'L',
            x + width,
            y,
            'L',
            x + width,
            y + height - 13,
            'L',
            x + width - 13,
            y + height,
            'L',
            x,
            y + height,
            'Z',
          ],
          paint(style, style.fillColour, outline),
        )
      : rectShape(rect, paint(style, style.fillColour, outline));
  return {
    shapes: [shape],
    anchor: { kind: 'orthogonal', corner: NO_CORNER },
    label: labelBox(bounds, style, 5, 5),
    fidelity: 'archi',
  };
}

/** A junction: a filled circle (and), or an open one (or) (`JunctionFigure`). */
function junctionFigure(input: FigureInput): Figure {
  const { bounds, style } = input;
  const or = input.junctionType === 'or';
  const rect = or ? outlineRect(bounds, style.lineWidth, true) : bounds;
  const ellipse = svgElement('ellipse', {
    cx: rect.x + rect.width / 2,
    cy: rect.y + rect.height / 2,
    rx: rect.width / 2,
    ry: rect.height / 2,
    ...(or
      ? { ...paint(style, 'none'), 'stroke-dasharray': undefined }
      : { fill: style.fillColour, 'fill-opacity': opacity(style.alpha) }),
  });
  return { shapes: [ellipse], anchor: { kind: 'ellipse' }, fidelity: 'archi' };
}

/** A diagram object the notation has no figure for yet: a plain rectangle. */
function placeholderFigure(input: FigureInput): Figure {
  const { bounds, style } = input;
  return {
    shapes: [rectShape(outlineRect(bounds, style.lineWidth, true), paint(style, style.fillColour))],
    anchor: { kind: 'orthogonal', corner: NO_CORNER },
    label: labelBox(bounds, style, 4, 4),
    fidelity: 'placeholder',
  };
}

/** The figure of a diagram object. `measure` sizes the tab of a group to its name. */
export function drawFigure(input: FigureInput, measure: TextMeasure): Figure {
  const { objectClass, elementClass, figureType } = input;
  if (objectClass === 'DiagramModelGroup') {
    return groupFigure(input, measure);
  }
  if (objectClass === 'DiagramModelNote') {
    return noteFigure(input);
  }
  if (objectClass !== 'DiagramModelArchimateObject' || elementClass === undefined) {
    return placeholderFigure(input);
  }
  if (elementClass === 'Junction') {
    return junctionFigure(input);
  }
  if (figureType !== 1) {
    return boxFigure(input, elementClass);
  }
  if (PROCESSES.has(elementClass)) {
    return processFigure(input);
  }
  if (SERVICES.has(elementClass)) {
    return serviceFigure(input);
  }
  if (elementClass === 'Node') {
    return nodeFigure(input);
  }
  if (elementClass === 'Device') {
    return deviceFigure(input);
  }
  if (elementClass === 'ApplicationComponent') {
    return componentFigure(input);
  }
  return placeholderFigure(input);
}
