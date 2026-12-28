// The controls of editing in the workbench: Undo and Redo with the label of their command, as
// Archi's Edit menu names them ("Undo Rename"), and the messages: of edits that were not made, and of a
// question of a view that is behind another tab (#573).

import { useTranslation } from 'react-i18next';

import { useEditingActions, useEditingStatus } from './EditingContext.tsx';
import styles from './EditingControls.module.css';

export function UndoRedo() {
  const { t } = useTranslation();
  // The busy flag shows here: this small group renders with every step of an edit.
  const { state } = useEditingStatus();
  const { undo, redo } = useEditingActions();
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

/**
 * The messages of edits that were not made, until they are dismissed, and those of the questions of
 * views that are out of sight (#573), each for as long as the user does not see the question:
 * `onShowView` shows its view. These cannot be dismissed, as edits may wait for the answer. In a shell
 * whose views are never out of sight there are none.
 */
export function Notices({ onShowView }: { onShowView?: (viewId: string) => void }) {
  const { t } = useTranslation();
  const { notices, questions } = useEditingStatus();
  const { dismiss } = useEditingActions();
  if (notices.length === 0 && questions.length === 0) {
    return null;
  }
  return (
    <section className={styles.notices} aria-label={t('editing.notices')}>
      {questions.map(({ viewId, view }) => (
        <div
          key={viewId}
          className={`${styles.notice ?? ''} ${styles.question ?? ''}`}
          role="alert"
        >
          <span className={styles.text}>{t('editing.viewAsks', { view })}</span>
          <button
            type="button"
            className={styles.button}
            aria-label={t('editing.showAskingView', { view })}
            onClick={() => {
              onShowView?.(viewId);
            }}
          >
            {t('editing.showView')}
          </button>
        </div>
      ))}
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
