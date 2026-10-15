// The figures of diagram objects as drawing primitives, ported from Archi (MIT,
// THIRD_PARTY_NOTICES.md), in com.archimatetool.editor/…/diagram/figures/:
//   AbstractDiagramModelObjectFigure          getFillColor, getLineColor
//   RectangleFigureDelegate, RoundedRectangleFigureDelegate (arc 20 by 20)
//   elements/JunctionFigure
//   elements/*Figure                          which delegate figure type 0 uses
//   elements/AbstractMotivationFigure         figure type 0 of motivation elements (an octagon)
//   elements/GroupingFigure                   figure type 0 of a grouping, and its text box
//   diagram/GroupFigure, diagram/NoteFigure
//   diagram/LegendFigure                      a legend: a rectangle with its entries (`legend.ts`)
//   diagram/DiagramModelReferenceFigure       a view reference, with the icon of the view's class
//                                             (diagram/ArchimateDiagramModelIconDelegate, the
//                                             SketchModelIconDelegate of …/diagram/sketch/figures/,
//                                             and the CanvasModelIconDelegate of
//                                             com.archimatetool.canvas)
//   diagram/DiagramImageFigure                an image object
//   AbstractDiagramModelObjectFigure          isIconVisible: the icon hides behind an image
// and the default sizes of com.archimatetool.editor/…/ui/factory/**/*UIProvider (getDefaultSize).
// Each figure puts an image where its `drawIconImage` call puts it (`ImagePlacement`).
// The own figures of elements (figure type 1) are in `element-figures.ts`, and the parts that all
// figures share in `figure-parts.ts`.
// Not yet here (iteration 8): the figures of sketch and canvas views.

import {
  darkerColour,
  defaultFillColour,
  defaultLineColour,
  derivedLineColour,
} from './colours.ts';
import { ownFigure } from './element-figures.ts';
import {
  LINE_STYLE_DASHED,
  LINE_STYLE_NONE,
  LINE_STYLE_SOLID,
  NO_CORNER,
  dash,
  gradientOf,
  imageRect,
  imageShapes,
  ROUNDED_ARC,
  labelBox,
  opacity,
  outlineRect,
  paint,
  pathShape,
  rectShape,
  textBoxWithIcon,
  withImage,
  type Figure,
  type FigureInput,
  type FigureStyle,
  type ImagePlacement,
} from './figure-parts.ts';
import { toInt, type Bounds } from './geometry.ts';
import { iconOf } from './icons.ts';
import { legendShapes, type FigureLegend } from './legend.ts';
import { svgElement, type SvgElement } from './svg.ts';
import {
  DEFAULT_FONT,
  TEXT_ALIGNMENT_CENTER,
  TEXT_ALIGNMENT_RIGHT,
  TEXT_POSITION_TOP,
  parseFont,
  type LabelBox,
  type TextMeasure,
} from './text.ts';

export type {
  Figure,
  FigureAnchor,
  FigureImage,
  FigureInput,
  FigureStyle,
  ImageOffsets,
  ImagePlacement,
} from './figure-parts.ts';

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

/** Whether an object's line colour derives from its fill colour (`deriveElementLineColor`). */
export function derivesLineColour(object: StyledObject): boolean {
  return feature(object, 'deriveElementLineColor') !== 'false';
}

/**
 * The style of a diagram object, with Archi's defaults: the fill colour of its element class
 * (`elementClass`) or of its own class, and a line colour derived from the fill colour unless the
 * object says otherwise (`deriveElementLineColor`). By default its icon shows unless it has an
 * image (`hasImage`): one that it shows, from itself or its specialization.
 */
export function resolveStyle(
  object: StyledObject,
  elementClass?: string,
  hasImage = false,
): FigureStyle {
  const colourClass = elementClass ?? object.eClass;
  const fillColour = isSet(object.fillColor) ? object.fillColor : defaultFillColour(colourClass);
  const deriveLineColour = derivesLineColour(object);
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
      (iconVisibility !== ICON_VISIBLE_NEVER && !hasImage),
    font: isSet(object.font) ? parseFont(object.font) : DEFAULT_FONT,
    fontColour: isSet(object.fontColor) ? object.fontColor : '#000000',
    textAlignment: object.textAlignment ?? TEXT_ALIGNMENT_CENTER,
    textPosition: object.textPosition ?? TEXT_POSITION_TOP,
    gradient: integerFeature(object, 'gradient', -1),
    ghosted: false,
  };
}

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
  if (elementClass === 'Grouping') {
    return { width: 400, height: 140 };
  }
  const square =
    figureType === 1 &&
    (elementClass === 'Principle' || elementClass?.endsWith('Function') === true);
  return square ? { width: 55, height: 55 } : { width: 120, height: 55 };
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
  const lineRect = imageRect(bounds, style.lineWidth, outline);
  // RectangleFigureDelegate in the rectangle of its outline; RoundedRectangleFigureDelegate and the
  // grouping in their bounds; the motivation octagon in its rectangle, 5 inside.
  const image: ImagePlacement = motivation
    ? {
        area: {
          x: lineRect.x + MOTIVATION_INSET / 2,
          y: lineRect.y + MOTIVATION_INSET / 2,
          width: lineRect.width - MOTIVATION_INSET,
          height: lineRect.height - MOTIVATION_INSET,
        },
        clip: bounds,
      }
    : rounded || elementClass === 'Grouping'
      ? { area: bounds, clip: bounds }
      : { area: lineRect, clip: lineRect };
  return {
    image,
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
      image: { area: bounds, clip: bounds },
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
    image: tabImage(bounds, tabHeight),
  };
}

/** The image of a figure with a tab: in its bounds, below the tab, after both fills. */
function tabImage(bounds: Bounds, tabHeight: number): ImagePlacement {
  return {
    area: bounds,
    clip: bounds,
    offsets: { top: tabHeight, right: 0, bottom: 0, left: 0 },
    after: 2,
  };
}

/**
 * Figure type 1 of a grouping: a tab as wide as its name, and a box, in one colour, with its line
 * style (`GroupingFigure`).
 */
function groupingFigure(input: FigureInput, measure: TextMeasure): Figure {
  const { bounds, style } = input;
  const outline = style.lineStyle !== LINE_STYLE_NONE;
  const rect = outlineRect(bounds, style.lineWidth, outline);
  // The tab is the width divided by Archi's INSET of 1.4 (a float).
  let tabWidth = toInt(rect.width / Math.fround(1.4));
  let tabHeight = GROUP_TOPBAR_HEIGHT;
  if (style.textPosition === TEXT_POSITION_TOP) {
    const textWidth = Math.ceil(measure.width(input.text, style.font));
    tabWidth = Math.min(Math.max(tabWidth, textWidth + 8), rect.width);
    tabHeight = Math.max(GROUP_TOPBAR_HEIGHT, measure.lineHeight(style.font));
  }
  const { x, y, width, height } = rect;
  return {
    shapes: [
      rectShape(
        { x, y, width: tabWidth, height: tabHeight },
        { ...paint(style, style.fillColour), stroke: 'none' },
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
    label: groupingTextBox(input, 0),
    fidelity: 'archi',
    image: tabImage(bounds, tabHeight),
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
  const area = border === 0 ? bounds : imageRect(bounds, style.lineWidth, outline);
  return {
    shapes: [shape],
    anchor: { kind: 'orthogonal', corner: NO_CORNER },
    label: labelBox(bounds, style, 5, 5),
    fidelity: 'archi',
    image: { area, clip: area },
  };
}

/**
 * A legend (`LegendFigure`): a rectangle in the note's fill and line, whatever its border type,
 * with the legend's entries in its font and font colour; no text, label, or image.
 */
function legendFigure(input: FigureInput, legend: FigureLegend, measure: TextMeasure): Figure {
  const { bounds, style } = input;
  const outline = style.lineStyle !== LINE_STYLE_NONE;
  const rect = outlineRect(bounds, style.lineWidth, outline);
  return {
    shapes: [
      rectShape(rect, paint(style, style.fillColour, outline)),
      ...legendShapes(legend, bounds, style.font, style.fontColour, measure),
    ],
    anchor: { kind: 'orthogonal', corner: NO_CORNER },
    fidelity: 'archi',
  };
}

const DARK_GREY = '#404040';

/** A filled rectangle of SWT's `fillRectangle`: on whole pixels. */
const filledRect = (x: number, y: number, width: number, height: number, fill: string) =>
  svgElement('rect', { x, y, width, height, fill, stroke: 'none' });

/**
 * The icon of a view of the given class, at `origin`, in its own colours: the ArchiMate view's,
 * the sketch's, or the canvas's (the `IIconDelegate` of each).
 */
function viewIcon(viewClass: string | undefined, origin: { x: number; y: number }): SvgElement[] {
  const { x, y } = origin;
  // Lines of SWT on pixels: half a pixel into them.
  const lines = (stroke: string, children: SvgElement[]) =>
    svgElement(
      'g',
      { transform: `translate(${x + 0.5} ${y + 0.5})`, fill: 'none', stroke, 'stroke-width': 1 },
      children,
    );
  const rect = (rx: number, ry: number, width: number, height: number) =>
    svgElement('rect', { x: rx, y: ry, width, height });
  const line = (parts: (string | number)[]) => pathShape(parts, {});
  if (viewClass === 'SketchModel') {
    return [
      filledRect(x, y, 8, 5, '#fff7ad'),
      filledRect(x + 4, y + 8, 8, 5, '#ffd67b'),
      lines(DARK_GREY, [
        rect(0, 0, 8, 5),
        rect(4, 8, 8, 5),
        line(['M', 2, 5, 'L', 2, 11, 'L', 4, 11]),
      ]),
    ];
  }
  if (viewClass === 'CanvasModel') {
    return [
      filledRect(x, y, 14, 12, '#ffffff'),
      filledRect(x, y, 4, 8, '#c8e6f7'),
      filledRect(x, y + 8, 14, 4, '#c8e6f7'),
      lines(DARK_GREY, [
        rect(0, 0, 14, 12),
        line(['M', 0, 8, 'L', 14, 8, 'M', 4, 0, 'L', 4, 8, 'M', 10, 0, 'L', 10, 8]),
      ]),
    ];
  }
  return [
    filledRect(x, y, 5, 5, '#dcf0fa'),
    filledRect(x, y + 9, 5, 5, '#dcf0fa'),
    lines('#1469ab', [
      rect(0, 0, 5, 5),
      rect(0, 9, 5, 5),
      rect(8, 6, 2, 2),
      line(['M', 7, 3, 'L', 13, 3, 'M', 7, 12, 'L', 13, 12, 'M', 11, 7, 'L', 13, 7]),
    ]),
    lines('#c1e8ff', [line(['M', 7, 2, 'L', 13, 2, 'M', 7, 11, 'L', 13, 11])]),
  ];
}

/**
 * A view reference: a rectangle (RectangleFigureDelegate) with the icon of the view it refers to
 * at the top right, and the name of that view (`DiagramModelReferenceFigure`).
 */
function referenceFigure(input: FigureInput): Figure {
  const { bounds, style } = input;
  const outline = style.lineStyle !== LINE_STYLE_NONE;
  const rect = outlineRect(bounds, style.lineWidth, outline);
  const lineRect = imageRect(bounds, style.lineWidth, outline);
  return {
    shapes: [
      rectShape(rect, paint(style, style.fillColour)),
      ...(style.iconVisible
        ? viewIcon(input.referencedClass, {
            x: bounds.x + bounds.width - 18 - style.lineWidth,
            y: bounds.y + 6,
          })
        : []),
    ],
    anchor: { kind: 'orthogonal', corner: NO_CORNER },
    label: textBoxWithIcon(input, 22),
    fidelity: 'archi',
    image: { area: lineRect, clip: lineRect },
  };
}

/**
 * An image object (`DiagramImageFigure`): its image scaled to its bounds at its alpha, white
 * without one, and a border when it has a border colour.
 */
function imageObjectFigure(input: FigureInput): Figure {
  const { bounds, style, image } = input;
  const border = input.borderColour !== undefined && style.lineStyle !== LINE_STYLE_NONE;
  const rect = imageRect(bounds, style.lineWidth, border);
  const shapes: SvgElement[] = [
    image === undefined
      ? filledRect(rect.x, rect.y, Math.max(0, rect.width), Math.max(0, rect.height), '#ffffff')
      : svgElement('image', {
          x: rect.x,
          y: rect.y,
          width: Math.max(0, rect.width),
          height: Math.max(0, rect.height),
          href: image.href,
          preserveAspectRatio: 'none',
          opacity: opacity(style.alpha),
        }),
  ];
  if (border) {
    shapes.push(
      rectShape(outlineRect(bounds, style.lineWidth), {
        fill: 'none',
        stroke: input.borderColour,
        'stroke-width': style.lineWidth,
        'stroke-opacity': opacity(style.lineAlpha),
        'stroke-dasharray': dash(style),
      }),
    );
  }
  return { shapes, anchor: { kind: 'orthogonal', corner: NO_CORNER }, fidelity: 'archi' };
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

/**
 * The figure of a diagram object. `measure` sizes the tab of a group to its name. A figure with
 * a gradient carries its definition first.
 */
export function drawFigure(input: FigureInput, measure: TextMeasure): Figure {
  const figure = withIconImage(input, figureOf(input, measure));
  const gradient = gradientOf(input.style);
  return gradient === undefined || !figure.shapes.some((shape) => usesGradient(shape, gradient.id))
    ? figure
    : { ...figure, shapes: [gradient.definition, ...figure.shapes] };
}

/** The figure with the image of its object, where the figure puts it; a junction shows none. */
function withIconImage(input: FigureInput, figure: Figure): Figure {
  const { image } = input;
  if (
    image === undefined ||
    input.objectClass === 'DiagramModelImage' ||
    input.elementClass === 'Junction'
  ) {
    return figure;
  }
  const placement = figure.image ?? { area: input.bounds, clip: input.bounds };
  return { ...figure, shapes: withImage(figure.shapes, imageShapes(image, placement), placement) };
}

function usesGradient(shape: SvgElement, id: string): boolean {
  return (
    shape.attributes.fill === `url(#${id})` ||
    (shape.children ?? []).some((child) => usesGradient(child, id))
  );
}

function figureOf(input: FigureInput, measure: TextMeasure): Figure {
  const { objectClass, elementClass, figureType } = input;
  if (objectClass === 'DiagramModelGroup') {
    return groupFigure(input, measure);
  }
  if (objectClass === 'DiagramModelNote') {
    return input.legend === undefined
      ? noteFigure(input)
      : legendFigure(input, input.legend, measure);
  }
  if (objectClass === 'DiagramModelReference') {
    return referenceFigure(input);
  }
  if (objectClass === 'DiagramModelImage') {
    return imageObjectFigure(input);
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
  if (elementClass === 'Grouping') {
    return groupingFigure(input, measure);
  }
  return ownFigure(input, elementClass) ?? placeholderFigure(input);
}
