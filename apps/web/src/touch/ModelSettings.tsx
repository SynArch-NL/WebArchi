// The model's own settings in the touch shell's sheet of the model (touch-shell-plan §2.7, #176), as
// the classic shell's properties of the model hold them:
// - its ARM settings (Archi's preference page Connections ▸ ARM, which WebArchi keeps per model):
//   whether nested elements stand for their connections, the three offers of a new relationship,
//   and the relationship types offered both ways and hidden (`model/armSettings.ts`);
// - its appearance defaults (Archi's ColoursPreferencePage and DiagramFiguresPreferencePage): the
//   default colour of each item in Archi's groups, chosen with the device's colour picker and set
//   back to Archi's by `Default`, "Derive element line colours from fill colours", and the default
//   figure of every element class that has two (`model/appearanceDefaults.ts`).
// Each change is one edit of the model, with the model's version as read; a reader reads them.

import {
  ARM_RELATIONSHIP_ORDER,
  DEFAULT_NAMES,
  FIGURE_CLASSES,
  type AppearanceDefaults,
  type ArmSettings,
  type RelationshipType,
} from '@webarchi/core';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  appearanceDefaultsEdit,
  COLOUR_GROUPS,
  CONNECTION_LINE,
  defaultColourLabel,
  defaultColourOf,
  ELEMENT_LINE,
  withDefaultColour,
  withDefaultFigure,
} from '../model/appearanceDefaults.ts';
import {
  ARM_OFFERS,
  armEnabled,
  armSettingsEdit,
  withArmType,
  type ArmFlag,
  type ArmTypeList,
} from '../model/armSettings.ts';
import type { BuildEdit } from '../model/propertyEdits.ts';
import { figurePreview } from '../views/figurePreview.ts';
import { cls } from './classes.ts';
import { Check, Field, Section } from './ObjectFields.tsx';

/** An edit of the model under a label, at the version that it was read with. */
type ModelEdit = (label: string, version: string, build: BuildEdit) => void;

const TYPE_NAMES: Readonly<Record<string, string | undefined>> = DEFAULT_NAMES;

/** A label of the classic panel without its colon. */
const plain = (text: string) => text.replace(/:$/, '');

/** The model's ARM settings: the flags, each when it applies, and the lists of types. */
export function ArmSettingsSection({
  settings,
  version,
  canEdit,
  edit,
}: {
  settings: ArmSettings;
  version: string;
  canEdit: boolean;
  edit: ModelEdit;
}) {
  const { t } = useTranslation();
  const change = (next: ArmSettings) => {
    edit(t('editing.labels.setArmSettings'), version, armSettingsEdit(next));
  };
  const flag = (name: ArmFlag) => (
    <Check
      key={name}
      label={t(`properties.arm.${name}`)}
      checked={settings[name]}
      disabled={!canEdit || !armEnabled(settings, name)}
      onChange={(checked) => {
        change({ ...settings, [name]: checked });
      }}
    />
  );
  const types = (name: ArmTypeList) => {
    const chosen = new Set<RelationshipType>(settings[name]);
    return (
      <Section key={name} heading={t(`properties.arm.${name}`)}>
        {ARM_RELATIONSHIP_ORDER.map((type) => (
          <Check
            key={type}
            label={DEFAULT_NAMES[type]}
            icon={type}
            checked={chosen.has(type)}
            disabled={!canEdit || !armEnabled(settings, name)}
            onChange={(checked) => {
              change(withArmType(settings, name, type, checked));
            }}
          />
        ))}
      </Section>
    );
  };
  return (
    <Section heading={t('properties.arm.title')}>
      {flag('useNestedConnections')}
      {ARM_OFFERS.map(flag)}
      {types('newRelationsTypes')}
      {types('newReverseRelationsTypes')}
      {types('hiddenRelationsTypes')}
    </Section>
  );
}

/** The default colour of one item: its swatch, which the device's picker changes, and `Default`. */
function DefaultColour({
  defaults,
  item,
  canEdit,
  onDefaults,
}: {
  defaults: AppearanceDefaults;
  item: string;
  canEdit: boolean;
  onDefaults: (next: AppearanceDefaults) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const { colour, own } = defaultColourOf(defaults, item);
  const label = defaultColourLabel(item, t);
  // The picker reports a choice when it closes; React's onChange would report every move.
  const latest = useRef({ colour, defaults, onDefaults });
  latest.current = { colour, defaults, onDefaults };
  useEffect(() => {
    const element = picker.current;
    if (element === null) {
      return;
    }
    const changed = () => {
      const chosen = element.value.toLowerCase();
      const now = latest.current;
      if (chosen !== now.colour.toLowerCase()) {
        now.onDefaults(withDefaultColour(now.defaults, item, chosen));
      }
    };
    element.addEventListener('change', changed);
    return () => {
      element.removeEventListener('change', changed);
    };
  }, [item]);
  // Not a controlled input, as React would set its value back while the picker is open.
  useEffect(() => {
    if (picker.current !== null) {
      picker.current.value = colour;
    }
  }, [colour]);
  return (
    <div className={cls('colourRow', 'defaultColour')}>
      <input
        ref={picker}
        id={id}
        type="color"
        className={cls('swatch')}
        disabled={!canEdit}
        defaultValue={colour}
      />
      <label className={cls('rowText')} htmlFor={id}>
        {own ? `${label} *` : label}
      </label>
      <button
        type="button"
        className={cls('fieldSwitch')}
        aria-label={t('touch.style.defaultOf', { label })}
        disabled={!canEdit || !own}
        onClick={() => {
          onDefaults(withDefaultColour(defaults, item, null));
        }}
      >
        {t('touch.style.default')}
      </button>
    </div>
  );
}

/** The model's appearance defaults: the colours in Archi's groups, and the figures. */
export function AppearanceDefaultsSection({
  defaults,
  version,
  canEdit,
  edit,
}: {
  defaults: AppearanceDefaults;
  version: string;
  canEdit: boolean;
  edit: ModelEdit;
}) {
  const { t } = useTranslation();
  const translate = t as unknown as (key: string) => string;
  const set = (next: AppearanceDefaults) => {
    edit(t('editing.labels.setAppearanceDefaults'), version, appearanceDefaultsEdit(next));
  };
  /** The group of the colours that is open, one at a time, as the list is long. */
  const [group, setGroup] = useState<string | undefined>(undefined);
  const colour = (item: string) => (
    <DefaultColour key={item} defaults={defaults} item={item} canEdit={canEdit} onDefaults={set} />
  );
  return (
    <>
      <Section heading={plain(t('properties.colours.title'))}>
        {COLOUR_GROUPS.map((each) => (
          <div key={each.title} className={cls('colourGroup')}>
            <button
              type="button"
              className={cls('listButton')}
              aria-expanded={group === each.title}
              onClick={() => {
                setGroup(group === each.title ? undefined : each.title);
              }}
            >
              <span aria-hidden="true">{group === each.title ? '▾' : '▸'}</span>
              {translate(`properties.colours.groups.${each.title}`)}
            </button>
            {group === each.title ? each.classes.map(colour) : null}
          </div>
        ))}
        {colour(ELEMENT_LINE)}
        {colour(CONNECTION_LINE)}
        <Check
          label={t('properties.colours.derive')}
          checked={defaults.deriveElementLineColours}
          disabled={!canEdit}
          onChange={(checked) => {
            set({ ...defaults, deriveElementLineColours: checked });
          }}
        />
      </Section>
      <Section heading={t('touch.settings.figures')}>
        <p className={cls('muted')}>{t('properties.figures.title')}</p>
        {FIGURE_CLASSES.map((elementClass) => {
          const chosen = defaults.figures[elementClass] === 1 ? 1 : 0;
          const name = TYPE_NAMES[elementClass] ?? elementClass;
          return (
            <Field key={elementClass} label={name}>
              <div className={cls('segments')} role="radiogroup" aria-label={name}>
                {[0, 1].map((figure) => (
                  <button
                    key={figure}
                    type="button"
                    role="radio"
                    aria-checked={figure === chosen}
                    aria-label={`${name}: ${t(`properties.component.figureTypes.${String(figure) as '0' | '1'}`)}`}
                    className={cls('segment', 'figureChoice')}
                    disabled={!canEdit}
                    onClick={() => {
                      if (figure !== chosen) {
                        set(withDefaultFigure(defaults, elementClass, figure));
                      }
                    }}
                  >
                    <img src={figurePreview(elementClass, figure)} alt="" draggable={false} />
                  </button>
                ))}
              </div>
            </Field>
          );
        })}
      </Section>
    </>
  );
}
