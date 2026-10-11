// The colours of figures as Archi computes them, ported from Archi (MIT, THIRD_PARTY_NOTICES.md):
//   com.archimatetool.editor/…/ui/ColorFactory.java                getDarkerColor, getDerivedLineColor,
//                                                                  convertRGBToString
//   com.archimatetool.editor/…/ui/factory/AbstractGraphicalObjectUIProvider.java   default colours
//   com.archimatetool.editor/…/ui/factory/elements/AbstractArchimateElementUIProvider.java
//   com.archimatetool.editor/…/ui/factory/elements/*UIProvider.java   getDefaultColor per type
//   com.archimatetool.editor/…/ui/factory/diagram/GroupUIProvider.java, DiagramImageUIProvider.java
//
// Only Archi's inbuilt defaults are used; the user preferences of the desktop application for
// default colours have no counterpart in WebArchi.

import { toInt } from './geometry.ts';

export interface Rgb {
  readonly red: number;
  readonly green: number;
  readonly blue: number;
}

const BUSINESS = '#ffffb5';
const APPLICATION = '#b5ffff';
const TECHNOLOGY = '#c9e7b7';
const MOTIVATION = '#ccccff';
const STRATEGY = '#f5deaa';
const IMPLEMENTATION_MIGRATION = '#ffe0e0';
const WHITE = '#ffffff';
const BLACK = '#000000';

const LAYERS: readonly (readonly [string, readonly string[]])[] = [
  [
    BUSINESS,
    [
      'BusinessActor',
      'BusinessCollaboration',
      'BusinessEvent',
      'BusinessFunction',
      'BusinessInteraction',
      'BusinessInterface',
      'BusinessObject',
      'BusinessProcess',
      'BusinessRole',
      'BusinessService',
      'Contract',
      'Product',
      'Representation',
    ],
  ],
  [
    APPLICATION,
    [
      'ApplicationCollaboration',
      'ApplicationComponent',
      'ApplicationEvent',
      'ApplicationFunction',
      'ApplicationInteraction',
      'ApplicationInterface',
      'ApplicationProcess',
      'ApplicationService',
      'DataObject',
    ],
  ],
  [
    TECHNOLOGY,
    [
      'Artifact',
      'CommunicationNetwork',
      'Device',
      'DistributionNetwork',
      'Equipment',
      'Facility',
      'Material',
      'Node',
      'Path',
      'SystemSoftware',
      'TechnologyCollaboration',
      'TechnologyEvent',
      'TechnologyFunction',
      'TechnologyInteraction',
      'TechnologyInterface',
      'TechnologyProcess',
      'TechnologyService',
    ],
  ],
  [
    MOTIVATION,
    [
      'Assessment',
      'Constraint',
      'Driver',
      'Goal',
      'Meaning',
      'Outcome',
      'Principle',
      'Requirement',
      'Stakeholder',
      'Value',
    ],
  ],
  [STRATEGY, ['Capability', 'CourseOfAction', 'Resource', 'ValueStream']],
  [
    IMPLEMENTATION_MIGRATION,
    ['Deliverable', 'Gap', 'ImplementationEvent', 'Plateau', 'WorkPackage'],
  ],
];

const FILL_COLOURS: ReadonlyMap<string, string> = new Map([
  ...LAYERS.flatMap(([colour, classes]) => classes.map((name) => [name, colour] as const)),
  ['Grouping', WHITE],
  ['Location', '#edcfe2'],
  ['Junction', BLACK],
  ['DiagramModelGroup', '#d2d7d7'],
  ['DiagramModelNote', WHITE],
  // DiagramModelReferenceUIProvider.defaultColor
  ['DiagramModelReference', '#dcebeb'],
  ['DiagramModelImage', WHITE],
]);

/**
 * Archi's inbuilt default fill colour of a figure: by the class of its element for an element,
 * otherwise by the class of the diagram object.
 */
export function defaultFillColour(eClass: string): string {
  return FILL_COLOURS.get(eClass) ?? WHITE;
}

/** Archi's inbuilt default line colour: black for connections and junctions, else dark grey. */
export function defaultLineColour(eClass: string): string {
  return eClass === 'Junction' || eClass.endsWith('Connection') || eClass.endsWith('Relationship')
    ? BLACK
    : '#5c5c5c';
}

/** A colour from Archi's `#rrggbb` form, or `undefined` for anything else. */
export function parseColour(value: string | undefined): Rgb | undefined {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value?.trim() ?? '');
  if (match === null) {
    return undefined;
  }
  const [, red = '', green = '', blue = ''] = match;
  return { red: parseInt(red, 16), green: parseInt(green, 16), blue: parseInt(blue, 16) };
}

/** A colour in Archi's `#rrggbb` form (`convertRGBToString`). */
export function formatColour(rgb: Rgb): string {
  const hex = (value: number) => value.toString(16).padStart(2, '0');
  return `#${hex(rgb.red)}${hex(rgb.green)}${hex(rgb.blue)}`;
}

// Java multiplies an int by a float in single precision; Math.fround gives the same product.
function scale(colour: string, factor: number): string {
  const rgb = parseColour(colour);
  if (rgb === undefined) {
    return colour;
  }
  const times = (value: number) => toInt(Math.fround(value * Math.fround(factor)));
  return formatColour({ red: times(rgb.red), green: times(rgb.green), blue: times(rgb.blue) });
}

/** A darker colour, for the shaded parts of figures (`getDarkerColor`, factor 0.9). */
export function darkerColour(colour: string, factor = 0.9): string {
  return scale(colour, factor > 1 || factor < 0 ? 1 : factor);
}

/** The line colour derived from a fill colour (`getDerivedLineColor`, factor 0.7). */
export function derivedLineColour(fillColour: string): string {
  return scale(fillColour, 0.7);
}
