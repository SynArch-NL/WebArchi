// The Legend tab (iteration 13), rebuilt after Archi's LegendSection (archi-master/
// com.archimatetool.editor/src/com/archimatetool/editor/propertysections/LegendSection.java): the
// concepts and specializations that a legend lists, each as elements and relationships, its sort
// method and colour scheme, its rows per column, and its width offset. As Archi's section, an edit
// takes every option from the controls, which show the first legend's, and sets them on every
// selected legend under the command's label ("Legend Elements" to "Legend Offset"): one
// `setFormat` of the format `legend`.

import {
  LEGEND_ROWS_PER_COLUMN_MAX,
  LEGEND_ROWS_PER_COLUMN_MIN,
  LEGEND_WIDTH_OFFSET_MAX,
  LEGEND_WIDTH_OFFSET_MIN,
  readFormat,
  type LegendOptions,
} from '@webarchi/core';
import { useTranslation } from 'react-i18next';

import { useFormatDraft, useFormatEdit, type FormatSelection } from '../../views/componentEdits.ts';
import { ChoiceControl, SpinnerControl } from './formatControls.tsx';
import styles from './PropertiesPanel.module.css';
import { Field } from './sections.tsx';

/** The Legend tab of the selected legends. */
export function LegendTab({ selection }: { selection: FormatSelection }) {
  const { t } = useTranslation();
  // The keys of the choices are built from the values they name.
  const translate = t as unknown as (key: string) => string;
  const c = (key: string) => translate(`properties.component.${key}`);
  const edit = useFormatEdit(selection);
  // A typed number applies at the versions shown when the typing began.
  const draft = useFormatDraft(selection);
  const [first] = selection.components;
  if (first?.kind.legend !== true) {
    return null;
  }
  const options = readFormat(first.component, first.kind, 'legend');
  if (options === null) {
    return null;
  }
  const set = (
    command: string,
    changes: Partial<LegendOptions>,
    versions: FormatSelection['versions'] = selection.versions,
  ) => {
    edit(translate(`editing.labels.${command}`), { legend: { ...options, ...changes } }, versions);
  };
  const checks = (label: string, elements: keyof LegendOptions, relations: keyof LegendOptions) => (
    <Field label={c(label)}>
      <span className={styles.checks} role="group" aria-label={c(label).replace(/:$/, '')}>
        {(
          [
            [elements, 'legendElements', 'legendElements'],
            [relations, 'legendRelations', 'legendRelations'],
          ] as const
        ).map(([name, text, command]) => (
          <label key={name} className={styles.check}>
            <input
              type="checkbox"
              checked={options[name] === true}
              onChange={(event) => {
                set(command, { [name]: event.currentTarget.checked });
              }}
            />
            {c(text)}
          </label>
        ))}
      </span>
    </Field>
  );
  const choices = (key: string, values: readonly number[]) =>
    values.map((value) => ({ value, label: c(`${key}.${String(value)}`) }));
  return (
    <>
      {checks('legendConcepts', 'elements', 'relations')}
      {checks('legendSpecializations', 'specializationElements', 'specializationRelations')}
      <ChoiceControl
        label={c('legendSort')}
        value={options.sortMethod}
        options={choices('legendSorts', [0, 1])}
        onValue={(sortMethod) => {
          set('legendSort', { sortMethod });
        }}
      />
      <ChoiceControl
        label={c('legendColours')}
        value={options.colorScheme}
        options={choices('legendColourSchemes', [0, 1, 2])}
        onValue={(colorScheme) => {
          set('legendColour', { colorScheme });
        }}
      />
      <SpinnerControl
        label={c('legendRows')}
        value={options.rowsPerColumn}
        min={LEGEND_ROWS_PER_COLUMN_MIN}
        max={LEGEND_ROWS_PER_COLUMN_MAX}
        onDraft={draft.start}
        onValue={(rowsPerColumn) => {
          set('legendRows', { rowsPerColumn }, draft.versions());
        }}
      />
      <SpinnerControl
        label={c('legendOffset')}
        value={options.widthOffset}
        min={LEGEND_WIDTH_OFFSET_MIN}
        max={LEGEND_WIDTH_OFFSET_MAX}
        onDraft={draft.start}
        onValue={(widthOffset) => {
          set('legendOffset', { widthOffset }, draft.versions());
        }}
      />
    </>
  );
}
