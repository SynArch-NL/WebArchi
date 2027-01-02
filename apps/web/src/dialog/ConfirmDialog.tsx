// A modal question, as Archi asks with MessageDialog.openQuestion: a title, the question, and
// Yes and No, with Yes in focus. Escape answers No. The content may add more below the question,
// such as what a delete takes along. While what the answer would change could not be read again, the
// answer that goes ahead waits, with the note about it (`KeptContent.tsx`, #596).

import { useId, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { NotReadAgain, useKept } from '../KeptContent.tsx';
import styles from './ConfirmDialog.module.css';
import { useModalDialog } from './useModalDialog.ts';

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
  /** Why what the answer would change could not be read again, besides the panel around the dialog. */
  readonly unanswered?: readonly Error[];
  /** Whether it stays open until its edit is stored, and cannot be cancelled (`useModalDialog`). */
  readonly waits?: boolean;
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
  unanswered,
  waits = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const { t } = useTranslation();
  const confirm = useRef<HTMLButtonElement>(null);
  const modal = useModalDialog(onCancel, { first: confirm, waits });
  const titleId = useId();
  const questionId = useId();

  return (
    <dialog
      {...modal}
      className={styles.dialog}
      aria-labelledby={titleId}
      aria-describedby={questionId}
    >
      <h2 id={titleId} className={styles.title}>
        {title}
      </h2>
      <p id={questionId} className={styles.question}>
        {question}
      </p>
      {children}
      <NotReadAgain dialog unanswered={unanswered} />
      <div className={styles.buttons}>
        <button
          ref={confirm}
          type="button"
          className={styles.button}
          disabled={useKept(unanswered) || confirmDisabled}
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
