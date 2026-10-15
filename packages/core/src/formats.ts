// The formats of diagram components: the values that Archi's Appearance, Figure, Image, and Legend
// tabs edit, which component has which, how each is stored, and its default. Ported from Archi
// (MIT, THIRD_PARTY_NOTICES.md), com.archimatetool.editor/…:
//   propertysections/*Section.java (their Filter classes)   which sections a component shows
//   ui/factory/IObjectUIProvider.java, AbstractGraphicalObjectUIProvider.java,
//   elements/AbstractArchimateElementUIProvider.java, elements/JunctionUIProvider.java,
//   elements/GroupingUIProvider.java, diagram/DiagramImageUIProvider.java,
//   diagram/NoteUIProvider.java, diagram/DiagramModelReferenceUIProvider.java
//                                   shouldExposeFeature, hasIcon, hasAlternateFigure, and the
//                                   default line style
//   propertysections/*Composite.java and the commands of diagram/commands/   the values and their
//                                   stored forms
// and com.archimatetool.model/…: IDiagramModelObject, IDiagramModelArchimateObject,
// IDiagramModelConnection, ITextAlignment, ITextPosition, IIconic, and FeaturesEList (getInt,
// getBoolean: Java's Integer.valueOf and Boolean.valueOf).
//
// A format is a value of a component as one of Archi's controls edits it: an attribute of the
// ecore (`fillColor`, `alpha`, `type` as `figure` or `connectionStyle`, …) or a feature
// (`gradient`, `lineAlpha`, `iconColor`, …). A value equal to its default is not stored, as EMF
// does not write an attribute at its default and `FeaturesEList.putString` removes a feature at
// its default. Deviations from Archi: the component is a plain value that says what it is (its
// class, the class of its concept, and whether a note is a legend) instead of an EMF object with
// a UI provider; the sketch and canvas classes, which WebArchi does not edit, have no formats.

import type { Feature } from './generated/model-types.ts';
import { getFeature, putFeature } from './features.ts';
import { parseFontData } from './fonts.ts';
import {
  DEFAULT_LEGEND_OPTIONS,
  LEGEND_FEATURE,
  isValidLegendOptions,
  legendOptionsString,
  parseLegendOptions,
  type LegendOptions,
} from './legend-options.ts';
import { createObject } from './model.ts';

/** What a diagram component is, as far as its formats depend on it. */
export interface ComponentKind {
  /** Its class: `DiagramModelArchimateObject`, `DiagramModelGroup`, `DiagramModelNote`, … */
  readonly eClass: string;
  /** The class of the element that an object shows, or of the relationship of a connection. */
  readonly conceptType?: string;
  /** Whether a note is a legend: it has the feature `legend`. */
  readonly legend?: boolean;
}

/** The formats, in the order of Archi's tabs: Appearance, Figure, Image, and Legend. */
export const FORMAT_NAMES = [
  'fillColor',
  'gradient',
  'alpha',
  'borderColor',
  'lineColor',
  'deriveElementLineColor',
  'lineWidth',
  'lineAlpha',
  'lineStyle',
  'borderType',
  'iconColor',
  'textAlignment',
  'textPosition',
  'font',
  'fontColor',
  'nameVisible',
  'textRelativePosition',
  'connectionStyle',
  'hideJunctionArrows',
  'figure',
  'iconVisible',
  'imageSource',
  'imagePath',
  'imagePosition',
  'legend',
] as const;

export type FormatName = (typeof FORMAT_NAMES)[number];

/**
 * Formats of a component, each optional: a colour as `#rrggbb` or `null` for the default, a
 * number in the encoding that Archi stores, a flag, a font as SWT's string or `null`, an image's
 * path or `null`, and a legend's options.
 */
export interface Formats {
  /** The fill colour; `null` for the default of the class (`FillColorCommand`). */
  readonly fillColor?: string | null;
  /** The gradient: -1 none, 0 top, 1 left, 2 right, 3 bottom (`GradientComposite`). */
  readonly gradient?: number;
  /** The fill opacity, 0 to 255 (`DiagramModelObjectAlphaCommand`). */
  readonly alpha?: number;
  /** The border of an image object; `null` for none (`BorderColorSection`). */
  readonly borderColor?: string | null;
  /** The line colour; `null` for the default (`LineColorCommand`). */
  readonly lineColor?: string | null;
  /** Whether an object's line colour derives from its fill colour ("Derive from fill colour"). */
  readonly deriveElementLineColor?: boolean;
  /** The line width: 1 normal, 2 medium, 3 heavy (`LineWidthComposite`). */
  readonly lineWidth?: number;
  /** The line opacity, 0 to 255 (`DiagramModelObjectOutlineAlphaCommand`). */
  readonly lineAlpha?: number;
  /** An object's line style: 0 solid, 1 dashed, 2 dotted, 3 none (`LineStyleComposite`). */
  readonly lineStyle?: number;
  /** A group's border, 0 tabbed or 1 rectangle; a note's, 0 dog ear, 1 rectangle, or 2 none. */
  readonly borderType?: number;
  /** The colour of an element's icon; `null` for the default, black (`IconColorSection`). */
  readonly iconColor?: string | null;
  /** The text alignment: 1 left, 2 centre, 4 right (`ITextAlignment`). */
  readonly textAlignment?: number;
  /**
   * An object's text position, 0 top, 1 centre, 2 bottom (`ITextPosition`); a connection's label
   * position, 0 source, 1 middle, 2 target (`ConnectionTextPositionCommand`).
   */
  readonly textPosition?: number;
  /** The font as SWT's string; `null` for the default view font (`FontStyleCommand`). */
  readonly font?: string | null;
  /** The font colour; `null` for the default, black (`FontColorCommand`). */
  readonly fontColor?: string | null;
  /** Whether a connection shows its label ("Show Label", `nameVisible`). */
  readonly nameVisible?: boolean;
  /**
   * The offset of a connection's label at its middle: 2 centre, 1 north, 4 south, 16 east, 8
   * west, 17 north-east, 9 north-west, 20 south-east, 12 south-west (`textRelativePosition`).
   */
  readonly textRelativePosition?: number;
  /**
   * The line and arrows of a plain connection, Archi's `type` bits: the line 0 solid, 2 dashed, 4
   * dotted; the target's arrow 1 filled, 16 hollow, 64 line; the source's 8, 32, 128.
   */
  readonly connectionStyle?: number;
  /** Whether the connections of a junction hide their arrowheads at it. */
  readonly hideJunctionArrows?: boolean;
  /** An element's figure: 0 the rectangle with an icon, 1 its own shape (`type`). */
  readonly figure?: number;
  /** Show Icon: 0 if no image is defined, 1 always, 2 never (`iconVisible`). */
  readonly iconVisible?: number;
  /** An element's image: 0 from its specialization, 1 its own (`imageSource`). */
  readonly imageSource?: number;
  /** The path of an image that the model holds; `null` for none (`imagePath`). */
  readonly imagePath?: string | null;
  /**
   * The position of the image: 0 top left, 1 top centre, 2 top right, 3 middle left, 4 middle
   * centre, 5 middle right, 6 bottom left, 7 bottom centre, 8 bottom right, 9 fill.
   */
  readonly imagePosition?: number;
  /** A legend's options. */
  readonly legend?: LegendOptions;
}

type Fields = Readonly<Record<string, unknown>>;

const OBJECT_CLASSES: ReadonlySet<string> = new Set([
  'DiagramModelArchimateObject',
  'DiagramModelGroup',
  'DiagramModelNote',
  'DiagramModelReference',
  'DiagramModelImage',
]);
const CONNECTION_CLASSES: ReadonlySet<string> = new Set([
  'DiagramModelArchimateConnection',
  'DiagramModelConnection',
]);
/** The objects with a text position and an image of their own (`ITextPosition`, `IIconic`). */
const ICONIC_CLASSES: ReadonlySet<string> = new Set([
  'DiagramModelArchimateObject',
  'DiagramModelGroup',
  'DiagramModelNote',
  'DiagramModelReference',
]);

/** Whether a component is a diagram object (`IDiagramModelObject`) that WebArchi formats. */
export function isFormattedObject(kind: ComponentKind): boolean {
  return OBJECT_CLASSES.has(kind.eClass);
}

/** Whether a component is a connection (`IDiagramModelConnection`). */
export function isFormattedConnection(kind: ComponentKind): boolean {
  return CONNECTION_CLASSES.has(kind.eClass);
}

const isJunction = (kind: ComponentKind) =>
  kind.eClass === 'DiagramModelArchimateObject' && kind.conceptType === 'Junction';

const JUNCTION_FEATURES: ReadonlySet<string> = new Set([
  'properties',
  'lineColor',
  'lineWidth',
  'deriveElementLineColor',
  'lineAlpha',
  'fillColor',
  'alpha',
]);
const IMAGE_FEATURES: ReadonlySet<string> = new Set([
  'properties',
  'lineWidth',
  'borderColor',
  'alpha',
  'lineAlpha',
  'lineStyle',
]);
const LEGEND_HIDDEN_FEATURES: ReadonlySet<string> = new Set([
  'content',
  'labelExpression',
  'imagePath',
  'imagePosition',
  'textAlignment',
  'textPosition',
  'borderType',
]);

/**
 * Whether the UI provider of a component exposes a feature of the ecore or a feature by its name
 * (`IObjectUIProvider.shouldExposeFeature`): a junction only its fill, line, and opacities; an
 * image object its opacities, line, and border; a legend everything but its text, label, image,
 * alignment, position, and border; a view reference everything but an icon colour.
 */
export function exposesFeature(kind: ComponentKind, name: string): boolean {
  if (isJunction(kind)) {
    return JUNCTION_FEATURES.has(name);
  }
  switch (kind.eClass) {
    case 'DiagramModelImage':
      return IMAGE_FEATURES.has(name);
    case 'DiagramModelNote':
      return kind.legend !== true || !LEGEND_HIDDEN_FEATURES.has(name);
    case 'DiagramModelReference':
      return name !== 'iconColor';
    default:
      return true;
  }
}

/** Whether a component has an icon (`IGraphicalObjectUIProvider.hasIcon`). */
export function hasIcon(kind: ComponentKind): boolean {
  return (
    (kind.eClass === 'DiagramModelArchimateObject' && !isJunction(kind)) ||
    kind.eClass === 'DiagramModelReference'
  );
}

/** Whether an element's object has two figures (`IArchimateElementUIProvider.hasAlternateFigure`). */
export function hasAlternateFigure(kind: ComponentKind): boolean {
  return kind.eClass === 'DiagramModelArchimateObject' && !isJunction(kind);
}

/**
 * Whether a component has a format: whether the property section that edits it shows for the
 * component, and the control within it, as Archi's filters decide.
 */
export function hasFormat(kind: ComponentKind, name: FormatName): boolean {
  const object = isFormattedObject(kind);
  const connection = isFormattedConnection(kind);
  const exposes = (feature: string) => exposesFeature(kind, feature);
  switch (name) {
    case 'fillColor':
    case 'gradient':
    case 'alpha':
    case 'deriveElementLineColor':
    case 'lineAlpha':
    case 'lineStyle':
      return object && exposes(name);
    case 'borderColor':
      return kind.eClass === 'DiagramModelImage' && exposes(name);
    case 'lineColor':
    case 'lineWidth':
    case 'textAlignment':
    case 'font':
    case 'fontColor':
      return (object || connection) && exposes(name);
    case 'borderType':
      return (
        (kind.eClass === 'DiagramModelGroup' || kind.eClass === 'DiagramModelNote') && exposes(name)
      );
    case 'iconColor':
    case 'imageSource':
      return kind.eClass === 'DiagramModelArchimateObject' && exposes(name);
    case 'textPosition':
      return (connection || ICONIC_CLASSES.has(kind.eClass)) && exposes(name);
    case 'nameVisible':
    case 'textRelativePosition':
      return connection;
    case 'connectionStyle':
      return kind.eClass === 'DiagramModelConnection';
    case 'hideJunctionArrows':
      return isJunction(kind);
    case 'figure':
      return hasAlternateFigure(kind);
    case 'iconVisible':
      return object && hasIcon(kind);
    case 'imagePath':
      // An image object chooses its image on the Main tab (DiagramModelImageSection), which
      // asks nothing of its provider.
      return (
        kind.eClass === 'DiagramModelImage' ||
        (ICONIC_CLASSES.has(kind.eClass) && exposes('imagePath'))
      );
    case 'imagePosition':
      return ICONIC_CLASSES.has(kind.eClass) && exposes('imagePath') && exposes(name);
    case 'legend':
      return kind.eClass === 'DiagramModelNote' && kind.legend === true;
  }
}

/** The formats that a component has, in the order of Archi's tabs. */
export function formatsOf(kind: ComponentKind): readonly FormatName[] {
  return FORMAT_NAMES.filter((name) => hasFormat(kind, name));
}

/**
 * Whether a component or a folder (`eClass` `Folder`) has a label expression: the Label tab shows
 * for it (`LabelRendererSection`: `TextRenderer.isSupportedObject` and the exposed feature). Every
 * component but a junction, a legend, and an image object has one.
 */
export function hasLabelExpression(kind: ComponentKind): boolean {
  switch (kind.eClass) {
    case 'DiagramModelArchimateObject':
      return !isJunction(kind);
    case 'DiagramModelNote':
      return exposesFeature(kind, 'labelExpression');
    case 'DiagramModelArchimateConnection':
    case 'DiagramModelConnection':
    case 'DiagramModelGroup':
    case 'DiagramModelReference':
    case 'Folder':
      return true;
    default:
      return false;
  }
}

/** Archi's line styles of an object (`IDiagramModelObject.LINE_STYLE_*`). */
export const LINE_STYLE_SOLID = 0;
export const LINE_STYLE_DASHED = 1;
export const LINE_STYLE_DOTTED = 2;
export const LINE_STYLE_NONE = 3;

/** The line style of an object without one: dashed for a grouping, else solid. */
export function defaultLineStyle(kind: ComponentKind): number {
  return kind.eClass === 'DiagramModelArchimateObject' && kind.conceptType === 'Grouping'
    ? LINE_STYLE_DASHED
    : LINE_STYLE_SOLID;
}

/** The value of a format that a component does not store. */
export function defaultFormat<Name extends FormatName>(
  kind: ComponentKind,
  name: Name,
): NonNullable<Formats[Name]> | null {
  const value = ((): unknown => {
    switch (name) {
      case 'fillColor':
      case 'borderColor':
      case 'lineColor':
      case 'iconColor':
      case 'font':
      case 'fontColor':
      case 'imagePath':
        return null;
      case 'gradient':
        return -1;
      case 'alpha':
      case 'lineAlpha':
        return 255;
      case 'deriveElementLineColor':
      case 'nameVisible':
        return true;
      case 'hideJunctionArrows':
        return false;
      case 'lineWidth':
        return 1;
      case 'lineStyle':
        return defaultLineStyle(kind);
      case 'textAlignment':
        return 2;
      case 'textPosition':
        return isFormattedConnection(kind) ? 1 : 0;
      case 'textRelativePosition':
        return 2;
      case 'imagePosition':
        return 2;
      case 'legend':
        return DEFAULT_LEGEND_OPTIONS;
      default:
        return 0;
    }
  })();
  return value as NonNullable<Formats[Name]> | null;
}

/** How a format is stored: an attribute of the ecore, or a feature with the default it omits. */
type Storage =
  | { readonly kind: 'text'; readonly attribute: string }
  | { readonly kind: 'number'; readonly attribute: string }
  | { readonly kind: 'feature'; readonly feature: string };

function storageOf(name: FormatName): Storage {
  switch (name) {
    case 'fillColor':
    case 'borderColor':
    case 'lineColor':
    case 'font':
    case 'fontColor':
    case 'imagePath':
      return { kind: 'text', attribute: name };
    case 'alpha':
      return { kind: 'number', attribute: 'alpha' };
    case 'lineWidth':
      return { kind: 'number', attribute: 'lineWidth' };
    case 'textAlignment':
      return { kind: 'number', attribute: 'textAlignment' };
    case 'textPosition':
      return { kind: 'number', attribute: 'textPosition' };
    case 'borderType':
      return { kind: 'number', attribute: 'borderType' };
    case 'imagePosition':
      return { kind: 'number', attribute: 'imagePosition' };
    case 'figure':
    case 'connectionStyle':
      return { kind: 'number', attribute: 'type' };
    default:
      return { kind: 'feature', feature: name };
  }
}

const featuresOf = (component: Fields): readonly Feature[] =>
  Array.isArray(component.features) ? (component.features as readonly Feature[]) : [];

/** Java's `Integer.valueOf` of a feature: an optional sign and digits, within an int. */
function javaInteger(value: string | undefined): number | undefined {
  if (value === undefined || !/^[+-]?\d+$/.test(value)) {
    return undefined;
  }
  const parsed = Number(value);
  return parsed >= -2147483648 && parsed <= 2147483647 ? parsed : undefined;
}

/** The value of a feature as `FeaturesEList.getInt` reads it. */
export function featureInteger(component: Fields, name: string, defaultValue: number): number {
  return javaInteger(getFeature(featuresOf(component), name)?.value) ?? defaultValue;
}

/** The value of a feature as `FeaturesEList.getBoolean` reads it: only `true`, in any case. */
export function featureBoolean(component: Fields, name: string, defaultValue: boolean): boolean {
  const value = getFeature(featuresOf(component), name)?.value;
  return value === undefined ? defaultValue : value.toLowerCase() === 'true';
}

/** The class, concept class, and legend of a component, from its JSON and its concept's type. */
export function componentKindOf(component: Fields, conceptType?: string): ComponentKind {
  const eClass = typeof component.eClass === 'string' ? component.eClass : '';
  return {
    eClass,
    ...(conceptType === undefined ? {} : { conceptType }),
    ...(eClass === 'DiagramModelNote' &&
    getFeature(featuresOf(component), LEGEND_FEATURE) !== undefined
      ? { legend: true }
      : {}),
  };
}

/**
 * The value of a format of a component, its default when the component does not store it: a
 * colour, font, or image as stored, an empty one as `null`; a line style at its default
 * (`LINE_STYLE_DEFAULT`, -1) as the class's (`getFeatureValue`); a legend's options parsed.
 */
export function readFormat<Name extends FormatName>(
  component: Fields,
  kind: ComponentKind,
  name: Name,
): NonNullable<Formats[Name]> | null {
  const fallback = defaultFormat(kind, name);
  const storage = storageOf(name);
  const result = ((): unknown => {
    switch (storage.kind) {
      case 'text': {
        const value = component[storage.attribute];
        return typeof value === 'string' && value !== '' ? value : null;
      }
      case 'number': {
        const value = component[storage.attribute];
        return typeof value === 'number' ? value : fallback;
      }
      case 'feature':
        switch (name) {
          case 'deriveElementLineColor':
          case 'nameVisible':
          case 'hideJunctionArrows':
            return featureBoolean(component, name, fallback as boolean);
          case 'iconColor': {
            const value = getFeature(featuresOf(component), name)?.value;
            return value === undefined || value === '' ? null : value;
          }
          case 'lineStyle': {
            const value = featureInteger(component, name, -1);
            return value === -1 ? fallback : value;
          }
          case 'legend':
            return parseLegendOptions(getFeature(featuresOf(component), LEGEND_FEATURE)?.value);
          default:
            return featureInteger(component, name, fallback as number);
        }
    }
  })();
  return result as NonNullable<Formats[Name]> | null;
}

/** The formats of a component, every one that it has. */
export function readFormats(component: Fields, kind: ComponentKind): Formats {
  return Object.fromEntries(
    formatsOf(kind).map((name) => [name, readFormat(component, kind, name)]),
  );
}

const COLOUR = /^#[0-9a-f]{6}$/i;
const CONNECTION_LINES = [0, 2, 4];
const TARGET_ARROWS = [0, 1, 16, 64];
const SOURCE_ARROWS = [0, 8, 32, 128];
const RELATIVE_POSITIONS = [2, 1, 4, 16, 8, 17, 9, 20, 12];

const inRange = (value: unknown, min: number, max: number) =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const colourOrNull = (value: unknown) =>
  value === null || (typeof value === 'string' && COLOUR.test(value));

/**
 * Whether a value is one that a format takes for a component, as Archi's controls offer it, or
 * the reason it is not.
 */
export function formatValueProblem(
  kind: ComponentKind,
  name: FormatName,
  value: unknown,
): string | undefined {
  const ok = ((): boolean => {
    switch (name) {
      case 'fillColor':
      case 'borderColor':
      case 'lineColor':
      case 'iconColor':
      case 'fontColor':
        return colourOrNull(value);
      case 'gradient':
        return inRange(value, -1, 3);
      case 'alpha':
      case 'lineAlpha':
        return inRange(value, 0, 255);
      case 'deriveElementLineColor':
      case 'nameVisible':
      case 'hideJunctionArrows':
        return typeof value === 'boolean';
      case 'lineWidth':
        return inRange(value, 1, 3);
      case 'lineStyle':
        return inRange(value, LINE_STYLE_SOLID, LINE_STYLE_NONE);
      case 'borderType':
        return inRange(value, 0, kind.eClass === 'DiagramModelNote' ? 2 : 1);
      case 'textAlignment':
        return value === 1 || value === 2 || value === 4;
      case 'textPosition':
      case 'imageSource':
        return inRange(value, 0, name === 'imageSource' ? 1 : 2);
      case 'font':
        return value === null || (typeof value === 'string' && parseFontData(value) !== undefined);
      case 'textRelativePosition':
        return typeof value === 'number' && RELATIVE_POSITIONS.includes(value);
      case 'connectionStyle': {
        if (!inRange(value, 0, 255)) {
          return false;
        }
        const bits = value as number;
        const line = bits & 6;
        const target = bits & (1 | 16 | 64);
        const source = bits & (8 | 32 | 128);
        return (
          CONNECTION_LINES.includes(line) &&
          TARGET_ARROWS.includes(target) &&
          SOURCE_ARROWS.includes(source)
        );
      }
      case 'figure':
        return inRange(value, 0, 1);
      case 'iconVisible':
        return inRange(value, 0, 2);
      case 'imagePath':
        return value === null || (typeof value === 'string' && value.trim() !== '');
      case 'imagePosition':
        return inRange(value, 0, 9);
      case 'legend':
        return isLegendOptionsValue(value) && isValidLegendOptions(value);
    }
  })();
  return ok ? undefined : `${JSON.stringify(value)} is not a value of ${name}`;
}

function isLegendOptionsValue(value: unknown): value is LegendOptions {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const options = value as Record<string, unknown>;
  return (
    ['elements', 'relations', 'specializationElements', 'specializationRelations'].every(
      (key) => typeof options[key] === 'boolean',
    ) &&
    ['rowsPerColumn', 'widthOffset', 'colorScheme', 'sortMethod'].every(
      (key) => typeof options[key] === 'number',
    )
  );
}

/** A colour as Archi writes it, `#rrggbb` in lower case (`ColorFactory.convertRGBToString`). */
const normalColour = (value: string | null) => (value === null ? null : value.toLowerCase());

/**
 * The component with a format set to a value: an attribute at its default, or a colour, font, or
 * image that is `null`, is removed; a feature at its default is removed and otherwise keeps its
 * place (`putFeature`). The value must be one that the format takes (`formatValueProblem`).
 */
export function writeFormat<Component extends Fields>(
  component: Component,
  kind: ComponentKind,
  name: FormatName,
  value: unknown,
): Component {
  const storage = storageOf(name);
  switch (storage.kind) {
    case 'text': {
      const text =
        name === 'font' || name === 'imagePath'
          ? (value as string | null)
          : normalColour(value as string | null);
      if (text !== null) {
        return { ...component, [storage.attribute]: text };
      }
      return Object.fromEntries(
        Object.entries(component).filter(([key]) => key !== storage.attribute),
      ) as Component;
    }
    case 'number':
      // A model object holds every numeric attribute, its default too; the RDF mapping leaves a
      // value at its default out, as EMF does.
      return { ...component, [storage.attribute]: value };
    case 'feature': {
      const features = featuresOf(component);
      const create = (featureName: string, featureValue: string) =>
        createObject('Feature', { name: featureName, value: featureValue });
      const next = ((): readonly Feature[] => {
        switch (name) {
          case 'iconColor':
            return putFeature(features, name, normalColour(value as string | null) ?? '', '');
          case 'lineStyle':
            return putFeature(features, name, String(value), String(defaultLineStyle(kind)));
          case 'legend':
            return putLegend(features, value as LegendOptions, create);
          default: {
            const fallback = defaultFormat(kind, name);
            return putFeature(features, name, String(value), String(fallback));
          }
        }
      })();
      return { ...component, features: next };
    }
  }
}

/** A legend's options always stay stored: without its feature, a legend is a note. */
function putLegend(
  features: readonly Feature[],
  options: LegendOptions,
  create: (name: string, value: string) => Feature,
): readonly Feature[] {
  const value = legendOptionsString(options);
  const index = features.findIndex((feature) => feature.name === LEGEND_FEATURE);
  if (index < 0) {
    return [...features, create(LEGEND_FEATURE, value)];
  }
  return features.map((feature, position) =>
    position === index && feature.value !== value ? { ...feature, value } : feature,
  );
}

/** The component with every format of `formats` written (`writeFormat`). */
export function writeFormats<Component extends Fields>(
  component: Component,
  kind: ComponentKind,
  formats: Formats,
): Component {
  let result = component;
  for (const name of FORMAT_NAMES) {
    if (name in formats) {
      result = writeFormat(result, kind, name, formats[name]);
    }
  }
  return result;
}

/** Whether two values of a format are the same. */
export function sameFormatValue(name: FormatName, left: unknown, right: unknown): boolean {
  if (name === 'legend') {
    return (
      left !== null &&
      right !== null &&
      legendOptionsString(left as LegendOptions) === legendOptionsString(right as LegendOptions)
    );
  }
  if (
    typeof left === 'string' &&
    typeof right === 'string' &&
    name !== 'font' &&
    name !== 'imagePath'
  ) {
    return left.toLowerCase() === right.toLowerCase();
  }
  return left === right;
}

/**
 * The size of an object whose image fills it, or of an image object, at the image's aspect ratio
 * (`ResetAspectRatioAction`): the larger side stays, the other follows the image, when the ratios
 * differ by more than 0.01; `undefined` when nothing changes or the sizes are not positive.
 */
export function aspectRatioSize(
  size: { readonly width: number; readonly height: number },
  image: { readonly width: number; readonly height: number },
): { readonly width: number; readonly height: number } | undefined {
  if (size.width < 1 || size.height < 1 || image.width === 0 || image.height === 0) {
    return undefined;
  }
  // Java divides floats in single precision, and casts to an int by truncation.
  const current = Math.fround(size.height / size.width);
  const ratio = Math.fround(image.height / image.width);
  if (ratio === 0 || Math.abs(Math.fround(ratio - current)) <= 0.01) {
    return undefined;
  }
  return size.width < size.height
    ? { width: Math.trunc(Math.fround(size.height / ratio)), height: size.height }
    : { width: size.width, height: Math.trunc(Math.fround(size.width * ratio)) };
}
