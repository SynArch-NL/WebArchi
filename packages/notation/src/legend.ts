// Legends: a note with the feature `legend` that lists the concepts of its view. Ported from
// Archi 5.10 (MIT, THIRD_PARTY_NOTICES.md), com.archimatetool.editor/…/diagram/figures/diagram/:
//   LegendGraphics.java   update (the entries, their colours, and their order), drawLegend (the
//                         rows and columns, with their margins), getDefaultSize, drawIcon (the
//                         origin of each class's icon), and drawSpecializationIcon
//   LegendFigure.java     a rectangle in the note's colours, with the legend in the font colour
// and the icon delegates of the relationship figures in …/diagram/figures/connections/
// (AccessConnectionFigure to TriggeringConnectionFigure, `getIconDelegate`), which the legend
// draws for relationships, and the icon delegate of JunctionFigure. The icons of elements are those
// of `icons.ts` with the fills of their delegates in the colour of the legend's scheme
// (`drawFilledIcon`).
//
// Deviations from Archi: the entries are computed from the view as read, not from a live model;
// the custom labels of Archi's legend preferences (`legendLabel_<class>`) have no counterpart, so
// every class has its default name (iteration 13, the preferences dialog in the backlog).

import {
  DEFAULT_NAMES,
  LEGEND_COLORS_CORE,
  LEGEND_COLORS_USER,
  LEGEND_SORT_NAME,
  isRelationshipType,
  isSubtypeOf,
  type LegendOptions,
} from '@webarchi/core';

import { defaultFillColour } from './colours.ts';
import type { FigureLegend, LegendEntry, LegendImage } from './figure-parts.ts';
import type { Bounds, Point } from './geometry.ts';
import { drawFilledIcon, iconOf } from './icons.ts';
import { pathData, svgElement, type SvgElement } from './svg.ts';
import { cssFontFamily, fontPixels, type Font, type TextMeasure } from './text.ts';

export type { FigureLegend, LegendEntry, LegendImage } from './figure-parts.ts';

/** What a legend's entries come from: the concepts of the view's components. */
export interface LegendConcept {
  readonly type: string;
  /** The primary specialization of the concept, if it has one. */
  readonly specialization?: { readonly id: string; readonly name: string };
  /** The image of that specialization: a path in the model's images. */
  readonly specializationImage?: string;
}

const LEFT_MARGIN = 5;
const ICON_MARGIN = 26;
const VERTICAL_START = 5;
const VERTICAL_SPACING = 22;

const TYPE_NAMES: Readonly<Record<string, string | undefined>> = DEFAULT_NAMES;

/** The order of the elements of a category (LegendGraphics.update's comparator). */
const CATEGORY_ORDER: readonly (readonly [string, number])[] = [
  ['StrategyElement', 0],
  ['BusinessElement', 1],
  ['ApplicationElement', 2],
  ['TechnologyElement', 3],
  ['PhysicalElement', 4],
  ['MotivationElement', 5],
  ['ImplementationMigrationElement', 6],
];

const collator = new Intl.Collator('en');

/**
 * The entries of a legend (`LegendGraphics.update`): every concept that a component of the view
 * shows, as its class or, with a primary specialization, as that specialization, each once with
 * its label and colour, as the options choose them; relationships last, elements by name or by
 * category and then by name.
 */
export function legendEntries(
  concepts: readonly LegendConcept[],
  options: LegendOptions,
  /** The model's fill colour of a class, for the colour scheme User; Archi's without one. */
  userFillColour: (type: string) => string | undefined = () => undefined,
): LegendEntry[] {
  const entries = new Map<string, LegendEntry>();
  for (const concept of concepts) {
    const relationship = isRelationshipType(concept.type);
    const background =
      options.colorScheme === LEGEND_COLORS_CORE
        ? defaultFillColour(concept.type)
        : options.colorScheme === LEGEND_COLORS_USER
          ? (userFillColour(concept.type) ?? defaultFillColour(concept.type))
          : undefined;
    const entry: LegendEntry | undefined =
      concept.specialization === undefined
        ? (options.elements && !relationship) || (options.relations && relationship)
          ? {
              key: concept.type,
              label: TYPE_NAMES[concept.type] ?? concept.type,
              iconClass: concept.type,
              ...(background === undefined ? {} : { background }),
            }
          : undefined
        : (options.specializationElements && !relationship) ||
            (options.specializationRelations && relationship)
          ? {
              key: concept.specialization.id,
              label: concept.specialization.name,
              iconClass: concept.type,
              ...(background === undefined ? {} : { background }),
              ...(concept.specializationImage === undefined
                ? {}
                : { imagePath: concept.specializationImage }),
            }
          : undefined;
    if (entry !== undefined) {
      entries.set(`${entry.key}\u0000${entry.label}\u0000${entry.background ?? ''}`, entry);
    }
  }
  const rank = (entry: LegendEntry) => {
    if (isRelationshipType(entry.iconClass)) {
      return 50;
    }
    if (options.sortMethod === LEGEND_SORT_NAME) {
      return 0;
    }
    return CATEGORY_ORDER.find(([superType]) => isSubtypeOf(entry.iconClass, superType))?.[1] ?? 10;
  };
  return [...entries.values()].sort(
    (a, b) => rank(a) - rank(b) || collator.compare(a.label, b.label),
  );
}

/** Where the rows of a legend go (`LegendGraphics.drawLegend`). */
export interface LegendLayout {
  readonly rows: readonly {
    readonly entry: LegendEntry;
    /** The left of the icon and the middle of the row. */
    readonly iconX: number;
    readonly midY: number;
    /** The top left of the text. */
    readonly textX: number;
    readonly textY: number;
  }[];
  /** The size that the legend needs (`getDefaultSize`); 0 by 0 without entries. */
  readonly width: number;
  readonly height: number;
}

/**
 * The rows of a legend in columns of `rowsPerColumn`, each row as high as the font or 22 pixels,
 * whichever is more, a column as wide as its widest text with the margins, and the width offset
 * between columns.
 */
export function layoutLegend(
  entries: readonly LegendEntry[],
  options: LegendOptions,
  bounds: Bounds,
  font: Font,
  measure: TextMeasure,
): LegendLayout {
  if (entries.length === 0) {
    return { rows: [], width: 0, height: 0 };
  }
  const fontHeight = measure.lineHeight(font);
  const rowHeight = Math.max(fontHeight, VERTICAL_SPACING);
  const halfHeight = Math.trunc(rowHeight / 2);
  const textOffset = Math.max(0, Math.trunc((VERTICAL_SPACING - fontHeight) / 2));
  const columns = Math.ceil(entries.length / options.rowsPerColumn);
  let iconX = bounds.x + LEFT_MARGIN;
  let textX = iconX + ICON_MARGIN;
  let y = bounds.y + VERTICAL_START;
  let height = 0;
  let maxTextWidth = 0;
  let widthOffset = 0;
  const rows: LegendLayout['rows'][number][] = [];
  entries.forEach((entry, index) => {
    if (index !== 0 && index % options.rowsPerColumn === 0) {
      y = bounds.y + VERTICAL_START;
      if (Math.trunc(index / options.rowsPerColumn) < columns) {
        widthOffset += options.widthOffset;
      }
      iconX += widthOffset;
      textX += widthOffset;
      maxTextWidth = 0;
    }
    maxTextWidth = Math.max(Math.ceil(measure.width(entry.label, font)), maxTextWidth);
    widthOffset = maxTextWidth + LEFT_MARGIN + ICON_MARGIN;
    rows.push({ entry, iconX, midY: y + halfHeight, textX, textY: y + textOffset });
    y += rowHeight;
    height = Math.max(y - bounds.y + VERTICAL_START, height);
  });
  return { rows, width: iconX + widthOffset - bounds.x, height };
}

/** The origin of a class's icon in a row (`LegendGraphics.drawIcon`). */
export function legendIconOrigin(type: string, iconX: number, midY: number): Point {
  if (isRelationshipType(type)) {
    return { x: iconX + 4, y: midY - 7 };
  }
  const [dx, dy] = ICON_ORIGINS.get(type) ?? [0, 0];
  return { x: iconX + dx, y: midY + dy };
}

const ICON_ORIGINS: ReadonlyMap<string, readonly [number, number]> = new Map([
  ['ApplicationComponent', [7, 7]],
  ['Artifact', [6, -8]],
  ['Assessment', [9, -6]],
  ['BusinessActor', [8, -8]],
  ['BusinessCollaboration', [5, -5]],
  ['ApplicationCollaboration', [5, -5]],
  ['TechnologyCollaboration', [5, -5]],
  ['BusinessEvent', [4, -5]],
  ['ApplicationEvent', [4, -5]],
  ['TechnologyEvent', [4, -5]],
  ['ImplementationEvent', [4, -5]],
  ['BusinessFunction', [6, 6]],
  ['ApplicationFunction', [6, 6]],
  ['TechnologyFunction', [6, 6]],
  ['BusinessInteraction', [11, -6]],
  ['ApplicationInteraction', [11, -6]],
  ['TechnologyInteraction', [11, -6]],
  ['BusinessInterface', [10, -5]],
  ['ApplicationInterface', [10, -5]],
  ['TechnologyInterface', [10, -5]],
  ['BusinessObject', [5, -5]],
  ['DataObject', [5, -5]],
  ['BusinessProcess', [5, -2]],
  ['ApplicationProcess', [5, -2]],
  ['TechnologyProcess', [5, -2]],
  ['BusinessRole', [4, -4]],
  ['BusinessService', [4, -5]],
  ['ApplicationService', [4, -5]],
  ['TechnologyService', [4, -5]],
  ['Capability', [5, -6]],
  ['CommunicationNetwork', [4, 1]],
  ['Constraint', [8, -5]],
  ['Contract', [5, -5]],
  ['CourseOfAction', [10, -7]],
  ['Deliverable', [5, -5]],
  ['Device', [6, -6]],
  ['DistributionNetwork', [5, 0]],
  ['Driver', [5, -6]],
  ['Equipment', [6, 1]],
  ['Facility', [5, 5]],
  ['Gap', [5, -6]],
  ['Goal', [5, -6]],
  ['Grouping', [5, -6]],
  ['Junction', [4, -8]],
  ['Location', [11, 7]],
  ['Material', [11, 0]],
  ['Meaning', [6, -4]],
  ['Node', [5, -4]],
  ['Outcome', [5, -6]],
  ['Path', [5, 0]],
  ['Plateau', [4, 3]],
  ['Principle', [5, -7]],
  ['Product', [5, -5]],
  ['Representation', [5, -5]],
  ['Requirement', [8, -5]],
  ['Resource', [4, -5]],
  ['Stakeholder', [5, -4]],
  ['SystemSoftware', [5, -5]],
  ['Value', [4, -5]],
  ['ValueStream', [4, -5]],
  ['WorkPackage', [5, -5]],
]);

const line = (parts: readonly (string | number)[], attributes: Record<string, string> = {}) =>
  svgElement('path', { d: pathData(parts), fill: 'none', ...attributes });
const ARROW = ['M', 8, 0, 'L', 13, 0, 'L', 13, 5];
const DIAGONAL = ['M', 0, 13, 'L', 13, 0];

/**
 * The icon of a relationship, relative to its origin, in the line colour (the relationship
 * figures' icon delegates): the diagonal of the relationship with its decoration.
 */
export function relationshipIcon(type: string): SvgElement[] {
  const filledHead = [
    line(DIAGONAL),
    svgElement('path', { d: pathData([...ARROW, 'Z']), fill: 'currentColor' }),
  ];
  switch (type) {
    case 'AccessRelationship':
      return [line(DIAGONAL, { 'stroke-dasharray': '1.5' }), line(ARROW)];
    case 'AggregationRelationship':
      return [
        svgElement('rect', { x: 0, y: 9, width: 4, height: 4, fill: 'none' }),
        line(['M', 4, 9, 'L', 13, 0]),
      ];
    case 'AssignmentRelationship':
      return [
        ...filledHead,
        svgElement('circle', { cx: 1.5, cy: 11.5, r: 2.5, fill: 'currentColor', stroke: 'none' }),
      ];
    case 'AssociationRelationship':
      return [line(DIAGONAL)];
    case 'CompositionRelationship':
      return [
        svgElement('rect', { x: 0, y: 9, width: 4, height: 4, fill: 'currentColor' }),
        line(['M', 4, 9, 'L', 13, 0]),
      ];
    case 'FlowRelationship':
      return [
        line(DIAGONAL, { 'stroke-dasharray': '3 1.5' }),
        svgElement('path', { d: pathData([...ARROW, 'Z']), fill: 'currentColor' }),
      ];
    case 'InfluenceRelationship':
      return [
        line(DIAGONAL, { 'stroke-dasharray': '3 1.5' }),
        line([...ARROW, 'M', 9, 8, 'L', 13, 8, 'M', 11, 6, 'L', 11, 10]),
      ];
    case 'RealizationRelationship':
      return [
        line(['M', 0, 13, 'L', 10, 3], { 'stroke-dasharray': '1.5' }),
        svgElement('path', { d: pathData(['M', 7, 0, 'L', 13, 0, 'L', 13, 6, 'Z']), fill: 'none' }),
      ];
    case 'ServingRelationship':
      return [line([...DIAGONAL, ...ARROW])];
    case 'SpecializationRelationship':
      return [
        line(['M', 0, 13, 'L', 10, 3]),
        svgElement('path', { d: pathData(['M', 7, 0, 'L', 13, 0, 'L', 13, 6, 'Z']), fill: 'none' }),
      ];
    case 'TriggeringRelationship':
      return filledHead;
    default:
      return [];
  }
}

/**
 * The icon of a junction (JunctionFigure's icon delegate): the dot with three short lines, all in
 * the colour of the legend's scheme, or in black without one.
 */
export function junctionIcon(colour: string): SvgElement[] {
  const square = (x: number, y: number) =>
    svgElement('rect', { x, y, width: 2, height: 2, fill: 'none', stroke: colour });
  return [
    square(2, 2),
    square(2, 12),
    square(14, 7),
    svgElement('path', {
      d: pathData(['M', 4, 4, 'L', 6, 6, 'M', 10, 8, 'L', 14, 8, 'M', 4, 12, 'L', 6, 10]),
      fill: 'none',
      stroke: colour,
    }),
    // fillOval on the pixels of SWT, half a pixel from the lines.
    svgElement('ellipse', { cx: 7.5, cy: 7.5, rx: 3, ry: 3, fill: colour, stroke: 'none' }),
  ];
}

const ICON_SIZE = 16;

/**
 * The size of a specialization's image in its icon (`ImageFactory.getScaledSize`): as it is when
 * it fits in 16 by 16, otherwise scaled to fit, rounded.
 */
function iconImageSize(image: LegendImage): { width: number; height: number } {
  const { width, height } = image;
  if (width <= 0 || height <= 0) {
    return { width: 0, height: 0 };
  }
  if (width <= ICON_SIZE && height <= ICON_SIZE) {
    return { width, height };
  }
  const ratio = Math.min(Math.fround(ICON_SIZE / width), Math.fround(ICON_SIZE / height));
  return { width: Math.round(width * ratio), height: Math.round(height * ratio) };
}

/**
 * The drawing of a legend's entries, in the coordinates of their layout: each icon at its origin,
 * in black and filled with its entry's colour, or the image of a specialization in an icon of 16
 * by 16, centred and scaled down to fit; and each label in the font and colour of the note.
 */
export function drawLegendEntries(
  layout: LegendLayout,
  font: Font,
  fontColour: string,
  ascent: number,
  images: ReadonlyMap<string, LegendImage> = new Map(),
): SvgElement[] {
  const shapes: SvgElement[] = [];
  const texts: SvgElement[] = [];
  for (const { entry, iconX, midY, textX, textY } of layout.rows) {
    const image = entry.imagePath === undefined ? undefined : images.get(entry.imagePath);
    if (image !== undefined) {
      const { width, height } = iconImageSize(image);
      shapes.push(
        svgElement('image', {
          href: image.href,
          x: iconX + 4 + Math.trunc((ICON_SIZE - width) / 2),
          y: midY - 8 + Math.trunc((ICON_SIZE - height) / 2),
          width,
          height,
          preserveAspectRatio: 'none',
        }),
      );
    } else {
      const origin = legendIconOrigin(entry.iconClass, iconX, midY);
      const drawn = isRelationshipType(entry.iconClass)
        ? relationshipIcon(entry.iconClass)
        : entry.iconClass === 'Junction'
          ? junctionIcon(entry.background ?? '#000000')
          : entry.background === undefined
            ? (iconOf(entry.iconClass)?.draw() ?? [])
            : drawFilledIcon(entry.iconClass, entry.background);
      shapes.push(
        svgElement(
          'g',
          {
            transform: `translate(${String(origin.x + 0.5)} ${String(origin.y + 0.5)})`,
            fill: 'none',
            stroke: '#000000',
            color: '#000000',
            'stroke-width': 1,
          },
          drawn,
        ),
      );
    }
    texts.push({ tag: 'text', attributes: { x: textX, y: textY + ascent }, text: entry.label });
  }
  return [
    ...shapes,
    svgElement(
      'g',
      {
        'font-family': cssFontFamily(font),
        'font-size': fontPixels(font),
        'font-weight': font.bold ? 'bold' : undefined,
        'font-style': font.italic ? 'italic' : undefined,
        fill: fontColour,
      },
      texts,
    ),
  ];
}

/** The size of a new legend (`NoteUIProvider.getDefaultSize`), and of one without entries. */
export const LEGEND_DEFAULT_SIZE = { width: 210, height: 320 } as const;

/**
 * The default size of a legend's figure (`LegendFigure.getDefaultSize`): the size that its entries
 * need in its font, or 210 by 320 when it has none.
 */
export function legendSize(
  legend: FigureLegend,
  font: Font,
  measure: TextMeasure,
): { width: number; height: number } {
  const { width, height } = layoutLegend(
    legend.entries,
    legend.options,
    { x: 0, y: 0, width: 0, height: 0 },
    font,
    measure,
  );
  return width === 0 && height === 0 ? LEGEND_DEFAULT_SIZE : { width, height };
}

/**
 * The legend inside a figure's bounds (`LegendFigure.paintFigure`), clipped to them as draw2d
 * clips a figure's painting; a nested `svg` element clips without an id.
 */
export function legendShapes(
  legend: FigureLegend,
  bounds: Bounds,
  font: Font,
  fontColour: string,
  measure: TextMeasure,
): SvgElement[] {
  const layout = layoutLegend(
    legend.entries,
    legend.options,
    { x: 0, y: 0, width: bounds.width, height: bounds.height },
    font,
    measure,
  );
  if (layout.rows.length === 0) {
    return [];
  }
  const ascent = measure.ascent?.(font) ?? Math.round(measure.lineHeight(font) * 0.8);
  return [
    svgElement(
      'svg',
      { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, overflow: 'hidden' },
      drawLegendEntries(layout, font, fontColour, ascent, legend.images),
    ),
  ];
}
