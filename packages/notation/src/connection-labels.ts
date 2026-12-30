// The label of a connection: its name, in the connection's font and colour, in the middle of the
// connection or near one of its ends.
//
// Based on Archi (MIT, THIRD_PARTY_NOTICES.md):
//   com.archimatetool.editor/…/diagram/figures/connections/AbstractDiagramConnectionFigure.java
//     setText (the name when it is visible), setLabelLocator (the middle with a gap of 5, or an
//     end), setLabelFontColor (black by default), and clipTextLabel (the line is left out under
//     the label, which is one pixel wider on each side: CONNECTION_LABEL_CLIPPED, the default)
//   com.archimatetool.editor/…/diagram/figures/connections/InfluenceConnectionFigure.java
//     setText (the strength behind the name); no other relationship's figure changes the text
// Rebuilt from the behaviour of draw2d (EPL-2.0), without its code:
//   - the label is a flow of text as wide as its longest line, one line per line break;
//   - in the middle (ConnectionLocator): centred on the middle of the route's points, or moved
//     beside it by the gap to the side that its relative position names;
//   - at an end (ConnectionEndpointLocator): the side of the figure at that end where the line
//     leaves it decides; from a left or right side the label sits 14 along the line, past the
//     point of the line there, and 4 below it; from a top or bottom side, the same with the axes
//     swapped: 14 along and 4 to the right. Checked against Archi's images of the formatting
//     model (iteration 13, workset 11; again with those of Archi 5.12.1, #389).

import { midpoint } from './anchors.ts';
import type { Bounds, Point } from './geometry.ts';
import { svgElement, type SvgElement } from './svg.ts';
import {
  TEXT_ALIGNMENT_LEFT,
  TEXT_ALIGNMENT_RIGHT,
  cssFontFamily,
  fontPixels,
  type Font,
  type TextMeasure,
} from './text.ts';

export const CONNECTION_TEXT_SOURCE = 0;
export const CONNECTION_TEXT_MIDDLE = 1;
export const CONNECTION_TEXT_TARGET = 2;

const NORTH = 1;
const SOUTH = 4;
const WEST = 8;
const EAST = 16;
/** Archi's own (`setLabelLocator`). */
const GAP = 5;
/**
 * Along and beside the line at an end (draw2d's ConnectionEndpointLocator). Archi's image of the
 * formatting model's connections shows both (`formatting/id-view-connections.png` of
 * tests/gui/fixtures/archi-images/); how they were first found was not recorded (#312).
 */
const ALONG = 14;
const BESIDE = 4;

/** The label of a connection, laid out once; it is placed along the route when drawn. */
export interface ConnectionLabel {
  /** A line with its width, and where its text begins behind the spaces in front of it. */
  readonly lines: readonly {
    readonly text: string;
    readonly width: number;
    readonly indent: number;
  }[];
  readonly width: number;
  readonly height: number;
  readonly lineHeight: number;
  readonly ascent: number;
  readonly font: Font;
  readonly colour: string;
  /** Drawn engraved and grey, as what the viewpoint does not allow. */
  readonly ghosted: boolean;
  /** 0 at the source, 1 in the middle, 2 at the target. */
  readonly position: number;
  /** In the middle: the bits of north (1), south (4), west (8), and east (16), or 2 for the centre. */
  readonly relative: number;
  /** 1 left, 2 centre, 4 right, for a label of several lines. */
  readonly alignment: number;
}

/**
 * The text of a visible label with the strength of an influence behind it, unless the text holds it
 * already. Without a name it is the space and the strength, as in Archi.
 */
export const labelWithStrength = (text: string, strength = ''): string =>
  text.includes(strength) ? text : `${text} ${strength}`;

/** The label of a connection's text, or nothing for no text. */
export function layoutConnectionLabel(
  text: string,
  options: {
    readonly font: Font;
    readonly colour: string;
    readonly ghosted: boolean;
    readonly position: number;
    readonly relative: number;
    readonly alignment: number;
  },
  measure: TextMeasure,
): ConnectionLabel | undefined {
  if (text === '') {
    return undefined;
  }
  // An SVG text drops the spaces that it begins with, which draw2d draws: the text begins behind them.
  const lines = text.split(/\r\n|\r|\n/).map((line) => {
    const shown = line.replace(/^ +/, '');
    const spaces = line.slice(0, line.length - shown.length);
    return {
      text: shown,
      width: Math.ceil(measure.width(line, options.font)),
      indent: Math.round(measure.width(spaces, options.font)),
    };
  });
  const lineHeight = measure.lineHeight(options.font);
  return {
    ...options,
    lines,
    width: Math.max(...lines.map((line) => line.width)),
    height: lines.length * lineHeight,
    lineHeight,
    ascent: measure.ascent?.(options.font) ?? Math.round(lineHeight * 0.8),
  };
}

/** The bounds of the figures at the ends of a connection, where a label at an end finds its side. */
export interface ConnectionEnds {
  readonly source?: Bounds;
  readonly target?: Bounds;
}

/**
 * Where a label goes along a route, or nothing for a route without two points. Only the label's
 * size and positions count, so a box of another size (the in-place editor of a connection without
 * a text) is placed as a label of that size would be.
 */
export function placeConnectionLabel(
  label: Pick<ConnectionLabel, 'width' | 'height' | 'position' | 'relative'>,
  points: readonly Point[],
  ends: ConnectionEnds = {},
): Bounds | undefined {
  const first = points[0];
  const last = points.at(-1);
  if (first === undefined || last === undefined || points.length < 2) {
    return undefined;
  }
  const { width, height } = label;
  if (label.position === CONNECTION_TEXT_SOURCE || label.position === CONNECTION_TEXT_TARGET) {
    const atTarget = label.position === CONNECTION_TEXT_TARGET;
    const end = atTarget ? last : first;
    const next = (atTarget ? points.at(-2) : points[1]) ?? end;
    const { vertical, direction } = endSide(end, next, atTarget ? ends.target : ends.source);
    // On a top or bottom side, the axes swap: the label goes along y and beside in x.
    const swap = (point: Point): Point => (vertical ? { x: point.y, y: point.x } : point);
    const start = swap(end);
    const toward = swap(next);
    const run = toward.x - start.x;
    const tan = run === 0 ? 0 : (toward.y - start.y) / run;
    const along = vertical ? height : width;
    const placed = swap({
      x: start.x + ALONG * direction + (direction < 0 ? -along : 0),
      y: Math.trunc(start.y + direction * ALONG * tan + BESIDE),
    });
    return { x: Math.round(placed.x), y: Math.round(placed.y), width, height };
  }
  const middle = midpoint(points);
  const dx =
    (label.relative & EAST) !== 0
      ? Math.trunc(width / 2) + GAP
      : (label.relative & WEST) !== 0
        ? -(Math.trunc(width / 2) + GAP)
        : 0;
  const dy =
    (label.relative & SOUTH) !== 0
      ? Math.trunc(height / 2) + GAP
      : (label.relative & NORTH) !== 0
        ? -(Math.trunc(height / 2) + GAP)
        : 0;
  return {
    x: middle.x + dx - Math.trunc(width / 2),
    y: middle.y + dy - Math.trunc(height / 2),
    width,
    height,
  };
}

/** The drawing of a label at its place. */
export function drawConnectionLabel(label: ConnectionLabel, bounds: Bounds): SvgElement {
  const text = (dx: number, dy: number, fill?: string): SvgElement[] =>
    label.lines.map((line, index) => {
      const x =
        label.alignment === TEXT_ALIGNMENT_LEFT
          ? bounds.x
          : label.alignment === TEXT_ALIGNMENT_RIGHT
            ? bounds.x + bounds.width - line.width
            : bounds.x + Math.trunc((bounds.width - line.width) / 2);
      return {
        tag: 'text',
        attributes: {
          x: x + line.indent + dx,
          y: bounds.y + index * label.lineHeight + label.ascent + dy,
          ...(fill === undefined ? {} : { fill }),
        },
        text: line.text,
      };
    });
  return svgElement(
    'g',
    {
      'font-family': cssFontFamily(label.font),
      'font-size': fontPixels(label.font),
      'font-weight': label.font.bold ? 'bold' : undefined,
      'font-style': label.font.italic ? 'italic' : undefined,
      fill: label.colour,
    },
    label.ghosted ? [...text(1, 1, '#ffffff'), ...text(0, 0)] : text(0, 0),
  );
}

/**
 * The side of the figure at an end of a line where the line leaves it: with the figure's bounds,
 * the side that the end point lies on, as the figure's diagonals divide it; without them (a
 * figure that the scene does not know), the way the first segment goes. `direction` is 1 for the
 * right or bottom side, -1 for the left or top side.
 */
function endSide(
  end: Point,
  next: Point,
  bounds: Bounds | undefined,
): { readonly vertical: boolean; readonly direction: 1 | -1 } {
  const dx = bounds === undefined ? next.x - end.x : end.x - (bounds.x + bounds.width / 2);
  const dy = bounds === undefined ? next.y - end.y : end.y - (bounds.y + bounds.height / 2);
  const width = bounds?.width ?? 1;
  const height = bounds?.height ?? 1;
  const vertical = Math.abs(dy) * width > Math.abs(dx) * height;
  const toward = vertical ? dy : dx;
  return { vertical, direction: toward < 0 ? -1 : 1 };
}
