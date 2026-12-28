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
// application, not of a model. The items, their colours, and the edits are both shells'
// (`model/appearanceDefaults.ts`).

import { DEFAULT_NAMES, FIGURE_CLASSES, type AppearanceDefaults } from '@webarchi/core';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';

import { useKept } from '../../KeptContent.tsx';
import {
  appearanceDefaultsEdit,
  COLOUR_GROUPS,
  CONNECTION_LINE,
  defaultColourLabel,
  defaultColourOf,
  ELEMENT_LINE,
  withDefaultColour,
  withDefaultFigure,
} from '../../model/appearanceDefaults.ts';
import { NO_COLOUR, useColourPicker } from '../../model/colourPicker.ts';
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
    edit(t('editing.labels.setAppearanceDefaults'), version, appearanceDefaultsEdit(next));
  };
}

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
  const kept = useKept();
  const [chosen, setChosen] = useState<string | undefined>(undefined);

  const colourOf = (item: string) => defaultColourOf(defaults, item);
  const withColour = (item: string, colour: string | null) =>
    withDefaultColour(defaults, item, colour);
  const labelOf = (item: string) => defaultColourLabel(item, t);

  // One picker, hidden, for the chosen item.
  const picker = useColourPicker(
    chosen === undefined ? '' : labelOf(chosen),
    chosen === undefined ? undefined : colourOf(chosen).colour,
    (colour) => {
      if (chosen !== undefined) {
        set(withColour(chosen, colour));
      }
    },
    { of: chosen },
  );
  const editChosen = (item: string) => {
    const element = picker.current;
    if (element === null) {
      return;
    }
    // The picker shows the chosen item; another one is only being chosen.
    if (item !== chosen) {
      element.value = colourOf(item).colour;
    }
    // A click, and not `showPicker`, which does not tell the shared module that the picker opens.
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
            // The picker opens for the item that it shows, so the item is chosen first.
            flushSync(() => {
              setChosen(item);
            });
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
          {COLOUR_GROUPS.map((group) => (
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
            disabled={kept || chosen === undefined}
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
            disabled={kept || chosen === undefined || !colourOf(chosen).own}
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
        disabled={kept}
        tabIndex={-1}
        aria-label={t('properties.colours.choose', {
          label: chosen === undefined ? '' : labelOf(chosen),
        })}
        defaultValue={NO_COLOUR}
      />
      <label className={styles.armFlag}>
        <input
          type="checkbox"
          disabled={kept}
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
  const kept = useKept();
  const choose = (elementClass: string, figure: number) => {
    set(withDefaultFigure(defaults, elementClass, figure));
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
                    disabled={kept}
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
