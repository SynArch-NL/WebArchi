// The ARM settings of a model in its properties (Archi: the preference page Connections ▸ ARM,
// ConnectionsARMPreferencePage, "Automatic Relationship Management"), which WebArchi keeps per model
// because they decide the connections that every user's views hide (archi-analysis §4.4):
// - whether nested elements stand for their connections, and the three offers of a new
//   relationship, which need it;
// - the relationship types offered from the parent to the child and the other way round, which
//   need an offer;
// - the types that a nesting hides, which need the first setting.
// Each change is one setArmSettings with the model's version as read.

import {
  ARM_RELATIONSHIP_ORDER,
  DEFAULT_NAMES,
  inArmOrder,
  type ArmSettings,
  type RelationshipType,
} from '@webarchi/core';
import { useTranslation } from 'react-i18next';

import { ClassIcon } from '../../icons.tsx';
import { useEditSelection } from './edits.ts';
import styles from './PropertiesPanel.module.css';

type Flag =
  | 'useNestedConnections'
  | 'createRelationWhenAddingNewElement'
  | 'createRelationWhenAddingModelTreeElement'
  | 'createRelationWhenMovingElement';

type TypeList = 'newRelationsTypes' | 'newReverseRelationsTypes' | 'hiddenRelationsTypes';

const OFFERS: readonly Flag[] = [
  'createRelationWhenAddingNewElement',
  'createRelationWhenAddingModelTreeElement',
  'createRelationWhenMovingElement',
];

export function ArmSettingsTab({ settings, version }: { settings: ArmSettings; version: string }) {
  const { t } = useTranslation();
  const edit = useEditSelection();
  const change = (next: ArmSettings) => {
    const stored = {
      ...next,
      newRelationsTypes: [...next.newRelationsTypes],
      newReverseRelationsTypes: [...next.newReverseRelationsTypes],
      hiddenRelationsTypes: [...next.hiddenRelationsTypes],
    };
    edit(t('editing.labels.setArmSettings'), version, ({ target, expected }) =>
      target.kind === 'model' ? { type: 'setArmSettings', settings: stored, expected } : undefined,
    );
  };
  // enableNestedConnectionComponents: the offers need the first setting, the offered types an
  // offer as well, and the hidden types the first setting.
  const nested = settings.useNestedConnections;
  const offering = nested && OFFERS.some((offer) => settings[offer]);

  const flag = (name: Flag, disabled: boolean) => (
    <label className={styles.armFlag}>
      <input
        type="checkbox"
        checked={settings[name]}
        disabled={disabled}
        onChange={(event) => {
          change({ ...settings, [name]: event.currentTarget.checked });
        }}
      />
      {t(`properties.arm.${name}`)}
    </label>
  );
  const types = (name: TypeList, disabled: boolean) => {
    const chosen = new Set<RelationshipType>(settings[name]);
    return (
      <fieldset className={styles.armTypes} disabled={disabled}>
        <legend>{t(`properties.arm.${name}`)}</legend>
        {ARM_RELATIONSHIP_ORDER.map((type) => (
          <label key={type} className={styles.armType}>
            <input
              type="checkbox"
              checked={chosen.has(type)}
              onChange={(event) => {
                const next = new Set(chosen);
                if (event.currentTarget.checked) {
                  next.add(type);
                } else {
                  next.delete(type);
                }
                change({ ...settings, [name]: inArmOrder(next) });
              }}
            />
            <ClassIcon type={type} />
            {DEFAULT_NAMES[type]}
          </label>
        ))}
      </fieldset>
    );
  };

  return (
    <div className={styles.arm}>
      <p className={styles.armTitle}>{t('properties.arm.title')}</p>
      <div>{flag('useNestedConnections', false)}</div>
      {OFFERS.map((offer) => (
        <div key={offer}>{flag(offer, !nested)}</div>
      ))}
      {types('newRelationsTypes', !offering)}
      {types('newReverseRelationsTypes', !offering)}
      {types('hiddenRelationsTypes', !nested)}
    </div>
  );
}
