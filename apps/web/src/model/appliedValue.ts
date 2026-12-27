// What a control shows around an edit of its value: one rule for the swatches, the number fields, and
// the text fields of both shells (#305, #573).
// - What is typed or chosen and not applied yet never gives way to a stored value.
// - What was applied stays shown until the editing is at rest (`useEditingRest`), so that the value
//   from before the edit does not come back until the read that brings the new one, also while that read
//   gets no answer (#596). The control then shows the stored value: the new one, or another when the
//   edit was not made, was undone, or was followed by someone else's. After a refusal it does so at once,
//   before the reads that follow it, unless an edit made before is not read yet.
// - Another stored value shows at once when no edit is under way, and another object shows its own at
//   once, whatever is under way; what was being typed or chosen for the one before applies to that
//   one first (`model/leaving.ts`, #571).
// - A value typed or chosen is an edit unless it is the one applied last, or else the one stored, and
//   nothing was asked of the editing since. So the value from before an edit can be chosen again
//   before that edit is read, and the same value again after Default, Undo, or a refusal; and Enter
//   followed by the browser's change event is one edit. Where the control cannot know what is stored,
//   as before a read, a value that turns out to change nothing is not kept for Undo.
// - A typing goes on from what the control shows, and so does the version that its edit expects: that of
//   the stored value as read, or that of the typing before when the value applied then still shows and
//   another is stored (`begin`). So a change by someone else that the control did not show conflicts, and
//   is not overwritten. The edit also tells the value that it went on from (`EditingActions.builtOn`), so
//   that a control which shows an older one, as after its tab was away, does not take an own edit back
//   whose read got no answer (#596).
// The text fields add what a text needs (`model/draft.ts`): one that was refused stays (`stays`).

import { useEffect, useMemo, useRef } from 'react';

import { useEditingActions, useEditingRest } from '../editing/EditingContext.tsx';

/** What a control tells of the value typed or chosen in it. */
export interface AppliedValue<T> {
  /**
   * Something is typed or chosen; answers whether it began now, on the stored value, so that its edit
   * can take the version of that value. An edit of what goes on from a value applied before, which
   * shows while another is stored, expects what the edit of that value did.
   */
  readonly begin: () => boolean;
  /** Whether something is typed or chosen that is not applied yet. */
  readonly underWay: () => boolean;
  /** Ends what is typed or chosen: `send` applies it, unless it is no edit (see the header). */
  readonly apply: (value: T, send: (value: T) => void) => void;
  /** Ends what is typed or chosen without applying it. */
  readonly giveUp: () => void;
}

/** What a control says of its value besides. */
export interface AppliedValueOptions {
  /** What the value belongs to, for a control that stays when another object is shown in it. */
  readonly of?: string | undefined;
  /** Whether the control goes on showing the value applied last, now that its edit is done. */
  readonly stays?: () => boolean;
}

/** The value of a control that has `stored` and shows a value by `show`. */
export function useAppliedValue<T>(
  stored: T,
  show: (value: T) => void,
  { of, stays = () => false }: AppliedValueOptions = {},
): AppliedValue<T> {
  const rested = useEditingRest();
  const { underWay: editUnderWay, asked, atRest, builtOn } = useEditingActions();
  const latest = useRef({ stored, show, stays });
  latest.current = { stored, show, stays };
  /** The value applied last, or the stored one that came after it. */
  const applied = useRef(stored);
  /** What was asked of the editing when `applied` was the value for certain; nothing when it was not. */
  const certainAt = useRef<number | undefined>(undefined);
  /** Whether `applied` was applied here, and not read. */
  const appliedHere = useRef(false);
  const underWay = useRef(false);
  /** The value from which what is typed or chosen went on. */
  const base = useRef(stored);
  const shownOf = useRef(of);
  useEffect(() => {
    if (shownOf.current !== of) {
      shownOf.current = of;
      underWay.current = false;
    } else if (editUnderWay()) {
      // An edit is under way, which may be this control's: the editing comes to rest after it.
      return;
    }
    applied.current = latest.current.stored;
    appliedHere.current = false;
    certainAt.current = atRest() ? asked() : undefined;
    if (!underWay.current && !latest.current.stays()) {
      latest.current.show(latest.current.stored);
    }
  }, [stored, rested, of, editUnderWay, asked, atRest]);
  return useMemo(
    () => ({
      begin: () => {
        const began = !underWay.current;
        underWay.current = true;
        if (began) {
          base.current = applied.current;
        }
        return began && applied.current === latest.current.stored;
      },
      underWay: () => underWay.current,
      apply: (value, send) => {
        const wasUnderWay = underWay.current;
        const from = wasUnderWay ? base.current : applied.current;
        underWay.current = false;
        latest.current.show(value);
        if (
          value !== applied.current ||
          asked() !== certainAt.current ||
          // The value read last, while a read got no answer: another one may be stored by now.
          (wasUnderWay && !appliedHere.current && !atRest())
        ) {
          applied.current = value;
          appliedHere.current = true;
          builtOn(from, () => {
            send(value);
          });
          certainAt.current = asked();
        }
      },
      giveUp: () => {
        underWay.current = false;
        latest.current.show(applied.current);
      },
    }),
    [asked, atRest, builtOn],
  );
}
