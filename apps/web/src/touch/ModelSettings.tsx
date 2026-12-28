// The model's own settings in the touch shell's sheet of the model (touch-shell-plan §2.7, #176), as
// the classic shell's properties of the model hold them:
// - its ARM settings (Archi's preference page Connections ▸ ARM, which WebArchi keeps per model):
//   whether nested elements stand for their connections, the three offers of a new relationship,
//   and the relationship types offered both ways and hidden (`model/armSettings.ts`);
// - its appearance defaults (Archi's ColoursPreferencePage and DiagramFiguresPreferencePage): the
//   default colour of each item in Archi's groups, chosen with the device's colour picker and set
//   back to Archi's by `Default`, "Derive element line colours from fill colours", and the default
//   figure of every element class that has two (`model/appearanceDefaults.ts`).
// Each change is one edit of the model, as both shells make it; a reader reads them.

import {
  ARM_RELATIONSHIP_ORDER,
  DEFAULT_NAMES,
  FIGURE_CLASSES,
  type ArmSettings,
  type RelationshipType,
} from '@webarchi/core';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  COLOUR_GROUPS,
  CONNECTION_LINE,
  defaultColourLabel,
  defaultColourOf,
  ELEMENT_LINE,
  useAppearanceDefaultsEdit,
  withDefaultColour,
  withDefaultFigure,
  type ShownDefaults,
} from '../model/appearanceDefaults.ts';
import {
  ARM_OFFERS,
  armEnabled,
  useArmSettingsEdit,
  withArmType,
  type ArmFlag,
  type ArmTypeList,
} from '../model/armSettings.ts';
import { useColourPicker } from '../model/colourPicker.ts';
import { Place } from '../model/leaving.ts';
import { figurePreview } from '../views/figurePreview.ts';
import { cls } from './classes.ts';
import { Check, Field, Section } from './ObjectFields.tsx';

const TYPE_NAMES: Readonly<Record<string, string | undefined>> = DEFAULT_NAMES;

/** A label of the classic panel without its colon. */
const plain = (text: string) => text.replace(/:$/, '');

/** The model's ARM settings: the flags, each when it applies, and the lists of types. */
export function ArmSettingsSection({
  settings,
  version,
  canEdit,
}: {
  settings: ArmSettings;
  version: string;
  canEdit: boolean;
}) {
  const { t } = useTranslation();
  const change = useArmSettingsEdit(settings, version);
  const flag = (name: ArmFlag) => (
    <Check
      key={name}
      label={t(`properties.arm.${name}`)}
      checked={settings[name]}
      disabled={!canEdit || !armEnabled(settings, name)}
      onChange={(checked) => {
        change((now) => ({ ...now, [name]: checked }));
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
              change((now) => withArmType(now, name, type, checked));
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
  shown,
  item,
  canEdit,
}: {
  shown: ShownDefaults;
  item: string;
  canEdit: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  const set = useAppearanceDefaultsEdit(shown);
  const { colour, own } = defaultColourOf(shown.defaults, item);
  const label = defaultColourLabel(item, t);
  const picker = useColourPicker(
    label,
    colour,
    (chosen, begunOn) => {
      set((now) => withDefaultColour(now, item, chosen), begunOn);
    },
    { version: shown },
  );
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
          set((now) => withDefaultColour(now, item, null));
        }}
      >
        {t('touch.style.default')}
      </button>
    </div>
  );
}

/** The model's appearance defaults: the colours in Archi's groups, and the figures. */
export function AppearanceDefaultsSection({
  shown,
  canEdit,
}: {
  shown: ShownDefaults;
  canEdit: boolean;
}) {
  const { defaults } = shown;
  const { t } = useTranslation();
  const translate = t as unknown as (key: string) => string;
  const set = useAppearanceDefaultsEdit(shown);
  /** The group of the colours that is open, one at a time, as the list is long. */
  const [group, setGroup] = useState<string | undefined>(undefined);
  const colour = (item: string) => (
    <DefaultColour key={item} shown={shown} item={item} canEdit={canEdit} />
  );
  return (
    <>
      <Section heading={plain(t('properties.colours.title'))}>
        <Place at={group ?? ''}>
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
        </Place>
        {colour(ELEMENT_LINE)}
        {colour(CONNECTION_LINE)}
        <Check
          label={t('properties.colours.derive')}
          checked={defaults.deriveElementLineColours}
          disabled={!canEdit}
          onChange={(checked) => {
            set((now) => ({ ...now, deriveElementLineColours: checked }));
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
                        set((now) => withDefaultFigure(now, elementClass, figure));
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
