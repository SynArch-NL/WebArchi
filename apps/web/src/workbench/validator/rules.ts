// The Validator's rules to check (iteration 16), rebuilt after Archi's preference page
// (com.archimatetool.hammer/src/com/archimatetool/hammer/preferences/ValidatorPreferencePage.java,
// PreferenceInitializer.java, and IPreferenceConstants.java; Archi's own code, MIT): eight
// checkboxes, every rule on by default. Kept per browser, as the grid is, until the preferences
// dialog of the backlog; the rules that are off are kept, so a rule that a later version adds is on.

import { VALIDATION_CHECKS, type ValidationCheck } from '@webarchi/core';

const STORAGE_KEY = 'webarchi.validator.rules';

/** The rules in the order of Archi's preference page, with the key of their label. */
export const RULE_ORDER: readonly ValidationCheck[] = [
  'emptyViews',
  'invalidRelations',
  'nesting',
  'unusedElements',
  'unusedRelations',
  'viewpoint',
  'duplicateElements',
  'junctions',
];

const listeners = new Set<() => void>();

function readOff(): ReadonlySet<ValidationCheck> {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored !== null) {
      const values = JSON.parse(stored) as { off?: unknown };
      if (Array.isArray(values.off)) {
        return new Set(
          VALIDATION_CHECKS.filter((check) => (values.off as unknown[]).includes(check)),
        );
      }
    }
  } catch {
    // Storage that cannot be read gives the defaults.
  }
  return new Set();
}

let off: ReadonlySet<ValidationCheck> = readOff();
let enabled: readonly ValidationCheck[] = VALIDATION_CHECKS.filter((check) => !off.has(check));

/** The rules that are on, in the order in which the checks run. */
export function enabledRules(): readonly ValidationCheck[] {
  return enabled;
}

/** Sets the rules that are on, and keeps them for this browser. */
export function setEnabledRules(rules: Iterable<ValidationCheck>): void {
  const on = new Set(rules);
  off = new Set(VALIDATION_CHECKS.filter((check) => !on.has(check)));
  enabled = VALIDATION_CHECKS.filter((check) => on.has(check));
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ off: [...off] }));
  } catch {
    // Storage that cannot be written keeps the rules for this page only.
  }
  listeners.forEach((listener) => {
    listener();
  });
}

export function subscribeRules(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
