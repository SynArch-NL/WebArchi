// The objects of the last validation whose stored ID no new object may have, in the classic
// Validator panel, each with its problem and, for an editor, `New ID`, which repairs it (issue #459;
// `model/idRepair.ts`). WebArchi's own: not one of Archi's checks, so beside the tree of the issues
// rather than in it (ADR-0007, choice 8).

import { useTranslation } from 'react-i18next';

import { ClassIcon } from '../../icons.tsx';
import { useIdRepair, useInvalidIdTexts } from '../../model/idRepair.ts';
import type { InvalidIdObject } from '../../model/validation.ts';
import styles from './ValidatorPanel.module.css';

export function InvalidIds({
  modelId,
  entries,
  fetching,
}: {
  modelId: string;
  entries: readonly InvalidIdObject[];
  /** Whether a validation is under way, or the last one got no answer: the entries are from before. */
  fetching: boolean;
}) {
  const { t } = useTranslation();
  const textsOf = useInvalidIdTexts();
  const { canRepair, busy, repair } = useIdRepair(modelId);
  if (entries.length === 0) {
    return null;
  }
  return (
    <section className={styles.invalidIds} aria-label={t('validator.invalidIds.title')}>
      <h3 className={styles.invalidIdsTitle}>
        <ClassIcon type="ValidatorError" />
        {t('validator.invalidIds.title')}
      </h3>
      <p className={styles.invalidIdsIntro}>{t('validator.invalidIds.intro')}</p>
      <ul className={styles.invalidIdsList}>
        {entries.map((entry, index) => {
          const texts = textsOf(entry);
          return (
            // The ID may repeat across kinds, and may be any text: the place in the list is the key.
            <li key={`${String(index)}-${entry.kind}`} className={styles.invalidId}>
              <span className={styles.label}>
                <ClassIcon type={entry.type} />
                {texts.label}
              </span>
              <span className={styles.invalidIdText}>
                {entry.name === '' ? '' : `${texts.id} `}
                {texts.problem}
              </span>
              {canRepair ? (
                <button
                  type="button"
                  className={styles.button}
                  aria-label={t('validator.invalidIds.repairFor', { object: texts.label })}
                  disabled={busy || fetching}
                  onClick={() => {
                    void repair(entry);
                  }}
                >
                  {t('validator.invalidIds.repair')}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
