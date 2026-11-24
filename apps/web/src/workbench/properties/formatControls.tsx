// The controls of the formats in the properties panel, rebuilt after Archi's
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/ui/components/ColorChooser,
// FontChooser, and propertysections/OpacityComposite, the combos of GradientComposite,
// LineWidthComposite, LineStyleComposite, and BorderTypeSection, and the toggle buttons of
// TextAlignmentSection):
// - a colour: a swatch that opens the browser's colour picker, the value, and a menu with
//   "Default" and the section's own items, such as "Derive from fill colour" or "None";
// - a whole number within bounds, such as an opacity from 0 to 255 in steps of 5: a spinner;
// - a choice: a list; a few choices side by side: toggle buttons;
// - a font: a button with its name and size that opens the font dialog, and a menu with
//   "Default".
// SWT's colour and font dialogs are platform widgets; the browser's colour picker and the dialog of
// FontDialog.tsx take their place. `FormatControlView` draws a control of the style that both shells
// share (`views/styleControls.ts`) with these.

import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ContextMenu, type MenuAction, type MenuEntry } from '../../menu/ContextMenu.tsx';
import type { StyleControl } from '../../views/styleControls.ts';
import styles from './PropertiesPanel.module.css';
import { Field } from './sections.tsx';

/** A menu that opens below its button, as the drop-down arrow of Archi's choosers. */
export function MenuButton({
  label,
  entries,
  onChoose,
}: {
  label: string;
  entries: readonly MenuEntry[];
  onChoose: (id: string) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<{ x: number; y: number } | undefined>(undefined);
  return (
    <>
      <button
        ref={button}
        type="button"
        className={styles.menuButton}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={at !== undefined}
        onClick={() => {
          const box = button.current?.getBoundingClientRect();
          setAt(box === undefined ? { x: 0, y: 0 } : { x: box.left, y: box.bottom });
        }}
      >
        ▾
      </button>
      {at === undefined ? null : (
        <ContextMenu
          label={label}
          entries={entries}
          at={at}
          onChoose={(id) => {
            setAt(undefined);
            onChoose(id);
          }}
          onClose={() => {
            setAt(undefined);
            button.current?.focus();
          }}
        />
      )}
    </>
  );
}

/**
 * A colour (ColorChooser): the swatch opens the browser's colour picker, whose choice applies when
 * it differs from the colour shown. `value` is the stored colour, `null` for the default, which
 * shows as `shown`; without `shown` the swatch is blank.
 */
export function ColourControl({
  label,
  value,
  shown,
  disabled = false,
  text,
  defaultItem = true,
  extra = [],
  onColour,
  onExtra,
}: {
  label: string;
  value: string | null;
  shown: string | undefined;
  disabled?: boolean;
  /** What the chooser says instead of the colour, such as that it derives from the fill. */
  text?: string;
  /** Whether the menu offers "Default" (not for a border colour). */
  defaultItem?: boolean;
  /** The section's own items of the menu, after "Default". */
  extra?: readonly MenuAction[];
  onColour: (colour: string | null) => void;
  onExtra?: (id: string) => void;
}) {
  const { t } = useTranslation();
  const picker = useRef<HTMLInputElement>(null);
  const colour = value ?? shown;
  // The picker reports a choice when it closes; React's onChange would report every move.
  const current = useRef({ colour, onColour });
  current.current = { colour, onColour };
  useEffect(() => {
    const element = picker.current;
    if (element === null) {
      return;
    }
    const changed = () => {
      const chosen = element.value.toLowerCase();
      if (chosen !== current.current.colour?.toLowerCase()) {
        current.current.onColour(chosen);
      }
    };
    element.addEventListener('change', changed);
    return () => {
      element.removeEventListener('change', changed);
    };
  }, []);
  // The picker is not a controlled input: React would set a controlled value back on every input
  // event while the picker is open, before its change event reports the choice. The colour shown
  // follows the stored one when that changes.
  useEffect(() => {
    if (picker.current !== null) {
      picker.current.value = colour ?? '#000000';
    }
  }, [colour]);
  const entries: MenuEntry[] = [
    ...(defaultItem
      ? [
          {
            kind: 'action' as const,
            id: 'default',
            label: t('properties.component.default'),
            disabled: disabled || value === null,
          },
        ]
      : []),
    ...(defaultItem && extra.length > 0 ? [{ kind: 'separator' as const }] : []),
    ...extra,
  ];
  return (
    <Field label={label}>
      <span className={styles.colour}>
        <input
          ref={picker}
          type="color"
          className={styles.swatchInput}
          data-blank={colour === undefined ? 'true' : undefined}
          aria-label={t('properties.component.chooseColour', { label: label.replace(/:$/, '') })}
          disabled={disabled}
          defaultValue={colour ?? '#000000'}
        />
        <span className={styles.colourText}>
          {text ?? value ?? t('properties.component.default')}
        </span>
        {entries.length === 0 ? null : (
          <MenuButton
            label={t('properties.component.colourMenu', { label: label.replace(/:$/, '') })}
            entries={entries}
            onChoose={(id) => {
              if (id === 'default') {
                onColour(null);
              } else {
                onExtra?.(id);
              }
            }}
          />
        )}
      </span>
    </Field>
  );
}

/** An opacity from 0 to 255 in steps of 5 (OpacityComposite's spinner). */
export function OpacityControl(props: {
  label: string;
  value: number;
  onDraft?: () => void;
  onValue: (value: number) => void;
}) {
  return <SpinnerControl {...props} min={0} max={255} step={5} />;
}

/**
 * A whole number within bounds (an SWT spinner). A value applies when the field loses the focus,
 * on Enter, or from the arrows; one out of range takes the nearest bound. `onDraft` tells when a
 * new value begins, at the first key or arrow, so that the edit can take the versions shown then.
 */
export function SpinnerControl({
  label,
  value,
  min,
  max,
  step = 1,
  onDraft,
  onValue,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onDraft?: () => void;
  onValue: (value: number) => void;
}) {
  const [text, setText] = useState(String(value));
  const drafting = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  // The value applied last, so that Enter and the change event that may follow apply it once.
  const sent = useRef(value);
  useEffect(() => {
    setText(String(value));
    sent.current = value;
  }, [value]);
  const commit = useRef<(entered: string) => void>(() => undefined);
  commit.current = (entered: string) => {
    drafting.current = false;
    const number = Math.round(Number(entered));
    if (entered.trim() === '' || !Number.isFinite(number)) {
      setText(String(value));
      return;
    }
    const bounded = Math.min(max, Math.max(min, number));
    setText(String(bounded));
    if (bounded !== sent.current) {
      sent.current = bounded;
      onValue(bounded);
    }
  };
  // A value applies on the field's change event: from the arrows, on Enter, and when it loses the
  // focus after typing; React's onChange reports every key.
  useEffect(() => {
    const element = field.current;
    if (element === null) {
      return;
    }
    const changed = () => {
      commit.current(element.value);
    };
    element.addEventListener('change', changed);
    return () => {
      element.removeEventListener('change', changed);
    };
  }, []);
  return (
    <Field label={label}>
      <input
        ref={field}
        type="number"
        className={styles.input}
        aria-label={label.replace(/:$/, '')}
        min={min}
        max={max}
        step={step}
        value={text}
        onChange={(event) => {
          if (!drafting.current) {
            drafting.current = true;
            onDraft?.();
          }
          setText(event.currentTarget.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            commit.current(event.currentTarget.value);
          }
        }}
      />
    </Field>
  );
}

/** One choice of several, in a list (the combos of Archi's sections). */
export function ChoiceControl({
  label,
  value,
  options,
  disabled = false,
  onValue,
}: {
  label: string;
  value: number;
  options: readonly { readonly value: number; readonly label: string }[];
  disabled?: boolean;
  onValue: (value: number) => void;
}) {
  return (
    <Field label={label}>
      <select
        className={styles.input}
        aria-label={label.replace(/:$/, '')}
        disabled={disabled}
        value={String(value)}
        onChange={(event) => {
          const chosen = Number(event.currentTarget.value);
          if (chosen !== value) {
            onValue(chosen);
          }
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={String(option.value)}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** A few choices as toggle buttons, as TextAlignmentSection shows the alignment and position. */
export function ToggleControl({
  label,
  value,
  options,
  onValue,
}: {
  label: string;
  value: number;
  options: readonly { readonly value: number; readonly label: string }[];
  onValue: (value: number) => void;
}) {
  return (
    <Field label={label}>
      <span className={styles.toggles} role="group" aria-label={label.replace(/:$/, '')}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={styles.toggle}
            aria-pressed={option.value === value}
            onClick={() => {
              if (option.value !== value) {
                onValue(option.value);
              }
            }}
          >
            {option.label}
          </button>
        ))}
      </span>
    </Field>
  );
}

/** A check box that applies at once (JunctionConnectionArrowsSection, DiagramConnectionLabelSection). */
export function CheckControl({
  label,
  checked,
  onChecked,
}: {
  label: string;
  checked: boolean;
  onChecked: (checked: boolean) => void;
}) {
  return (
    <Field label={label}>
      <input
        type="checkbox"
        aria-label={label.replace(/:$/, '')}
        checked={checked}
        onChange={(event) => {
          onChecked(event.currentTarget.checked);
        }}
      />
    </Field>
  );
}

/**
 * A font (FontChooser): a button with the font's name and size that opens the font dialog, and a
 * menu with "Default", which resets the font and keeps its colour.
 */
export function FontControl({
  label,
  text,
  isDefault,
  onOpen,
  onDefault,
}: {
  label: string;
  /** The font as the button shows it, such as "Arial 11 Bold". */
  text: string;
  isDefault: boolean;
  onOpen: () => void;
  onDefault: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Field label={label}>
      <span className={styles.colour}>
        <button
          type="button"
          className={styles.fontButton}
          aria-label={t('properties.component.chooseFont')}
          onClick={onOpen}
        >
          {text}
        </button>
        <MenuButton
          label={t('properties.component.fontMenu')}
          entries={[
            {
              kind: 'action',
              id: 'default',
              label: t('properties.component.default'),
              disabled: isDefault,
            },
          ]}
          onChoose={() => {
            onDefault();
          }}
        />
      </span>
    </Field>
  );
}

/**
 * A control of the selection's style (`views/styleControls.ts`) as the properties panel draws it;
 * the Figure and Image tabs draw a figure and an image themselves (`figureImageSections.tsx`).
 */
export function FormatControlView({ control }: { control: StyleControl }) {
  switch (control.kind) {
    case 'colour':
      return (
        <ColourControl
          label={control.label}
          value={control.value}
          shown={control.shown}
          disabled={control.disabled}
          {...(control.text === undefined ? {} : { text: control.text })}
          defaultItem={control.defaultItem}
          extra={control.extra.map((item) => ({ kind: 'action', ...item }))}
          onColour={control.onColour}
          onExtra={control.onExtra}
        />
      );
    case 'choice':
      return control.few ? (
        <ToggleControl
          label={control.label}
          value={control.value}
          options={control.options}
          onValue={control.onValue}
        />
      ) : (
        <ChoiceControl
          label={control.label}
          value={control.value}
          options={control.options}
          disabled={control.disabled}
          onValue={control.onValue}
        />
      );
    case 'number':
      return (
        <SpinnerControl
          label={control.label}
          value={control.value}
          min={control.min}
          max={control.max}
          step={control.step}
          onDraft={control.onDraft}
          onValue={control.onValue}
        />
      );
    case 'check':
      return (
        <CheckControl
          label={control.label}
          checked={control.checked}
          onChecked={control.onChecked}
        />
      );
    case 'checks':
      return (
        <Field label={control.label}>
          <span className={styles.checks} role="group" aria-label={control.label.replace(/:$/, '')}>
            {control.items.map((item) => (
              <label key={item.id} className={styles.check}>
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={(event) => {
                    item.onChecked(event.currentTarget.checked);
                  }}
                />
                {item.label}
              </label>
            ))}
          </span>
        </Field>
      );
    case 'font':
      return (
        <FontControl
          label={control.label}
          text={control.text}
          isDefault={control.isDefault}
          onOpen={control.onOpen}
          onDefault={control.onDefault}
        />
      );
    case 'figure':
    case 'image':
      return null;
  }
}
