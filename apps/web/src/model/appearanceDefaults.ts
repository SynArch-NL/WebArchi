// The model's appearance defaults (iteration 13) for both shells, after Archi's preference pages
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/preferences/
// ColoursPreferencePage.java and DiagramFiguresPreferencePage.java), which WebArchi keeps in the
// model: the groups of the colours, each item's colour as it is and whether the model sets it, the
// defaults with an item's colour or figure changed, and the edit of them, one
// `setAppearanceDefaults` of the model with all of them, "Appearance Defaults", made in its turn on the
// defaults as the own edits before it left them (#570), so that two quick changes are both kept. Archi's
// own colour or figure is stored as nothing, as Archi removes a preference at its default. The choice of
// the figure that shows is sent too, as it takes back an edit that is not read yet; the app-api finds
// when nothing changes. Each shell draws the items.

import {
  defaultName,
  ELEMENT_CATEGORIES,
  LEGEND_MODEL_NAME,
  type AppearanceDefaults,
} from '@webarchi/core';
import { defaultFillColour, defaultLineColour } from '@webarchi/notation';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';

import { useEditingActions } from '../editing/EditingContext.tsx';

/** A record without one of its keys. */
const without = <Value>(record: Readonly<Record<string, Value>>, key: string) =>
  Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));

/** The items of the element and the connection line colours. */
export const ELEMENT_LINE = 'elementLineColour';
export const CONNECTION_LINE = 'connectionLineColour';

/** The groups of the colours tree (ColoursPreferencePage's content provider). */
export const COLOUR_GROUPS: readonly {
  readonly title: string;
  readonly classes: readonly string[];
}[] = [
  ...(
    [
      ['strategy', 'strategy'],
      ['business', 'business'],
      ['application', 'application'],
      ['technology', 'technology'],
      ['physical', 'physical'],
      ['motivation', 'motivation'],
      ['implementationMigration', 'implementationMigration'],
    ] as const
  ).map(([title, id]) => ({
    title,
    classes: ELEMENT_CATEGORIES.find((category) => category.id === id)?.elementTypes ?? [],
  })),
  {
    title: 'other',
    classes: ELEMENT_CATEGORIES.filter(
      (category) => category.id === 'other' || category.id === 'connector',
    ).flatMap((category) => category.elementTypes),
  },
  { title: 'diagram', classes: ['DiagramModelNote', 'DiagramModelGroup', LEGEND_MODEL_NAME] },
];

/** Archi's own line colour of the element or the connection line item. */
const inbuiltLine = (item: string) =>
  defaultLineColour(item === ELEMENT_LINE ? 'BusinessActor' : 'DiagramModelConnection');

/** Archi's own fill colour of a class (`getInbuiltDefaultFillColor`): a legend's is a note's. */
const inbuiltFill = (colourClass: string) =>
  defaultFillColour(colourClass === LEGEND_MODEL_NAME ? 'DiagramModelNote' : colourClass);

/** The colour of an item as it is, as Archi would give it, and whether the model sets it. */
export function defaultColourOf(
  defaults: AppearanceDefaults,
  item: string,
): { readonly colour: string; readonly own: boolean } {
  if (item === ELEMENT_LINE || item === CONNECTION_LINE) {
    const own = item === ELEMENT_LINE ? defaults.elementLineColour : defaults.connectionLineColour;
    const inbuilt = inbuiltLine(item);
    return {
      colour: own ?? inbuilt,
      own: own !== null && own.toLowerCase() !== inbuilt,
    };
  }
  const own = defaults.fillColours[item];
  const inbuilt = inbuiltFill(item);
  return {
    colour: own ?? inbuilt,
    own: own !== undefined && own.toLowerCase() !== inbuilt,
  };
}

/**
 * The defaults with an item's colour, or Archi's for `null`. Archi's own colour is stored as
 * nothing, as Archi removes a preference at its default.
 */
export function withDefaultColour(
  defaults: AppearanceDefaults,
  item: string,
  colour: string | null,
): AppearanceDefaults {
  if (item === ELEMENT_LINE || item === CONNECTION_LINE) {
    const stored = colour === null || colour.toLowerCase() === inbuiltLine(item) ? null : colour;
    return item === ELEMENT_LINE
      ? { ...defaults, elementLineColour: stored }
      : { ...defaults, connectionLineColour: stored };
  }
  const rest = without(defaults.fillColours, item);
  return {
    ...defaults,
    fillColours:
      colour === null || colour.toLowerCase() === inbuiltFill(item)
        ? rest
        : { ...rest, [item]: colour },
  };
}

/** The name of a colour item: a class's default name, a legend, or a line. */
export function defaultColourLabel(item: string, t: TFunction): string {
  return item === ELEMENT_LINE
    ? t('properties.colours.elementLine')
    : item === CONNECTION_LINE
      ? t('properties.colours.connectionLine')
      : item === LEGEND_MODEL_NAME
        ? t('views.palette.legend')
        : defaultName(item);
}

/** The defaults with an element class's figure; figure 0, the default, is stored as nothing. */
export function withDefaultFigure(
  defaults: AppearanceDefaults,
  elementClass: string,
  figure: number,
): AppearanceDefaults {
  const rest = without(defaults.figures, elementClass);
  return { ...defaults, figures: figure === 0 ? rest : { ...rest, [elementClass]: figure } };
}

/** The appearance defaults as a control shows them, with the version of the model that was read with them. */
export interface ShownDefaults {
  readonly defaults: AppearanceDefaults;
  readonly version: string;
}

/**
 * Changes the model's appearance defaults, of which the controls show `asShown`; a colour gives those that
 * were shown when its choice began (`colourPicker.ts`), so that a change by someone else since conflicts.
 */
export function useAppearanceDefaultsEdit(asShown: ShownDefaults) {
  const { t } = useTranslation();
  const { run } = useEditingActions();
  return (change: (defaults: AppearanceDefaults) => AppearanceDefaults, shown = asShown) => {
    void run(t('editing.labels.setAppearanceDefaults'), (left) => {
      const now = left({ kind: 'model' }, shown.version, { appearance: shown.defaults });
      return {
        type: 'setAppearanceDefaults',
        defaults: change(now.value.appearance),
        expected: now.version,
      };
    });
  };
}
