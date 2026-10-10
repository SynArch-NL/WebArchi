// The small icons that figure type 0 draws in the top right corner of an element, ported from
// the icon delegates of Archi's figures (MIT, THIRD_PARTY_NOTICES.md), in
// com.archimatetool.editor/…/diagram/figures/elements/:
//   ProcessFigure, ServiceFigure, FunctionFigure, BusinessActorFigure, BusinessRoleFigure,
//   CollaborationFigure, InterfaceFigure, SystemSoftwareFigure, NodeFigure, DeviceFigure,
//   ApplicationComponentFigure: drawIcon (the drawing), getIconOrigin, and getIconOffset.
//
// The drawing is relative to the origin of the icon. SWT draws a line of one pixel on the pixel
// at its coordinate; SVG draws it on the edge between two pixels, so icons are moved half a pixel
// (see `figures.ts`). Arcs are drawn without the line that SWT may add from the current point.

import type { Bounds, Point } from './geometry.ts';
import { pathData, svgElement, type SvgElement } from './svg.ts';

export interface Icon {
  /** The room that the icon takes from the label (`getIconOffset`). */
  readonly offset: number;
  /** The origin of the icon in a figure with the given bounds (`getIconOrigin`). */
  origin(bounds: Bounds): Point;
  /** The drawing, relative to the origin; the figure gives it the icon colour. */
  draw(): readonly SvgElement[];
}

const line = (parts: readonly (string | number)[]) => svgElement('path', { d: pathData(parts) });
const ellipse = (x: number, y: number, width: number, height: number) =>
  svgElement('ellipse', { cx: x + width / 2, cy: y + height / 2, rx: width / 2, ry: height / 2 });
const roundedRect = (x: number, y: number, width: number, height: number, arc: number) =>
  svgElement('rect', { x, y, width, height, rx: arc / 2, ry: arc / 2 });
const rect = (x: number, y: number, width: number, height: number) =>
  svgElement('rect', { x, y, width, height });

const right = (bounds: Bounds, fromRight: number, down: number): Point => ({
  x: bounds.x + bounds.width - fromRight,
  y: bounds.y + down,
});

const PROCESS: Icon = {
  offset: 20,
  origin: (bounds) => right(bounds, 18, 10),
  draw: () => [svgElement('polygon', { points: '0,0 8,0 8,-3 14,2 8,7 8,4 0,4' })],
};

const SERVICE: Icon = {
  offset: 22,
  origin: (bounds) => right(bounds, 20, 7),
  draw: () => [roundedRect(0, 0, 16, 9, 8)],
};

const FUNCTION: Icon = {
  offset: 20,
  origin: (bounds) => right(bounds, 16, 19),
  draw: () => [svgElement('polygon', { points: '0,0 0,-9 6,-14 12,-9 12,0 6,-6' })],
};

const ACTOR: Icon = {
  offset: 17,
  origin: (bounds) => right(bounds, 11, 4),
  draw: () => [
    ellipse(0, 0, 6, 6),
    line(['M', 3, 6, 'L', 3, 12, 'L', -1, 17, 'M', 3, 12, 'L', 7, 17, 'M', -1, 9, 'L', 7, 9]),
  ],
};

const ROLE: Icon = {
  offset: 20,
  origin: (bounds) => right(bounds, 18, 7),
  draw: () => [
    // The left half of an ellipse of 5 by 8, from its top to its bottom, and the two long sides.
    line(['M', 2.5, 0, 'A', 2.5, 4, 0, 0, 0, 2.5, 8, 'L', 12, 8, 'M', 2, 0, 'L', 12, 0]),
    ellipse(10, 0, 5, 8),
  ],
};

const COLLABORATION: Icon = {
  offset: 20,
  origin: (bounds) => right(bounds, 18, 7),
  draw: () => [ellipse(4, 0, 10, 10), ellipse(0, 0, 10, 10)],
};

const INTERFACE: Icon = {
  offset: 22,
  origin: (bounds) => right(bounds, 14, 6),
  draw: () => [ellipse(0, 0, 10, 10), line(['M', 0, 5, 'L', -7, 5])],
};

const SYSTEM_SOFTWARE: Icon = {
  offset: 20,
  origin: (bounds) => right(bounds, 17, 7),
  draw: () => {
    // A circle of 11, and behind it 210 degrees of a second circle moved 2 right and 2 up,
    // from -60 degrees counter-clockwise.
    const radius = 5.5;
    const centre = { x: 7.5, y: 3.5 };
    const at = (degrees: number) => ({
      x: centre.x + radius * Math.cos((degrees * Math.PI) / 180),
      y: centre.y - radius * Math.sin((degrees * Math.PI) / 180),
    });
    const start = at(-60);
    const end = at(150);
    return [
      ellipse(0, 0, 11, 11),
      line(['M', start.x, start.y, 'A', radius, radius, 0, 1, 0, end.x, end.y]),
    ];
  },
};

const NODE: Icon = {
  offset: 20,
  origin: (bounds) => right(bounds, 18, 8),
  draw: () => [
    rect(0, 0, 11, 11),
    line([
      'M',
      -0.2,
      0,
      'L',
      3.2,
      -3,
      'L',
      14,
      -3,
      'L',
      14,
      8,
      'L',
      11,
      11.2,
      'M',
      11,
      0,
      'L',
      14,
      -3,
    ]),
  ],
};

const DEVICE: Icon = {
  offset: 20,
  origin: (bounds) => right(bounds, 16, 5),
  draw: () => [
    roundedRect(0, 0, 11, 8, 3),
    svgElement('polygon', { points: '-1,12 2,8 9,8 12,12' }),
  ],
};

const APPLICATION_COMPONENT: Icon = {
  offset: 20,
  origin: (bounds) => right(bounds, 14, 19),
  draw: () => [
    line([
      'M',
      0,
      0,
      'L',
      0,
      -4,
      'M',
      0,
      -6,
      'L',
      0,
      -8,
      'M',
      0,
      -11,
      'L',
      0,
      -13,
      'L',
      10,
      -13,
      'L',
      10,
      0,
      'L',
      -0.5,
      0,
    ]),
    rect(-3, -11, 6, 2.5),
    rect(-3, -6, 6, 2.5),
  ],
};

const ICONS: ReadonlyMap<string, Icon> = new Map([
  ...['BusinessProcess', 'ApplicationProcess', 'TechnologyProcess'].map(
    (name) => [name, PROCESS] as const,
  ),
  ...['BusinessService', 'ApplicationService', 'TechnologyService'].map(
    (name) => [name, SERVICE] as const,
  ),
  ...['BusinessFunction', 'ApplicationFunction', 'TechnologyFunction'].map(
    (name) => [name, FUNCTION] as const,
  ),
  ...['BusinessCollaboration', 'ApplicationCollaboration', 'TechnologyCollaboration'].map(
    (name) => [name, COLLABORATION] as const,
  ),
  ...['BusinessInterface', 'ApplicationInterface', 'TechnologyInterface'].map(
    (name) => [name, INTERFACE] as const,
  ),
  ['BusinessActor', ACTOR],
  ['BusinessRole', ROLE],
  ['SystemSoftware', SYSTEM_SOFTWARE],
  ['Node', NODE],
  ['Device', DEVICE],
  ['ApplicationComponent', APPLICATION_COMPONENT],
]);

/** The icon of figure type 0 of an element class, if the notation has it yet. */
export function iconOf(elementClass: string): Icon | undefined {
  return ICONS.get(elementClass);
}
