// Undo and redo in the touch shell (touch-shell-plan §2.2): `↶` in the bar, `↷` beside it on wider
// screens and in `⋯` on a phone, with the label of their command as the classic shell names them
// ("Undo Rename"); "Saving…" while an edit is under way; and after each edit a short message that
// offers "Undo". They act on the open model's command stack, which both shells share.

import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useEditingActions, useEditingStatus } from '../editing/EditingContext.tsx';
import { cls } from './classes.ts';

/** How long the message after an edit stays, in milliseconds. */
export const UNDO_OFFER_MS = 5000;

/** `↶`, and `↷` unless it is in `⋯`, with "Saving…" while an edit is under way. */
export function HistoryButtons({ redo: withRedo }: { redo: boolean }) {
  const { t } = useTranslation();
  const { state } = useEditingStatus();
  const { undo, redo } = useEditingActions();
  return (
    <>
      {state.busy ? (
        <span className={cls('saving')} role="status">
          {t('editing.busy')}
        </span>
      ) : null}
      <button
        type="button"
        className={cls('barButton')}
        disabled={state.undo === undefined}
        aria-label={
          state.undo === undefined
            ? t('editing.nothingToUndo')
            : t('editing.undoLabel', { label: state.undo })
        }
        onClick={() => {
          void undo();
        }}
      >
        <span aria-hidden="true">↶</span>
      </button>
      {withRedo ? (
        <button
          type="button"
          className={cls('barButton')}
          disabled={state.redo === undefined}
          aria-label={
            state.redo === undefined
              ? t('editing.nothingToRedo')
              : t('editing.redoLabel', { label: state.redo })
          }
          onClick={() => {
            void redo();
          }}
        >
          <span aria-hidden="true">↷</span>
        </button>
      ) : null}
    </>
  );
}

/**
 * The message after an edit: the edit's label and "Undo", for a few seconds. An edit is a command
 * that the stack gained with no redo left; the last redo of the stack offers its undo the same way.
 */
export function UndoOffer({
  hidden = false,
  beside = false,
}: {
  /**
   * Hidden while the expanded details sheet covers the bottom of a screen below 1024 px (#186): an
   * offer made meanwhile waits, and shows when the sheet folds within its time.
   */
  hidden?: boolean;
  /** Beside the details panel at the right, from 1024 px, rather than in the window's middle. */
  beside?: boolean;
}) {
  const { t } = useTranslation();
  const { state } = useEditingStatus();
  const { undo } = useEditingActions();
  const [offered, setOffered] = useState<{ readonly label: string; readonly key: number }>();
  const before = useRef(state);
  useEffect(() => {
    const previous = before.current;
    before.current = state;
    const grew =
      state.undoDepth > previous.undoDepth ||
      // At the stack's limit, an edit keeps the depth and changes the label.
      (state.undoDepth === previous.undoDepth && state.undo !== previous.undo);
    if (grew && state.redoDepth === 0 && state.undo !== undefined) {
      setOffered({ label: state.undo, key: Date.now() });
    } else if (state.undoDepth < previous.undoDepth) {
      // An undo took the offer.
      setOffered(undefined);
    }
  }, [state]);
  useEffect(() => {
    if (offered === undefined) {
      return;
    }
    const timer = window.setTimeout(() => {
      setOffered(undefined);
    }, UNDO_OFFER_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [offered]);
  if (offered === undefined || hidden) {
    return null;
  }
  return (
    <div className={cls('undoOffer', beside ? 'undoOfferBeside' : undefined)} role="status">
      <span className={cls('rowText')}>{offered.label}</span>
      <button
        type="button"
        className={cls('undoOfferButton')}
        onClick={() => {
          setOffered(undefined);
          void undo();
        }}
      >
        {t('editing.undo')}
      </button>
    </div>
  );
}
