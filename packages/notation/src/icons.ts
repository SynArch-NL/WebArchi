// The small icons that figure type 0 draws in the top right corner of an element, ported from
// the icon delegates of Archi's figures (MIT, THIRD_PARTY_NOTICES.md), in
// com.archimatetool.editor/…/diagram/figures/elements/: the `IIconDelegate` (the drawing),
// `getIconOrigin`, and `getIconOffset` of every element figure (ProcessFigure to
// WorkPackageFigure), with `drawIconCog` of EquipmentFigure and `getFigurePath` of
// DeliverableFigure. The fills that each delegate makes when it is given a background colour, as
// Archi's legends and palette give it, are in `drawFilledIcon`.
//
// The drawing is relative to the origin of the icon. SWT draws a line of one pixel on the pixel
// at its coordinate; SVG draws it on the edge between two pixels, so icons are moved half a pixel
// (see `figures.ts`). Arcs are drawn without the line that SWT may add from the current point.

import { arcParts, waveParts } from './figure-parts.ts';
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

const arc = (x: number, y: number, width: number, height: number, start: number, extent: number) =>
  line(arcParts(x, y, width, height, start, extent));
const polygon = (...coordinates: number[]) => {
  const pairs: string[] = [];
  for (let index = 0; index + 1 < coordinates.length; index += 2) {
    pairs.push(`${String(coordinates[index])},${String(coordinates[index + 1])}`);
  }
  return svgElement('polygon', { points: pairs.join(' ') });
};
const widened = (width: number, elements: readonly SvgElement[]) =>
  svgElement('g', { 'stroke-width': width }, elements);
/** A shape filled with the icon colour (the `color` of the icon) instead of drawn with it. */
const solid = (parts: readonly (string | number)[]) =>
  svgElement('path', { d: pathData(parts), fill: 'currentColor', stroke: 'none' });

/** The concentric circles of a target, in Goal, Outcome, and Course of Action. */
const target = () => [
  ellipse(0, 0, 13, 13),
  ellipse(2.5, 2.5, 8, 8),
  ellipse(5, 5, 3, 3),
  ellipse(6, 6, 1, 1),
];

const ARTIFACT: Icon = {
  offset: 22,
  origin: (bounds) => right(bounds, 16, 6),
  draw: () => [
    line([
      'M',
      0,
      0,
      'L',
      7,
      0,
      'L',
      12,
      5,
      'L',
      12,
      15,
      'L',
      0,
      15,
      'L',
      0,
      -0.5,
      'M',
      7,
      0,
      'L',
      7,
      5,
      'L',
      12,
      5,
    ]),
  ],
};

const ASSESSMENT: Icon = {
  offset: 21,
  origin: (bounds) => right(bounds, 15, 6),
  draw: () => [ellipse(0, 0, 8, 8), line(['M', 2, 7, 'L', -3, 12])],
};

const CAPABILITY: Icon = {
  offset: 19,
  origin: (bounds) => right(bounds, 17, 5),
  draw: () =>
    [
      [8, 0],
      [4, 4],
      [8, 4],
      [0, 8],
      [4, 8],
      [8, 8],
    ].map(([x = 0, y = 0]) => rect(x, y, 4, 4)),
};

const COMMUNICATION_NETWORK: Icon = {
  offset: 22,
  origin: (bounds) => right(bounds, 18, 14),
  draw: () => [
    ellipse(0, 0, 5, 5),
    ellipse(2, -8, 5, 5),
    ellipse(10, -8, 5, 5),
    ellipse(8, 0, 5, 5),
    line([
      'M',
      3,
      0,
      'L',
      4,
      -3,
      'M',
      11,
      0,
      'L',
      12,
      -3,
      'M',
      5,
      2.5,
      'L',
      8,
      2.5,
      'M',
      7,
      -5.5,
      'L',
      10,
      -5.5,
    ]),
  ],
};

const REQUIREMENT: Icon = {
  offset: 22,
  origin: (bounds) => right(bounds, 19, 8),
  draw: () => [polygon(0, 0, 12, 0, 8, 9, -4, 9)],
};

const CONSTRAINT: Icon = {
  offset: 23,
  origin: (bounds) => right(bounds, 19, 8),
  draw: () => [...REQUIREMENT.draw(), line(['M', 4, 0, 'L', 0, 9])],
};

const OBJECT: Icon = {
  offset: 20,
  origin: (bounds) => right(bounds, 17, 6),
  draw: () => [rect(0, 0, 13, 10), line(['M', 0, 3, 'L', 13, 3])],
};

const CONTRACT: Icon = {
  ...OBJECT,
  draw: () => [rect(0, 0, 13, 10), line(['M', 0, 3, 'L', 13, 3, 'M', 0, 7, 'L', 13, 7])],
};

const COURSE_OF_ACTION: Icon = {
  offset: 25,
  origin: (bounds) => right(bounds, 17, 4),
  draw: () => [
    solid(['M', -5.4, 9, 'L', 0.6, 10, 'L', -2.4, 15.2, 'Z']),
    widened(2, [arc(-7.5, 12, 10, 10, 90, 80)]),
    widened(1.2, target()),
  ],
};

const DELIVERABLE: Icon = {
  offset: 21,
  origin: (bounds) => right(bounds, 18, 6),
  draw: () => [line(waveParts({ x: 0, y: 0, width: 14, height: 10 }, 1.5, 0.5))],
};

const REPRESENTATION: Icon = {
  ...DELIVERABLE,
  draw: () => [...DELIVERABLE.draw(), line(['M', 0, 3, 'L', 14, 3])],
};

/** The arrow heads at both ends of a distribution network and a path. */
const BOTH_WAYS = ['M', 4, -5, 'L', -1, 0, 'L', 4, 5, 'M', 11, -5, 'L', 16, 0, 'L', 11, 5];

const DISTRIBUTION_NETWORK: Icon = {
  offset: 22,
  origin: (bounds) => right(bounds, 20, 12),
  draw: () => [
    widened(1.2, [line(['M', 1, -2, 'L', 14, -2, 'M', 1, 2, 'L', 14, 2, ...BOTH_WAYS])]),
  ],
};

const PATH: Icon = {
  offset: 22,
  origin: (bounds) => right(bounds, 20, 10),
  draw: () => [
    widened(1.5, [
      line(['M', 2.5, 0, 'L', 4.5, 0, 'M', 6.5, 0, 'L', 8.5, 0, 'M', 10.5, 0, 'L', 12.5, 0]),
      line(BOTH_WAYS),
    ]),
  ],
};

const DRIVER: Icon = {
  offset: 23,
  origin: (bounds) => right(bounds, 20, 6),
  draw: () => [
    widened(1.2, [
      ellipse(0, 0, 13, 13),
      ellipse(5, 5, 3, 3),
      ellipse(6, 6, 1, 1),
      line([
        'M',
        -2,
        6.5,
        'L',
        15,
        6.5,
        'M',
        6.5,
        -2,
        'L',
        6.5,
        15,
        'M',
        0.5,
        0.5,
        'L',
        12.5,
        12.5,
        'M',
        0.5,
        12.5,
        'L',
        12.5,
        0.5,
      ]),
    ]),
  ],
};

/**
 * A cog of `segments` teeth around `centre` (`drawIconCog` of EquipmentFigure): the teeth between
 * radius `r2` and `r3`, on whole pixels as Archi's `PolarPoint` rounds them, and a hole of radius
 * `r1`.
 */
function cog(centre: Point, segments: number, r1: number, r2: number, r3: number): SvgElement[] {
  const half = Math.PI / (2 * segments);
  const delta = half / 4;
  const polar = (r: number, theta: number) =>
    `${String(centre.x + Math.round(r * Math.cos(theta)))},${String(centre.y + Math.round(-r * Math.sin(theta)))}`;
  const points: string[] = [];
  for (let i = 0; i < segments; i += 1) {
    const angle = (2 * Math.PI * i) / segments;
    points.push(
      polar(r2, angle - half),
      polar(r3, angle - half + delta),
      polar(r3, angle + half - delta),
      polar(r2, angle + half),
    );
  }
  return [
    svgElement('polygon', { points: points.join(' ') }),
    ellipse(centre.x - r1, centre.y - r1, 2 * r1, 2 * r1),
  ];
}

const EQUIPMENT: Icon = {
  offset: 22,
  origin: (bounds) => right(bounds, 19, 17),
  draw: () => [...cog({ x: 5, y: 3 }, 8, 3, 6, 8), ...cog({ x: 10, y: -8 }, 6, 2, 4, 5)],
};

const EVENT: Icon = {
  offset: 22,
  origin: (bounds) => right(bounds, 20, 6),
  draw: () => [
    arc(-4, 0, 8, 9, 270, 180),
    arc(8, 0, 8, 9, 270, 180),
    line(['M', 0, 0, 'L', 12, 0, 'M', 0, 9, 'L', 12, 9]),
  ],
};

const FACILITY: Icon = {
  offset: 20,
  origin: (bounds) => right(bounds, 19, 17),
  draw: () => [
    widened(1.2, [
      polygon(0, 0, 15, 0, 15, -6, 11, -3, 11, -6, 7, -3, 7, -6, 3, -3, 3, -12, 0, -12),
    ]),
  ],
};

const GAP: Icon = {
  offset: 23,
  origin: (bounds) => right(bounds, 18, 6),
  draw: () => [ellipse(0, 0, 13, 13), line(['M', -2, 5, 'L', 15, 5, 'M', -2, 8, 'L', 15, 8])],
};

const GOAL: Icon = {
  offset: 22,
  origin: (bounds) => right(bounds, 19, 6),
  draw: () => [widened(1.2, target())],
};

const GROUPING: Icon = {
  offset: 20,
  origin: (bounds) => right(bounds, 17, 6),
  draw: () => [rect(0, 0, 6, 3), rect(0, 3, 13, 7)],
};

const INTERACTION: Icon = {
  offset: 20,
  origin: (bounds) => right(bounds, 12, 5),
  draw: () => [
    line([...arcParts(-5, 0, 10, 12, 90, 180), 'L', 0, -0.5]),
    line([...arcParts(-2, 0, 10, 12, -90, 180), 'L', 3, 12.5]),
  ],
};

const LOCATION: Icon = {
  offset: 16,
  origin: (bounds) => right(bounds, 9, 20),
  draw: () => [line([...arcParts(-5, -15, 10, 10, -20, 220), 'L', 0, 0, 'Z'])],
};

const MATERIAL: Icon = {
  offset: 22,
  origin: (bounds) => right(bounds, 12, 12),
  draw: () => [
    widened(1.2, [
      polygon(4, -7, -4, -7, -8, 0, -5, 7, 4, 7, 8, 0),
      line(['M', -2, -5, 'L', -5.3, 0.5, 'M', -3.7, 4.5, 'L', 3, 4.5, 'M', 5, 0.5, 'L', 2, -5]),
    ]),
  ],
};

const MEANING: Icon = {
  offset: 19,
  origin: (bounds) => right(bounds, 17, 8),
  // A cloud of four arcs in a box of 14 by 11, sized with Java's integer division.
  draw: () => [
    arc(0, 0, 8, 6, 60, 149),
    arc(3, 0, 8, 6, -38, 157),
    arc(0, 3, 6, 5, -41, -171),
    arc(4, 2, 6, 6, 7, -136),
  ],
};

const OUTCOME: Icon = {
  offset: 27,
  origin: (bounds) => right(bounds, 24, 9),
  draw: () => [
    widened(1.2, [
      ...target(),
      line(['M', 6, 7, 'L', 15.5, -2.5, 'M', 13, 0, 'L', 14, -5, 'M', 13, 0, 'L', 18, -1]),
    ]),
  ],
};

const PLATEAU: Icon = {
  offset: 17,
  origin: (bounds) => right(bounds, 20, 13),
  draw: () => [
    widened(2, [line(['M', 0, 0, 'L', 12, 0, 'M', 2, -3, 'L', 14, -3, 'M', 4, -6, 'L', 16, -6])]),
  ],
};

const PRINCIPLE: Icon = {
  offset: 23,
  origin: (bounds) => right(bounds, 20, 6),
  draw: () => [
    roundedRect(0, 0, 12, 14, 4),
    line([
      'M',
      5.5,
      2,
      'L',
      5.5,
      9,
      'M',
      6.5,
      2,
      'L',
      6.5,
      9,
      'M',
      5.5,
      10.5,
      'L',
      5.5,
      12.5,
      'M',
      6.5,
      10.5,
      'L',
      6.5,
      12.5,
    ]),
  ],
};

const PRODUCT: Icon = {
  offset: 20,
  origin: (bounds) => right(bounds, 17, 6),
  draw: () => [rect(0, 0, 13, 10), rect(0, 0, 6, 3)],
};

const RESOURCE: Icon = {
  offset: 22,
  origin: (bounds) => right(bounds, 20, 7),
  draw: () => [
    roundedRect(0, 0, 15, 10, 3),
    roundedRect(15, 3, 2, 4, 1),
    line(['M', 3, 2, 'L', 3, 8, 'M', 6, 2, 'L', 6, 8, 'M', 9, 2, 'L', 9, 8]),
  ],
};

const STAKEHOLDER: Icon = {
  offset: 23,
  origin: (bounds) => right(bounds, 20, 9),
  draw: () => [
    line([...arcParts(0, 0, 8, 7, 90, 180), 'L', 11, 7, 'M', 3.5, 0, 'L', 11, 0]),
    ellipse(8, 0, 7, 7),
  ],
};

const VALUE: Icon = {
  offset: 21,
  origin: (bounds) => right(bounds, 19, 7),
  draw: () => [ellipse(0, 0, 14, 9)],
};

const VALUE_STREAM: Icon = {
  offset: 25,
  origin: (bounds) => right(bounds, 19, 7),
  draw: () => [polygon(0, 0, 10, 0, 15, 5, 10, 10, 0, 10, 5, 5)],
};

const WORK_PACKAGE: Icon = {
  offset: 19,
  origin: (bounds) => right(bounds, 17, 6),
  draw: () => [
    line([...arcParts(0, 0, 9, 9, 340, 295), 'M', 4.5, 9, 'L', 11, 9]),
    solid(['M', 11, 6, 'L', 15, 9, 'L', 11, 12, 'Z']),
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
  ...['BusinessEvent', 'ApplicationEvent', 'TechnologyEvent', 'ImplementationEvent'].map(
    (name) => [name, EVENT] as const,
  ),
  ...['BusinessInteraction', 'ApplicationInteraction', 'TechnologyInteraction'].map(
    (name) => [name, INTERACTION] as const,
  ),
  ...['BusinessObject', 'DataObject'].map((name) => [name, OBJECT] as const),
  ['Contract', CONTRACT],
  ['Representation', REPRESENTATION],
  ['Product', PRODUCT],
  ['Artifact', ARTIFACT],
  ['CommunicationNetwork', COMMUNICATION_NETWORK],
  ['DistributionNetwork', DISTRIBUTION_NETWORK],
  ['Path', PATH],
  ['Equipment', EQUIPMENT],
  ['Facility', FACILITY],
  ['Material', MATERIAL],
  ['Stakeholder', STAKEHOLDER],
  ['Driver', DRIVER],
  ['Assessment', ASSESSMENT],
  ['Goal', GOAL],
  ['Outcome', OUTCOME],
  ['Principle', PRINCIPLE],
  ['Requirement', REQUIREMENT],
  ['Constraint', CONSTRAINT],
  ['Meaning', MEANING],
  ['Value', VALUE],
  ['Resource', RESOURCE],
  ['Capability', CAPABILITY],
  ['ValueStream', VALUE_STREAM],
  ['CourseOfAction', COURSE_OF_ACTION],
  ['WorkPackage', WORK_PACKAGE],
  ['Deliverable', DELIVERABLE],
  ['Plateau', PLATEAU],
  ['Gap', GAP],
  ['Location', LOCATION],
  ['Grouping', GROUPING],
]);

/** The icon of figure type 0 of an element class; a junction has none. */
export function iconOf(elementClass: string): Icon | undefined {
  return ICONS.get(elementClass);
}

/** A shape filled with `background`, without its outline (SWT's `fillOval`, `fillPath`, …). */
const fillOf = (background: string, shape: SvgElement): SvgElement => ({
  ...shape,
  attributes: { ...shape.attributes, fill: background, stroke: 'none' },
});

/** The shapes filled first, then the drawing, as most icon delegates fill and draw. */
const filledFirst =
  (fills: (icon: Icon) => readonly SvgElement[]) =>
  (icon: Icon) =>
  (background: string): SvgElement[] => [
    ...fills(icon).map((shape) => fillOf(background, shape)),
    ...icon.draw(),
  ];

/** The icon's own shapes filled: the delegate fills what it draws (a line has no area). */
const itsShapes = filledFirst((icon) => icon.draw());

/** A whole ellipse as path data, for a path of several subpaths. */
const ellipseParts = (x: number, y: number, width: number, height: number) => [
  'M',
  x,
  y + height / 2,
  'A',
  width / 2,
  height / 2,
  0,
  1,
  0,
  x + width,
  y + height / 2,
  'A',
  width / 2,
  height / 2,
  0,
  1,
  0,
  x,
  y + height / 2,
  'Z',
];

/** SWT fills a path with the even-odd rule. */
const evenOdd = (parts: readonly (string | number)[]) =>
  svgElement('path', { d: pathData(parts), 'fill-rule': 'evenodd' });

/**
 * What each icon delegate fills when it is given a background colour (`if(backgroundColor !=
 * null)` of every `drawIcon`), in its order. A path that SWT fills is closed by a straight line,
 * as SVG fills an open path. The delegates of a path, a plateau, and a work package fill nothing.
 */
const FILLED: ReadonlyMap<Icon, (background: string) => readonly SvgElement[]> = new Map<
  Icon,
  (background: string) => readonly SvgElement[]
>([
  ...[
    PROCESS,
    SERVICE,
    FUNCTION,
    COLLABORATION,
    INTERFACE,
    SYSTEM_SOFTWARE,
    DEVICE,
    ASSESSMENT,
    CAPABILITY,
    COMMUNICATION_NETWORK,
    REQUIREMENT,
    CONSTRAINT,
    OBJECT,
    CONTRACT,
    DELIVERABLE,
    REPRESENTATION,
    EQUIPMENT,
    FACILITY,
    GAP,
    GROUPING,
    INTERACTION,
    LOCATION,
    MATERIAL,
    PRINCIPLE,
    PRODUCT,
    RESOURCE,
    VALUE,
    VALUE_STREAM,
  ].map((icon) => [icon, itsShapes(icon)] as const),
  [ACTOR, filledFirst(() => [ellipse(0, 0, 6, 6)])(ACTOR)],
  [
    ROLE,
    (background) => {
      const [side, end] = ROLE.draw();
      return [
        fillOf(background, line([...arcParts(0, 0, 5, 8, 90, 180), 'L', 12, 8, 'L', 12, 0, 'Z'])),
        ...(side === undefined ? [] : [side]),
        fillOf(background, ellipse(10, 0, 5, 8)),
        ...(end === undefined ? [] : [end]),
      ];
    },
  ],
  [
    NODE,
    filledFirst(() => [rect(0, 0, 11, 11), polygon(-0.2, 0, 3.2, -3, 14, -3, 14, 8, 11, 11.2)])(
      NODE,
    ),
  ],
  [
    APPLICATION_COMPONENT,
    filledFirst(() => [
      rect(-3, -11, 6, 2.5),
      rect(-3, -6, 6, 2.5),
      polygon(0, -11, 0, -13, 10, -13, 10, 0, -0.5, 0),
    ])(APPLICATION_COMPONENT),
  ],
  [ARTIFACT, filledFirst(() => [polygon(0, 0, 7, 0, 12, 5, 12, 15, 0, 15)])(ARTIFACT)],
  [
    COURSE_OF_ACTION,
    (background) => {
      const [head, arrow, circles] = COURSE_OF_ACTION.draw();
      return [
        ...[head, arrow].filter((shape) => shape !== undefined),
        fillOf(background, ellipse(0, 0, 13, 13)),
        ...(circles === undefined ? [] : [circles]),
      ];
    },
  ],
  [
    DISTRIBUTION_NETWORK,
    filledFirst(() => [polygon(1, -2, 14, -2, 16, 1, 14, 2, 1, 2, 0, 2, 0, -2)])(
      DISTRIBUTION_NETWORK,
    ),
  ],
  [
    DRIVER,
    filledFirst(() => [
      evenOdd([
        ...ellipseParts(0, 0, 13, 13),
        ...ellipseParts(5, 5, 3, 3),
        ...ellipseParts(6, 6, 1, 1),
      ]),
    ])(DRIVER),
  ],
  [
    EVENT,
    filledFirst(() => [
      evenOdd([
        ...arcParts(8, 0, 8, 9, 270, 180),
        'Z',
        'M',
        0,
        0,
        'L',
        12,
        0,
        'L',
        12,
        9,
        'L',
        0,
        9,
        'Z',
        ...arcParts(-4, 0, 8, 9, 270, 180),
        'Z',
      ]),
    ])(EVENT),
  ],
  [GOAL, filledFirst(() => [ellipse(0, 0, 13, 13)])(GOAL)],
  [OUTCOME, filledFirst(() => [ellipse(0, 0, 13, 13)])(OUTCOME)],
  [
    MEANING,
    (background) => [
      fillOf(background, rect(0.5, 1, 9.5, 6)),
      ...MEANING.draw().flatMap((piece) => [fillOf(background, piece), piece]),
    ],
  ],
  [
    STAKEHOLDER,
    (background) => {
      const [side, end] = STAKEHOLDER.draw();
      return [
        fillOf(background, line(arcParts(0, 0, 8, 7, 90, 180))),
        fillOf(background, rect(3, 0, 6, 7)),
        ...(side === undefined ? [] : [side]),
        fillOf(background, ellipse(8, 0, 7, 7)),
        ...(end === undefined ? [] : [end]),
      ];
    },
  ],
]);

/**
 * The drawing of an element class's icon with Archi's fills in `background`, as its icon
 * delegate draws it when it is given a background colour (in a legend, and in Archi's palette);
 * the plain drawing for an icon that fills nothing; nothing for a class without an icon.
 */
export function drawFilledIcon(elementClass: string, background: string): readonly SvgElement[] {
  const icon = ICONS.get(elementClass);
  if (icon === undefined) {
    return [];
  }
  return FILLED.get(icon)?.(background) ?? icon.draw();
}
