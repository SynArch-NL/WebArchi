// The appearance defaults of a model: the formats that new diagram components get. Based on
// Archi (MIT, THIRD_PARTY_NOTICES.md), com.archimatetool.editor/…:
//   diagram/ArchimateDiagramModelFactory.java   the figure of a new element's object, and the
//                                               colours of every new object and connection
//   diagram/commands/AddDiagramModelReferenceCommand.java   the colours of a new view reference
//   ui/factory/diagram/NoteUIProvider.java, GroupUIProvider.java,
//   ui/factory/elements/GroupingUIProvider.java   the text alignment of a new note, group, grouping
//   ui/ColorFactory.java                        setDefaultColors and the preference keys of the
//                                               fill and line colours
//   preferences/ColoursPreferencePage.java, DiagramFiguresPreferencePage.java,
//   PreferenceInitializer.java                  which classes have a colour and a figure, and
//                                               the defaults
//
// WebArchi: the defaults are the model's, stored as features of the model, which an `.archimate`
// file keeps and Archi ignores (refinement of iteration 13). Archi keeps them as preferences of
// each workspace and draws an object without a colour in the preference's colour, which would
// show one model differently to every user. Here they give new components explicit values, as
// Archi does with "Save the default colours for elements in the model file", so that a component
// without a colour keeps Archi's inbuilt one, and Archi shows an exported model as WebArchi does.

import { ELEMENT_TYPES } from './generated/metamodel.ts';
import {
  isFormattedConnection,
  isFormattedObject,
  writeFormats,
  type ComponentKind,
  type Formats,
} from './formats.ts';
import { LEGEND_MODEL_NAME } from './legend-options.ts';

export interface AppearanceDefaults {
  /**
   * The fill colour of new objects as `#rrggbb`, by class: an element class, `DiagramModelNote`,
   * `DiagramModelGroup`, or `DiagramModelLegend` (Archi's `defaultFillColour_<class>`). A class
   * without one gets Archi's inbuilt colour.
   */
  readonly fillColours: Readonly<Record<string, string>>;
  /** The line colour of new objects (`defaultElementLineColor`), or `null` for Archi's. */
  readonly elementLineColour: string | null;
  /** The line colour of new connections (`defaultConnectionLineColor`), or `null` for Archi's. */
  readonly connectionLineColour: string | null;
  /** Whether new objects derive their line colour from their fill colour (on by default). */
  readonly deriveElementLineColours: boolean;
  /** The figure of new objects by element class, 0 or 1 (`defaultFigure<class>`), 0 if absent. */
  readonly figures: Readonly<Record<string, number>>;
}

/** Archi's defaults: no colours of their own, derived line colours, and figure 0 everywhere. */
export const DEFAULT_APPEARANCE_DEFAULTS: AppearanceDefaults = {
  fillColours: {},
  elementLineColour: null,
  connectionLineColour: null,
  deriveElementLineColours: true,
  figures: {},
};

/** The classes with a default fill colour, in the order of Archi's colours preferences. */
export const FILL_COLOUR_CLASSES: readonly string[] = [
  ...ELEMENT_TYPES,
  'DiagramModelNote',
  'DiagramModelGroup',
  LEGEND_MODEL_NAME,
];

/** The element classes with a choice of figure: all but the junction. */
export const FIGURE_CLASSES: readonly string[] = ELEMENT_TYPES.filter(
  (type) => type !== 'Junction',
);

/** The features of a model that hold its appearance defaults. */
export const APPEARANCE_FEATURES = {
  fillColour: (className: string) => `appearance.fillColour.${className}`,
  elementLineColour: 'appearance.elementLineColour',
  connectionLineColour: 'appearance.connectionLineColour',
  deriveElementLineColours: 'appearance.deriveElementLineColours',
  figure: (className: string) => `appearance.figure.${className}`,
} as const;

const PREFIX = 'appearance.';
const COLOUR = /^#[0-9a-f]{6}$/;

/**
 * The appearance defaults that a model's features hold, Archi's for those it does not: a colour
 * that is not `#rrggbb` in lower case, a flag that is not `true` or `false`, or a figure that is
 * not 1 gives the default.
 */
export function appearanceDefaultsOf(
  features: readonly { readonly name: string; readonly value: string }[],
): AppearanceDefaults {
  const valueOf = (name: string) => features.find((feature) => feature.name === name)?.value;
  const colour = (name: string) => {
    const value = valueOf(name);
    return value !== undefined && COLOUR.test(value) ? value : null;
  };
  const fillColours: Record<string, string> = {};
  for (const className of FILL_COLOUR_CLASSES) {
    const value = colour(APPEARANCE_FEATURES.fillColour(className));
    if (value !== null) {
      fillColours[className] = value;
    }
  }
  const figures: Record<string, number> = {};
  for (const className of FIGURE_CLASSES) {
    if (valueOf(APPEARANCE_FEATURES.figure(className)) === '1') {
      figures[className] = 1;
    }
  }
  return {
    fillColours,
    elementLineColour: colour(APPEARANCE_FEATURES.elementLineColour),
    connectionLineColour: colour(APPEARANCE_FEATURES.connectionLineColour),
    deriveElementLineColours: valueOf(APPEARANCE_FEATURES.deriveElementLineColours) !== 'false',
    figures,
  };
}

/** The reason that appearance defaults cannot be stored, or `undefined` when they can. */
export function appearanceDefaultsProblem(defaults: AppearanceDefaults): string | undefined {
  for (const [className, value] of Object.entries(defaults.fillColours)) {
    if (!FILL_COLOUR_CLASSES.includes(className)) {
      return `${className} has no default fill colour`;
    }
    if (!/^#[0-9a-f]{6}$/i.test(value)) {
      return `${value} is not a colour (#rrggbb)`;
    }
  }
  for (const value of [defaults.elementLineColour, defaults.connectionLineColour]) {
    if (value !== null && !/^#[0-9a-f]{6}$/i.test(value)) {
      return `${value} is not a colour (#rrggbb)`;
    }
  }
  for (const [className, value] of Object.entries(defaults.figures)) {
    if (!FIGURE_CLASSES.includes(className)) {
      return `${className} has no choice of figure`;
    }
    if (value !== 0 && value !== 1) {
      return `${String(value)} is not a figure (0 or 1)`;
    }
  }
  return undefined;
}

/**
 * The features of a model with its appearance defaults: those at Archi's defaults leave the model,
 * the others replace their feature, once each; the model's other features stay as they are. One that
 * has none yet comes among the others in a fixed order, or at the end without another. So the same
 * defaults again change nothing, and the Undo of one that left puts it among the others again, which
 * need not be the place that it had (#570). That the model has its earlier version then does not
 * depend on the place (#645). Colours are written in lower case.
 */
export function withAppearanceDefaults<
  Feature extends { readonly name: string; readonly value: string },
>(
  features: readonly Feature[],
  defaults: AppearanceDefaults,
  create: (name: string, value: string) => Feature,
): Feature[] {
  const values: [string, string][] = [];
  for (const className of FILL_COLOUR_CLASSES) {
    const value = defaults.fillColours[className];
    if (value !== undefined) {
      values.push([APPEARANCE_FEATURES.fillColour(className), value.toLowerCase()]);
    }
  }
  if (defaults.elementLineColour !== null) {
    values.push([APPEARANCE_FEATURES.elementLineColour, defaults.elementLineColour.toLowerCase()]);
  }
  if (defaults.connectionLineColour !== null) {
    values.push([
      APPEARANCE_FEATURES.connectionLineColour,
      defaults.connectionLineColour.toLowerCase(),
    ]);
  }
  if (!defaults.deriveElementLineColours) {
    values.push([APPEARANCE_FEATURES.deriveElementLineColours, 'false']);
  }
  for (const className of FIGURE_CLASSES) {
    if (defaults.figures[className] === 1) {
      values.push([APPEARANCE_FEATURES.figure(className), '1']);
    }
  }
  const left = new Map(values);
  const result = features.flatMap((feature) => {
    if (!feature.name.startsWith(PREFIX)) {
      return [feature];
    }
    const value = left.get(feature.name);
    left.delete(feature.name);
    return value === undefined ? [] : [create(feature.name, value)];
  });
  const order = new Map(values.map(([name], index) => [name, index]));
  for (const [name, value] of left) {
    const own = order.get(name) ?? 0;
    const next = result.findIndex((feature) => (order.get(feature.name) ?? -1) > own);
    const last = result.findLastIndex((feature) => order.has(feature.name));
    const place = next >= 0 ? next : last >= 0 ? last + 1 : result.length;
    result.splice(place, 0, create(name, value));
  }
  return result;
}

/**
 * The class whose default colour a component takes (`ColorFactory.getFillColorPreferenceKey`):
 * `DiagramModelLegend` for a legend, the concept's class for an element's object, else its own.
 */
export function colourClassOf(kind: ComponentKind): string {
  if (kind.eClass === 'DiagramModelNote' && kind.legend === true) {
    return LEGEND_MODEL_NAME;
  }
  return kind.conceptType ?? kind.eClass;
}

/**
 * The formats that a new component gets from the model's appearance defaults
 * (`ArchimateDiagramModelFactory`, `ColorFactory.setDefaultColors`): an element's object its
 * figure; an object the derived line colour when the model turns it off, and the fill and line
 * colours that the model sets; a connection the connection line colour. An image object gets
 * none, as Archi's factory gives it none.
 */
export function newComponentFormats(kind: ComponentKind, defaults: AppearanceDefaults): Formats {
  const formats: Record<string, unknown> = {};
  if (kind.eClass === 'DiagramModelImage') {
    return formats;
  }
  if (isFormattedObject(kind)) {
    if (
      kind.eClass === 'DiagramModelArchimateObject' &&
      kind.conceptType !== undefined &&
      defaults.figures[kind.conceptType] === 1
    ) {
      formats.figure = 1;
    }
    if (!defaults.deriveElementLineColours) {
      formats.deriveElementLineColor = false;
    }
    const fill = defaults.fillColours[colourClassOf(kind)];
    if (fill !== undefined) {
      formats.fillColor = fill.toLowerCase();
    }
    if (defaults.elementLineColour !== null) {
      formats.lineColor = defaults.elementLineColour.toLowerCase();
    }
  } else if (isFormattedConnection(kind) && defaults.connectionLineColour !== null) {
    formats.lineColor = defaults.connectionLineColour.toLowerCase();
  }
  return formats;
}

/**
 * The formats that Archi's factory gives a new component from its UI provider, whatever the
 * model's defaults (`ArchimateDiagramModelFactory` with `getDefaultTextAlignment` and
 * `getDefaultTextPosition` of `NoteUIProvider`, `GroupUIProvider`, and `GroupingUIProvider`): a
 * note, a legend, a group, and a grouping are aligned to the left. The providers of elements and
 * connections give the stored defaults (centre, top), which are stored as nothing.
 */
export function providerFormats(kind: ComponentKind): Formats {
  const left =
    kind.eClass === 'DiagramModelNote' ||
    kind.eClass === 'DiagramModelGroup' ||
    (kind.eClass === 'DiagramModelArchimateObject' && kind.conceptType === 'Grouping');
  return left ? { textAlignment: 1 } : {};
}

/**
 * A new component with the formats that Archi's factory gives it: its provider's
 * (`providerFormats`), then the model's appearance defaults (`newComponentFormats`).
 */
export function newComponent<Component extends Readonly<Record<string, unknown>>>(
  component: Component,
  kind: ComponentKind,
  defaults: AppearanceDefaults,
): Component {
  return writeFormats(component, kind, {
    ...providerFormats(kind),
    ...newComponentFormats(kind, defaults),
  });
}
