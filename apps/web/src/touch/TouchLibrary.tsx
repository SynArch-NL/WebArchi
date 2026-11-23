// The library of the touch shell: the models that the user may reach, with the user's role, as
// rows large enough for a finger; a tap opens the model. Creating, importing, exporting,
// deleting, and sharing models follow in T9 and T10; until then the classic shell does them, one
// switch away. A model whose access was lost while it was open is named once, as the classic
// library names it.

import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useModels } from '../api/queries.ts';
import { takeLostAccess } from '../model/lostAccess.ts';
import { hrefOf } from '../routing.ts';
import { TouchBar } from './TouchBar.tsx';
import styles from './Touch.module.css';

export function TouchLibrary() {
  const { t } = useTranslation();
  const models = useModels();
  const [lost] = useState(() => takeLostAccess());
  return (
    <div className={styles.shell}>
      <TouchBar title={<h1 className={styles.barHeading}>{t('touch.models')}</h1>} />
      <main className={styles.page}>
        {lost === undefined ? null : (
          <p role="status" className={styles.notice}>
            {t(lost.deleted ? 'library.deletedElsewhere' : 'library.lostAccess', {
              name: lost.name,
            })}
          </p>
        )}
        {models.isPending ? (
          <p role="status" className={styles.muted}>
            {t('touch.library.loading')}
          </p>
        ) : models.isError ? (
          <p role="alert" className={styles.error}>
            {t('touch.library.failed', { message: models.error.message })}
          </p>
        ) : models.data.items.length === 0 ? (
          <p className={styles.muted}>{t('touch.library.empty')}</p>
        ) : (
          <ul className={styles.rows} aria-label={t('touch.models')}>
            {models.data.items.map((model) => {
              const role = t(`library.role.${model.access.role ?? 'none'}`);
              const content = (
                <>
                  <span className={styles.rowText}>{model.name}</span>
                  <span className={styles.rowAside}>{role}</span>
                </>
              );
              // A model that the user administers without a role is listed, not opened, as in
              // the classic library, which offers to give oneself access (T10).
              return (
                <li key={model.id}>
                  {model.access.role === null ? (
                    <span className={styles.row}>{content}</span>
                  ) : (
                    <a
                      className={styles.row}
                      href={hrefOf({ screen: 'workbench', modelId: model.id })}
                      aria-label={t('touch.library.model', { name: model.name, role })}
                    >
                      {content}
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}
