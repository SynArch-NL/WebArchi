// What a control shows around an edit of its value: one rule for the swatches and the number fields
// of both shells (#305).
// - What is typed or chosen and not applied yet never gives way to a stored value.
// - What was applied stays shown until the editing is at rest (`useEditingRest`), so that the value
//   from before the edit does not come back until the read that brings the new one. The control then
//   shows the stored value: the new one, or another when the edit was not made, was undone, or was
//   followed by someone else's. After a refusal it does so at once, before the reads that follow it,
//   unless an edit made before is not read yet.
// - Another stored value shows at once when no edit is under way, and another object shows its own at
//   once, whatever is under way; what was being typed or chosen for the one before applies to that
//   one first (`model/leaving.ts`, #571).
// - A value typed or chosen is an edit unless it is the one applied last, or else the one stored, and
//   nothing was asked of the editing since. So the value from before an edit can be chosen again
//   before that edit is read, and the same value again after Default, Undo, or a refusal; and Enter
//   followed by the browser's change event is one edit. Where the control cannot know what is stored,
//   as before a read, a value that turns out to change nothing is not kept for Undo.
// The text fields have a rule of their own (`model/draft.ts`): what was typed there stays after a
// refusal that reads nothing again, as a long text would otherwise be lost.

import { useEffect, useMemo, useRef } from 'react';

import { useEditingActions, useEditingRest } from '../editing/EditingContext.tsx';

/** What a control tells of the value typed or chosen in it. */
export interface AppliedValue<T> {
  /** Something is typed or chosen; answers whether it began now. */
  readonly begin: () => boolean;
  /** Whether something is typed or chosen that is not applied yet. */
  readonly underWay: () => boolean;
  /** Whether a value typed or chosen is an edit (see the header). */
  readonly changes: (value: T) => boolean;
  /** Ends what is typed or chosen: `send` applies it, unless it is no edit (see the header). */
  readonly apply: (value: T, send: (value: T) => void) => void;
  /** Ends what is typed or chosen without applying it. */
  readonly giveUp: () => void;
}

/**
 * The value of a control that has `stored` and shows a value by `show`. `of` names what the value
 * belongs to, for a control that stays when another object is shown in it.
 */
export function useAppliedValue<T>(
  stored: T,
  show: (value: T) => void,
  of?: string,
): AppliedValue<T> {
  const rested = useEditingRest();
  const { underWay: editUnderWay, asked, atRest } = useEditingActions();
  const latest = useRef({ stored, show });
  latest.current = { stored, show };
  /** The value applied last, or the stored one that came after it. */
  const applied = useRef(stored);
  /** What was asked of the editing when `applied` was the value for certain; nothing when it was not. */
  const certainAt = useRef<number | undefined>(undefined);
  const underWay = useRef(false);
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
    certainAt.current = atRest() ? asked() : undefined;
    if (!underWay.current) {
      latest.current.show(latest.current.stored);
    }
  }, [stored, rested, of, editUnderWay, asked, atRest]);
  return useMemo(() => {
    const changes = (value: T) => value !== applied.current || asked() !== certainAt.current;
    return {
      begin: () => {
        const began = !underWay.current;
        underWay.current = true;
        return began;
      },
      underWay: () => underWay.current,
      changes,
      apply: (value, send) => {
        underWay.current = false;
        latest.current.show(value);
        if (changes(value)) {
          applied.current = value;
          send(value);
          certainAt.current = asked();
        }
      },
      giveUp: () => {
        underWay.current = false;
        latest.current.show(applied.current);
      },
    };
  }, [asked]);
}
