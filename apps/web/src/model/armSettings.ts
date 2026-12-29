// The ARM settings of a model as both shells change them (ADR-0020) (Archi: the preference page
// Connections ▸ ARM, ConnectionsARMPreferencePage, "Automatic Relationship Management"), which
// WebArchi keeps per model because they decide the connections that every user's views hide
// (archi-analysis §4.4):
// - whether nested elements stand for their connections, and the three offers of a new
//   relationship, which need it;
// - the relationship types offered from the parent to the child and the other way round, which
//   need an offer;
// - the types that a nesting hides, which need the first setting.
// Each change is one setArmSettings with all of them, made in its turn on the settings as the own edits
// before it left them (#570), so that two quick changes are both kept.

import { inArmOrder, type ArmSettings, type RelationshipType } from '@webarchi/core';
import { useTranslation } from 'react-i18next';

import { useEditingActions } from '../editing/EditingContext.tsx';

/** A setting of ARM that is on or off. */
export type ArmFlag =
  | 'useNestedConnections'
  | 'createRelationWhenAddingNewElement'
  | 'createRelationWhenAddingModelTreeElement'
  | 'createRelationWhenMovingElement';

/** A list of relationship types of ARM. */
export type ArmTypeList = 'newRelationsTypes' | 'newReverseRelationsTypes' | 'hiddenRelationsTypes';

/** The three offers of a new relationship. */
export const ARM_OFFERS: readonly ArmFlag[] = [
  'createRelationWhenAddingNewElement',
  'createRelationWhenAddingModelTreeElement',
  'createRelationWhenMovingElement',
];

/**
 * Whether a setting can be changed (enableNestedConnectionComponents): the offers need the first
 * setting, the offered types an offer as well, and the hidden types the first setting.
 */
export function armEnabled(settings: ArmSettings, setting: ArmFlag | ArmTypeList): boolean {
  const nested = settings.useNestedConnections;
  switch (setting) {
    case 'useNestedConnections':
      return true;
    case 'newRelationsTypes':
    case 'newReverseRelationsTypes':
      return nested && ARM_OFFERS.some((offer) => settings[offer]);
    default:
      return nested;
  }
}

/** The settings with a relationship type added to a list or taken from it, in ARM's order. */
export function withArmType(
  settings: ArmSettings,
  list: ArmTypeList,
  type: RelationshipType,
  chosen: boolean,
): ArmSettings {
  const next = new Set<RelationshipType>(settings[list]);
  if (chosen) {
    next.add(type);
  } else {
    next.delete(type);
  }
  return { ...settings, [list]: inArmOrder(next) };
}

/**
 * Changes the model's ARM settings ("ARM Settings"), of which the controls show `settings`, as read with
 * the model at `version`.
 */
export function useArmSettingsEdit(settings: ArmSettings, version: string) {
  const { t } = useTranslation();
  const { run } = useEditingActions();
  return (change: (settings: ArmSettings) => ArmSettings) => {
    void run(t('editing.labels.setArmSettings'), (left) => {
      const now = left({ kind: 'model' }, version, { arm: settings });
      const next = change(now.value.arm);
      return {
        type: 'setArmSettings',
        settings: {
          ...next,
          newRelationsTypes: [...next.newRelationsTypes],
          newReverseRelationsTypes: [...next.newReverseRelationsTypes],
          hiddenRelationsTypes: [...next.hiddenRelationsTypes],
        },
        expected: now.version,
      };
    });
  };
}
