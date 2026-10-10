// The label of a connection: its name, in the connection's font and colour, in the middle of the
// connection or near one of its ends.
//
// Based on Archi (MIT, THIRD_PARTY_NOTICES.md):
//   com.archimatetool.editor/…/diagram/figures/connections/AbstractDiagramConnectionFigure.java
//     setText (the name when it is visible), setLabelLocator (the middle with a gap of 5, or an
//     end), setLabelFontColor (black by default), and clipTextLabel (the line is left out under
//     the label, which is one pixel wider on each side: CONNECTION_LABEL_CLIPPED, the default)
// Rebuilt from the behaviour of draw2d (EPL-2.0), without its code:
//   - the label is a flow of text as wide as its longest line, one line per line break;
//   - in the middle (ConnectionLocator): centred on the middle of the route's points, or moved
//     beside it by the gap to the side that its relative position names;
//   - at an end (ConnectionEndpointLocator): 14 along the first or last segment and 4 beside it,
//     on the side away from the line.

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
const GAP = 5;
const ALONG = 14;
const BESIDE = 4;

/** The label of a connection, laid out once; it is placed along the route when drawn. */
export interface ConnectionLabel {
  readonly lines: readonly { readonly text: string; readonly width: number }[];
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
  const lines = text
    .split(/\r\n|\r|\n/)
    .map((line) => ({ text: line, width: Math.ceil(measure.width(line, options.font)) }));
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

/** Where a label goes along a route, or nothing for a route without two points. */
export function placeConnectionLabel(
  label: ConnectionLabel,
  points: readonly Point[],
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
    const length = Math.hypot(next.x - end.x, next.y - end.y);
    const along =
      length === 0
        ? { x: 0, y: 0 }
        : { x: (next.x - end.x) / length, y: (next.y - end.y) / length };
    // Beside the segment, on its right as it leaves the end (below a line to the right).
    const beside = { x: -along.y, y: along.x };
    const anchor = {
      x: end.x + along.x * ALONG + beside.x * BESIDE,
      y: end.y + along.y * ALONG + beside.y * BESIDE,
    };
    return {
      x: Math.round(beside.x >= 0 ? anchor.x : anchor.x - width),
      y: Math.round(beside.y >= 0 ? anchor.y : anchor.y - height),
      width,
      height,
    };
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
          x: x + dx,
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
