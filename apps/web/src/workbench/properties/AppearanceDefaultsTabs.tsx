// The model's appearance defaults (iteration 13), in two tabs of the model's properties, rebuilt
// after Archi's preference pages (archi-master/com.archimatetool.editor/src/com/archimatetool/
// editor/preferences/ColoursPreferencePage.java and DiagramFiguresPreferencePage.java):
// - Colours: the default fill colours of the element classes in Archi's groups, of notes, groups,
//   and legends, and the element and connection line colours, each marked * when it is not Archi's
//   own; Edit... (or a double click) chooses a colour, Reset gives back Archi's; and "Derive element
//   line colours from fill colours";
// - Figures: the two figures of every element class that has two, the default one outlined; a
//   click chooses the other.
// Each change is one `setAppearanceDefaults` of the model, "Appearance Defaults", where Archi's
// preferences apply on OK. WebArchi keeps the defaults in the model (refinement of iteration 13);
// the folder and theme colours, the colour schemes to import and export, and "Save the default
// colours for elements in the model file" (always on here) are Archi's preferences of its
// application, not of a model.

import {
  DEFAULT_NAMES,
  defaultName,
  ELEMENT_CATEGORIES,
  FIGURE_CLASSES,
  LEGEND_MODEL_NAME,
  type AppearanceDefaults,
} from '@webarchi/core';
import { defaultFillColour, defaultLineColour } from '@webarchi/notation';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useEditSelection } from '../../model/propertyEdits.ts';
import { useWorkbench } from '../WorkbenchContext.tsx';
import { figurePreview } from '../../views/figurePreview.ts';
import styles from './PropertiesPanel.module.css';

const TYPE_NAMES: Readonly<Record<string, string | undefined>> = DEFAULT_NAMES;

/** Sets the model's appearance defaults as one edit. */
function useSetDefaults(version: string) {
  const { t } = useTranslation();
  const edit = useEditSelection(useWorkbench());
  return (next: AppearanceDefaults) => {
    edit(t('editing.labels.setAppearanceDefaults'), version, ({ target, expected }) =>
      target.kind === 'model'
        ? { type: 'setAppearanceDefaults', defaults: next, expected }
        : undefined,
    );
  };
}

/** A record without one of its keys. */
const without = <Value,>(record: Readonly<Record<string, Value>>, key: string) =>
  Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));

const ELEMENT_LINE = 'elementLineColour';
const CONNECTION_LINE = 'connectionLineColour';

/** The groups of the colours tree (ColoursPreferencePage's content provider). */
const GROUPS: readonly { readonly title: string; readonly classes: readonly string[] }[] = [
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

/** The Colours tab: the default colours of new objects and connections. */
export function ColoursTab({
  defaults,
  version,
}: {
  defaults: AppearanceDefaults;
  version: string;
}) {
  const { t } = useTranslation();
  const translate = t as unknown as (key: string) => string;
  const set = useSetDefaults(version);
  const [chosen, setChosen] = useState<string | undefined>(undefined);
  const picker = useRef<HTMLInputElement>(null);

  /** The colour of an item as it is, as Archi would give it, and whether the model sets it. */
  const colourOf = (item: string): { colour: string; own: boolean } => {
    if (item === ELEMENT_LINE || item === CONNECTION_LINE) {
      const own =
        item === ELEMENT_LINE ? defaults.elementLineColour : defaults.connectionLineColour;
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
  };
  /**
   * The defaults with an item's colour, or Archi's for `null`. Archi's own colour is stored as
   * nothing, as Archi removes a preference at its default.
   */
  const withColour = (item: string, colour: string | null): AppearanceDefaults => {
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
  };
  const labelOf = (item: string) =>
    item === ELEMENT_LINE
      ? t('properties.colours.elementLine')
      : item === CONNECTION_LINE
        ? t('properties.colours.connectionLine')
        : item === LEGEND_MODEL_NAME
          ? t('views.palette.legend')
          : defaultName(item);

  // The picker reports a choice when it closes, for the chosen item.
  const latest = useRef({ chosen, colourOf, withColour, set });
  latest.current = { chosen, colourOf, withColour, set };
  useEffect(() => {
    const element = picker.current;
    if (element === null) {
      return;
    }
    const changed = () => {
      const { chosen: item, colourOf: current, withColour: next, set: apply } = latest.current;
      if (item === undefined) {
        return;
      }
      const colour = element.value.toLowerCase();
      if (colour !== current(item).colour.toLowerCase()) {
        apply(next(item, colour));
      }
    };
    element.addEventListener('change', changed);
    return () => {
      element.removeEventListener('change', changed);
    };
  }, []);
  const editChosen = (item: string) => {
    const element = picker.current;
    if (element === null) {
      return;
    }
    element.value = colourOf(item).colour;
    if (typeof element.showPicker === 'function') {
      try {
        element.showPicker();
        return;
      } catch {
        // A browser that refuses the picker here opens it on a click.
      }
    }
    element.click();
  };

  const row = (item: string) => {
    const { colour, own } = colourOf(item);
    const label = labelOf(item);
    return (
      <li key={item} role="none">
        <button
          type="button"
          role="option"
          aria-selected={chosen === item}
          className={styles.colourItem}
          onClick={() => {
            setChosen(item);
          }}
          onDoubleClick={() => {
            setChosen(item);
            editChosen(item);
          }}
        >
          <span className={styles.colourSwatch} style={{ background: colour }} aria-hidden="true" />
          {own ? `${label} *` : label}
        </button>
      </li>
    );
  };

  return (
    <div className={styles.defaults}>
      <p className={styles.armTitle}>{t('properties.colours.title')}</p>
      <div className={styles.defaultsBody}>
        <ul
          className={styles.colourTree}
          role="listbox"
          aria-label={t('properties.colours.title').replace(/:$/, '')}
        >
          {GROUPS.map((group) => (
            <li key={group.title} role="none">
              <details>
                <summary>{translate(`properties.colours.groups.${group.title}`)}</summary>
                <ul role="group">{group.classes.map(row)}</ul>
              </details>
            </li>
          ))}
          {row(ELEMENT_LINE)}
          {row(CONNECTION_LINE)}
        </ul>
        <div className={styles.defaultsButtons}>
          <button
            type="button"
            disabled={chosen === undefined}
            onClick={() => {
              if (chosen !== undefined) {
                editChosen(chosen);
              }
            }}
          >
            {t('properties.colours.edit')}
          </button>
          <button
            type="button"
            disabled={chosen === undefined || !colourOf(chosen).own}
            onClick={() => {
              if (chosen !== undefined) {
                set(withColour(chosen, null));
              }
            }}
          >
            {t('properties.colours.reset')}
          </button>
        </div>
      </div>
      <input
        ref={picker}
        type="color"
        className={styles.hiddenPicker}
        tabIndex={-1}
        aria-label={t('properties.colours.choose', {
          label: chosen === undefined ? '' : labelOf(chosen),
        })}
        defaultValue="#000000"
      />
      <label className={styles.armFlag}>
        <input
          type="checkbox"
          checked={defaults.deriveElementLineColours}
          onChange={(event) => {
            set({ ...defaults, deriveElementLineColours: event.currentTarget.checked });
          }}
        />
        {t('properties.colours.derive')}
      </label>
    </div>
  );
}

/** The Figures tab: the default figure of every element class that has two. */
export function FiguresTab({
  defaults,
  version,
}: {
  defaults: AppearanceDefaults;
  version: string;
}) {
  const { t } = useTranslation();
  const set = useSetDefaults(version);
  const choose = (elementClass: string, figure: number) => {
    const rest = without(defaults.figures, elementClass);
    // Figure 0 is the default, stored as nothing.
    set({ ...defaults, figures: figure === 0 ? rest : { ...rest, [elementClass]: figure } });
  };
  return (
    <div className={styles.defaults}>
      <p className={styles.armTitle}>{t('properties.figures.title')}</p>
      <ul className={styles.figureChoices}>
        {FIGURE_CLASSES.map((elementClass) => {
          const chosen = defaults.figures[elementClass] === 1 ? 1 : 0;
          const name = TYPE_NAMES[elementClass] ?? elementClass;
          return (
            <li key={elementClass}>
              <span className={styles.figures} role="radiogroup" aria-label={name}>
                {[0, 1].map((figure) => (
                  <button
                    key={figure}
                    type="button"
                    role="radio"
                    aria-checked={figure === chosen}
                    aria-label={`${name}: ${t(`properties.component.figureTypes.${String(figure) as '0' | '1'}`)}`}
                    className={styles.figure}
                    onClick={() => {
                      if (figure !== chosen) {
                        choose(elementClass, figure);
                      }
                    }}
                  >
                    <img src={figurePreview(elementClass, figure)} alt="" />
                  </button>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
