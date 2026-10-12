// The controls of editing in the workbench: Undo and Redo with the label of their command, as
// Archi's Edit menu names them ("Undo Rename"), and the messages of edits that were not made.

import { useTranslation } from 'react-i18next';

import { useEditing } from './EditingContext.tsx';
import styles from './EditingControls.module.css';

export function UndoRedo() {
  const { t } = useTranslation();
  const { state, undo, redo } = useEditing();
  return (
    <div className={styles.history} role="group" aria-label={t('editing.undo')}>
      <button
        type="button"
        className={styles.button}
        disabled={state.undo === undefined}
        title={
          state.undo === undefined
            ? t('editing.nothingToUndo')
            : t('editing.undoKey', { label: state.undo })
        }
        onClick={() => {
          void undo();
        }}
      >
        {state.undo === undefined
          ? t('editing.undo')
          : t('editing.undoLabel', { label: state.undo })}
      </button>
      <button
        type="button"
        className={styles.button}
        disabled={state.redo === undefined}
        title={
          state.redo === undefined
            ? t('editing.nothingToRedo')
            : t('editing.redoKey', { label: state.redo })
        }
        onClick={() => {
          void redo();
        }}
      >
        {state.redo === undefined
          ? t('editing.redo')
          : t('editing.redoLabel', { label: state.redo })}
      </button>
      {state.busy ? (
        <span className={styles.busy} role="status">
          {t('editing.busy')}
        </span>
      ) : null}
    </div>
  );
}

/** The messages of edits that were not made, until they are dismissed. */
export function Notices() {
  const { t } = useTranslation();
  const { notices, dismiss } = useEditing();
  if (notices.length === 0) {
    return null;
  }
  return (
    <section className={styles.notices} aria-label={t('editing.notices')}>
      {notices.map((notice) => (
        <div key={notice.id} className={styles.notice} role="alert">
          <span className={styles.text}>{notice.text}</span>
          <button
            type="button"
            className={styles.dismiss}
            title={t('editing.dismiss')}
            aria-label={t('editing.dismiss')}
            onClick={() => {
              dismiss(notice.id);
            }}
          >
            ×
          </button>
        </div>
      ))}
    </section>
  );
}
