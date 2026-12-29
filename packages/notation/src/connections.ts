// The figures of connections: line style and end decorations per relationship type.
//
// Ported from Archi (MIT, THIRD_PARTY_NOTICES.md), in
// com.archimatetool.editor/…/diagram/figures/connections/:
//   ServingConnectionFigure, RealizationConnectionFigure, AssignmentConnectionFigure (BallEndpoint),
//   TriggeringConnectionFigure, FlowConnectionFigure, AggregationConnectionFigure,
//   CompositionConnectionFigure, AssociationConnectionFigure, SpecializationConnectionFigure,
//   AccessConnectionFigure, InfluenceConnectionFigure, AbstractArchimateConnectionFigure
//   (usePlainJunctionDecoration): which decoration at which end, their templates and scales, the
//   dashes, and the fill colours;
//   diagram/LineConnectionFigure: the line style and arrows of a plain connection, from its type.
//
// Rebuilt from their behaviour, without the code of Eclipse draw2d (EPL-2.0): the polyline and
// polygon decorations (the triangle (0,0) (-1,1) (-1,-1) at scale 7 by 3, turned along the last
// segment of the line), and the dashes of a polyline. Archi's image of the kitchen sink's viewpoint
// view shows the size of the triangle, 7 long and 3 to each side (`kitchen-sink/id-view-viewpoint.png`
// of tests/gui/fixtures/archi-images/); how it was first found was not recorded (#312).

import type { Point } from './geometry.ts';
import { svgElement, svgNumber, type SvgElement } from './svg.ts';

/** A decoration at an end of a connection. */
export interface Decoration {
  /** The points of the decoration with the tip at (0, 0), pointing along +x. */
  readonly template: readonly Point[];
  readonly scaleX: number;
  readonly scaleY: number;
  /** A closed polygon or an open polyline. */
  readonly closed: boolean;
  /** For a closed decoration: filled with the line colour, or with white. */
  readonly fill: 'line' | 'white';
  /** A dot instead of a template: the ball of an assignment. */
  readonly ball?: boolean;
}

/** The figure of a connection: its dashes and its decorations. */
export interface ConnectionStyle {
  /** SVG dashes, or none for a solid line. */
  readonly dash?: string | undefined;
  readonly source?: Decoration | undefined;
  readonly target?: Decoration | undefined;
}

const TRIANGLE: readonly Point[] = [
  { x: 0, y: 0 },
  { x: -1, y: 1 },
  { x: -1, y: -1 },
];
const DIAMOND: readonly Point[] = [
  { x: 0, y: 0 },
  { x: -2, y: 2 },
  { x: -4, y: 0 },
  { x: -2, y: -2 },
];
// An open arrow runs from one barb through the tip to the other barb.
const OPEN_TRIANGLE: readonly Point[] = [
  { x: -1, y: 1 },
  { x: 0, y: 0 },
  { x: -1, y: -1 },
];
const HALF_ARROW: readonly Point[] = [
  { x: 0, y: 0 },
  { x: -1, y: -1 },
];

const OPEN_ARROW: Decoration = {
  template: OPEN_TRIANGLE,
  scaleX: 7,
  scaleY: 3,
  closed: false,
  fill: 'line',
};
const FILLED_ARROW: Decoration = {
  template: TRIANGLE,
  scaleX: 7,
  scaleY: 3,
  closed: true,
  fill: 'line',
};
const HOLLOW_TRIANGLE: Decoration = {
  template: TRIANGLE,
  scaleX: 10,
  scaleY: 7,
  closed: true,
  fill: 'white',
};
const HOLLOW_DIAMOND: Decoration = {
  template: DIAMOND,
  scaleX: 5,
  scaleY: 3,
  closed: true,
  fill: 'white',
};
const FILLED_DIAMOND: Decoration = {
  template: DIAMOND,
  scaleX: 5,
  scaleY: 3,
  closed: true,
  fill: 'line',
};
const DIRECTED_ASSOCIATION: Decoration = {
  template: HALF_ARROW,
  scaleX: 9,
  scaleY: 4,
  closed: false,
  fill: 'line',
};
const BALL: Decoration = {
  template: [],
  scaleX: 3,
  scaleY: 3,
  closed: true,
  fill: 'line',
  ball: true,
};

const DOTTED = '2';
const DASHED = '6 3';

const WRITE_ACCESS = 0;
const READ_ACCESS = 1;
const READ_WRITE_ACCESS = 3;

const LINE_DASHED = 2;
const LINE_DOTTED = 4;
const ARROW_FILL_TARGET = 1;
const ARROW_FILL_SOURCE = 8;
const ARROW_HOLLOW_TARGET = 16;
const ARROW_HOLLOW_SOURCE = 32;
const ARROW_LINE_TARGET = 64;
const ARROW_LINE_SOURCE = 128;

const PLAIN_FILLED: Decoration = {
  template: TRIANGLE,
  scaleX: 10,
  scaleY: 6,
  closed: true,
  fill: 'line',
};
const PLAIN_HOLLOW: Decoration = {
  template: TRIANGLE,
  scaleX: 10,
  scaleY: 7,
  closed: true,
  fill: 'white',
};
const PLAIN_LINE: Decoration = {
  template: OPEN_TRIANGLE,
  scaleX: 8,
  scaleY: 5,
  closed: false,
  fill: 'line',
};

/** The arrow at an end of a plain connection. */
export type PlainArrow = 'fill' | 'line' | 'hollow' | 'none';

/** What the bits of a plain connection's type say: its line style and the arrow at each end. */
export interface LineConnectionType {
  readonly lineStyle: 'solid' | 'dashed' | 'dotted';
  readonly source: PlainArrow;
  readonly target: PlainArrow;
}

/**
 * The bits of a plain connection's type (`LineConnectionFigure`): dashed or dotted, and at each
 * end a filled, open, or hollow arrow, in that order of precedence.
 */
export function lineConnectionType(type: number): LineConnectionType {
  const end = (filled: number, line: number, hollow: number): PlainArrow =>
    (type & filled) !== 0
      ? 'fill'
      : (type & line) !== 0
        ? 'line'
        : (type & hollow) !== 0
          ? 'hollow'
          : 'none';
  return {
    lineStyle:
      (type & LINE_DASHED) !== 0 ? 'dashed' : (type & LINE_DOTTED) !== 0 ? 'dotted' : 'solid',
    source: end(ARROW_FILL_SOURCE, ARROW_LINE_SOURCE, ARROW_HOLLOW_SOURCE),
    target: end(ARROW_FILL_TARGET, ARROW_LINE_TARGET, ARROW_HOLLOW_TARGET),
  };
}

/**
 * The bits of a plain connection's type for its line style and arrows, as Archi's
 * DiagramConnectionLineStyleSection writes them: one bit of the line, one of each end.
 */
export function lineConnectionTypeValue(type: LineConnectionType): number {
  const end = (arrow: PlainArrow, filled: number, line: number, hollow: number) =>
    arrow === 'fill' ? filled : arrow === 'line' ? line : arrow === 'hollow' ? hollow : 0;
  return (
    (type.lineStyle === 'dashed' ? LINE_DASHED : type.lineStyle === 'dotted' ? LINE_DOTTED : 0) |
    end(type.source, ARROW_FILL_SOURCE, ARROW_LINE_SOURCE, ARROW_HOLLOW_SOURCE) |
    end(type.target, ARROW_FILL_TARGET, ARROW_LINE_TARGET, ARROW_HOLLOW_TARGET)
  );
}

const PLAIN_ARROWS: Readonly<Record<PlainArrow, Decoration | undefined>> = {
  fill: PLAIN_FILLED,
  line: PLAIN_LINE,
  hollow: PLAIN_HOLLOW,
  none: undefined,
};

/** The figure of a plain connection, from the bits of its type (`lineConnectionType`). */
export function lineConnectionStyle(type: number): ConnectionStyle {
  const { lineStyle, source, target } = lineConnectionType(type);
  return {
    dash: lineStyle === 'dashed' ? '4' : lineStyle === 'dotted' ? '1 4' : undefined,
    source: PLAIN_ARROWS[source],
    target: PLAIN_ARROWS[target],
  };
}

/** What decides the figure of a relationship besides its class. */
export interface RelationshipKind {
  readonly eClass: string;
  /** Of an access relationship: 0 write (the default), 1 read, 2 unspecified, 3 read and write. */
  readonly accessType?: number;
  /** Of an association: whether it is directed. */
  readonly directed?: boolean;
}

/**
 * The figure of a relationship. An end at a junction that hides its arrows gets no decoration
 * (`hideJunctionArrows`), except for the source decorations that Archi always draws.
 */
export function connectionStyle(
  relationship: RelationshipKind | undefined,
  plainSource = false,
  plainTarget = false,
): ConnectionStyle {
  const target = (decoration: Decoration) => (plainTarget ? undefined : decoration);
  switch (relationship?.eClass) {
    case 'ServingRelationship':
      return { target: target(OPEN_ARROW) };
    case 'RealizationRelationship':
      return { dash: DOTTED, target: target(HOLLOW_TRIANGLE) };
    case 'AssignmentRelationship':
      return { source: plainSource ? undefined : BALL, target: target(FILLED_ARROW) };
    case 'TriggeringRelationship':
      return { target: target(FILLED_ARROW) };
    case 'FlowRelationship':
      return { dash: DASHED, target: target(FILLED_ARROW) };
    case 'AggregationRelationship':
      return { source: HOLLOW_DIAMOND };
    case 'CompositionRelationship':
      return { source: FILLED_DIAMOND };
    case 'AssociationRelationship':
      return relationship.directed === true ? { target: DIRECTED_ASSOCIATION } : {};
    case 'SpecializationRelationship':
      return { target: HOLLOW_TRIANGLE };
    case 'InfluenceRelationship':
      return { dash: DASHED, target: target(OPEN_ARROW) };
    case 'AccessRelationship': {
      const access = relationship.accessType ?? WRITE_ACCESS;
      return {
        dash: DOTTED,
        source: access === READ_ACCESS || access === READ_WRITE_ACCESS ? OPEN_ARROW : undefined,
        target:
          access === WRITE_ACCESS || access === READ_WRITE_ACCESS ? target(OPEN_ARROW) : undefined,
      };
    }
    default:
      return {};
  }
}

/**
 * The points of a decoration at `tip`, turned along the line from `from` to `tip`: the template
 * scaled, then turned, as draw2d's rotatable decorations do.
 */
export function decorationPoints(decoration: Decoration, tip: Point, from: Point): Point[] {
  const dx = tip.x - from.x;
  const dy = tip.y - from.y;
  const length = Math.hypot(dx, dy);
  const cos = length === 0 ? 1 : dx / length;
  const sin = length === 0 ? 0 : dy / length;
  return decoration.template.map((point) => {
    const x = point.x * decoration.scaleX;
    const y = point.y * decoration.scaleY;
    return { x: tip.x + x * cos - y * sin, y: tip.y + x * sin + y * cos };
  });
}

/** The drawing of a decoration at `tip` of a line coming from `from`. */
export function decorationShape(
  decoration: Decoration,
  tip: Point,
  from: Point,
  lineColour: string,
): SvgElement {
  if (decoration.ball === true) {
    // Archi's BallEndpoint: a dot of radius 3, its centre 3 back from the end along the line.
    const length = Math.hypot(tip.x - from.x, tip.y - from.y);
    const back = length === 0 ? 0 : decoration.scaleX / length;
    return svgElement('circle', {
      cx: tip.x + (from.x - tip.x) * back,
      cy: tip.y + (from.y - tip.y) * back,
      r: decoration.scaleX + 0.5,
      fill: lineColour,
      stroke: 'none',
    });
  }
  const points = decorationPoints(decoration, tip, from)
    .map((point) => `${svgNumber(point.x)},${svgNumber(point.y)}`)
    .join(' ');
  return decoration.closed
    ? svgElement('polygon', {
        points,
        fill: decoration.fill === 'white' ? '#ffffff' : lineColour,
        stroke: lineColour,
      })
    : svgElement('polyline', { points, fill: 'none', stroke: lineColour });
}

/**
 * The drawing of a connection along its points, with its decorations. `line` is the polyline to
 * draw, with its curves and jumps (`connectionLine`); the decorations follow the route itself.
 * `clip` is a clip path that leaves the line out under the connection's label.
 */
export function drawConnection(
  points: readonly Point[],
  style: ConnectionStyle,
  lineColour: string,
  lineWidth: number,
  line: readonly Point[] = points,
  clip?: string,
): SvgElement {
  const children: SvgElement[] = [
    svgElement('polyline', {
      points: line
        .map((point) => `${svgNumber(point.x + 0.5)},${svgNumber(point.y + 0.5)}`)
        .join(' '),
      fill: 'none',
      'stroke-dasharray': style.dash,
      'clip-path': clip,
    }),
  ];
  const [first, second] = points;
  const last = points.at(-1);
  const beforeLast = points.at(-2);
  const shift = (point: Point) => ({ x: point.x + 0.5, y: point.y + 0.5 });
  if (style.source !== undefined && first !== undefined && second !== undefined) {
    children.push(decorationShape(style.source, shift(first), shift(second), lineColour));
  }
  if (style.target !== undefined && last !== undefined && beforeLast !== undefined) {
    children.push(decorationShape(style.target, shift(last), shift(beforeLast), lineColour));
  }
  return svgElement('g', { stroke: lineColour, 'stroke-width': lineWidth }, children);
}
