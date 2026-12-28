// The ARM settings of a model in its properties (Archi: the preference page Connections ▸ ARM,
// ConnectionsARMPreferencePage, "Automatic Relationship Management"), which WebArchi keeps per model
// because they decide the connections that every user's views hide (archi-analysis §4.4):
// - whether nested elements stand for their connections, and the three offers of a new
//   relationship, which need it;
// - the relationship types offered from the parent to the child and the other way round, which
//   need an offer;
// - the types that a nesting hides, which need the first setting.
// Each change is one setArmSettings with the model's version as read. The settings, their edit,
// and the rule of which can be changed are shared with the touch shell (armSettings.ts).

import {
  ARM_RELATIONSHIP_ORDER,
  DEFAULT_NAMES,
  type ArmSettings,
  type RelationshipType,
} from '@webarchi/core';
import { useTranslation } from 'react-i18next';

import { ClassIcon } from '../../icons.tsx';
import { useKept } from '../../KeptContent.tsx';
import {
  ARM_OFFERS,
  armEnabled,
  armSettingsEdit,
  withArmType,
  type ArmFlag,
  type ArmTypeList,
} from '../../model/armSettings.ts';
import { useEditSelection } from '../../model/propertyEdits.ts';
import { useWorkbench } from '../WorkbenchContext.tsx';
import styles from './PropertiesPanel.module.css';

export function ArmSettingsTab({ settings, version }: { settings: ArmSettings; version: string }) {
  const { t } = useTranslation();
  const edit = useEditSelection(useWorkbench());
  const kept = useKept();
  const change = (next: ArmSettings) => {
    edit(t('editing.labels.setArmSettings'), version, armSettingsEdit(next));
  };

  const flag = (name: ArmFlag) => (
    <label className={styles.armFlag}>
      <input
        type="checkbox"
        checked={settings[name]}
        disabled={kept || !armEnabled(settings, name)}
        onChange={(event) => {
          change({ ...settings, [name]: event.currentTarget.checked });
        }}
      />
      {t(`properties.arm.${name}`)}
    </label>
  );
  const types = (name: ArmTypeList) => {
    const chosen = new Set<RelationshipType>(settings[name]);
    return (
      <fieldset className={styles.armTypes} disabled={kept || !armEnabled(settings, name)}>
        <legend>{t(`properties.arm.${name}`)}</legend>
        {ARM_RELATIONSHIP_ORDER.map((type) => (
          <label key={type} className={styles.armType}>
            <input
              type="checkbox"
              checked={chosen.has(type)}
              onChange={(event) => {
                change(withArmType(settings, name, type, event.currentTarget.checked));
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
      <div>{flag('useNestedConnections')}</div>
      {ARM_OFFERS.map((offer) => (
        <div key={offer}>{flag(offer)}</div>
      ))}
      {types('newRelationsTypes')}
      {types('newReverseRelationsTypes')}
      {types('hiddenRelationsTypes')}
    </div>
  );
}
