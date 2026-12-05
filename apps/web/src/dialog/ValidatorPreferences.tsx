// The Validator's preferences, rebuilt after Archi's ValidatorPreferencePage
// (com.archimatetool.hammer/src/com/archimatetool/hammer/preferences/ValidatorPreferencePage.java;
// Archi's own code, MIT): the group "Rules to check" with a checkbox per rule, in Archi's order,
// and Restore Defaults, which turns every rule on. OK keeps them for this browser; they apply to the
// next validation, as Archi's do.

import type { ValidationCheck } from '@webarchi/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ConfirmDialog } from './ConfirmDialog.tsx';
import { RULE_ORDER, enabledRules, setEnabledRules } from '../model/validatorRules.ts';
import styles from './ValidatorPreferences.module.css';

export function ValidatorPreferences({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [on, setOn] = useState<ReadonlySet<ValidationCheck>>(() => new Set(enabledRules()));

  return (
    <ConfirmDialog
      title={t('validator.rules.title')}
      question={t('validator.rules.message')}
      confirmLabel={t('validator.rules.ok')}
      cancelLabel={t('validator.rules.cancel')}
      onConfirm={() => {
        setEnabledRules(on);
        onClose();
      }}
      onCancel={onClose}
    >
      <fieldset className={styles.rules}>
        <legend>{t('validator.rules.group')}</legend>
        {RULE_ORDER.map((rule) => (
          <label key={rule} className={styles.rule}>
            <input
              type="checkbox"
              checked={on.has(rule)}
              onChange={(event) => {
                const next = new Set(on);
                if (event.target.checked) {
                  next.add(rule);
                } else {
                  next.delete(rule);
                }
                setOn(next);
              }}
            />
            {t(`validator.rules.${rule}`)}
          </label>
        ))}
      </fieldset>
      <button
        type="button"
        className={styles.button}
        onClick={() => {
          setOn(new Set(RULE_ORDER));
        }}
      >
        {t('validator.rules.restoreDefaults')}
      </button>
    </ConfirmDialog>
  );
}
