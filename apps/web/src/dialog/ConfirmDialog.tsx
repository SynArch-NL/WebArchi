// A modal question, as Archi asks with MessageDialog.openQuestion: a title, the question, and
// Yes and No, with Yes in focus. Escape answers No. The content may add more below the question,
// such as what a delete takes along.

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { useDialogBackLayer } from '../shells/backLayers.tsx';
import styles from './ConfirmDialog.module.css';

export interface ConfirmDialogProps {
  readonly title: string;
  readonly question: string;
  readonly children?: ReactNode;
  /** The label of the answer that goes ahead; Yes by default. */
  readonly confirmLabel?: string;
  /** The label of the answer that stops; No by default. */
  readonly cancelLabel?: string;
  /** A message with one answer, as Archi's MessageDialog.openError: no stop button (Escape stops). */
  readonly single?: boolean;
  /** Whether the answer that goes ahead is not possible yet, as a wizard's Finish without a file. */
  readonly confirmDisabled?: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

export function ConfirmDialog({
  title,
  question,
  children,
  confirmLabel,
  cancelLabel,
  single = false,
  confirmDisabled = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  useDialogBackLayer(dialog);
  const confirm = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const questionId = useId();

  useEffect(() => {
    const element = dialog.current;
    if (element === null) {
      return;
    }
    const opener = document.activeElement;
    if (!element.open) {
      if (typeof element.showModal === 'function') {
        element.showModal();
      } else {
        element.setAttribute('open', '');
      }
    }
    confirm.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) {
        opener.focus();
      }
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={titleId}
      aria-describedby={questionId}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      onKeyDown={(event) => {
        // The keys of a modal question stay in it: React passes them on to the components that
        // render it, such as the model tree, whose Enter would cancel the activation of Yes, and
        // to the workbench's Undo and Redo keys.
        event.stopPropagation();
        // A dialog shown without showModal has no cancel event of its own.
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancel();
        }
      }}
    >
      <h2 id={titleId} className={styles.title}>
        {title}
      </h2>
      <p id={questionId} className={styles.question}>
        {question}
      </p>
      {children}
      <div className={styles.buttons}>
        <button
          ref={confirm}
          type="button"
          className={styles.button}
          disabled={confirmDisabled}
          onClick={onConfirm}
        >
          {confirmLabel ?? t('dialog.yes')}
        </button>
        {single ? null : (
          <button type="button" className={styles.button} onClick={onCancel}>
            {cancelLabel ?? t('dialog.no')}
          </button>
        )}
      </div>
    </dialog>
  );
}
