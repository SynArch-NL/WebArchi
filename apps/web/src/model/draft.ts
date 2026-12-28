// The text of a field of the properties while it is typed, as both shells edit a stored value
// (ADR-0020), after Archi's PropertySectionTextControl. What it shows around an edit, which text is an
// edit, and the version that this one expects are the rule of `model/appliedValue.ts`, as for the numbers
// and the colours: so a text that waits, such as behind a question that a view asks out of sight, stays
// (#573). A text needs three things besides:
// - It stays after a refusal that reads nothing again, as a long one would be lost otherwise, until
//   something is read again after an edit or a change of another user.
// - Enter without a typing sends the text that the field shows while another one is stored, such as one
//   that was refused. It is no edit when the text is the stored one, nor when it is the one applied last
//   and nothing was asked of the editing since.
// - Leaving the field without a typing is never an edit, as Enter applied the text already.
// What a field does with an edit is its own: the property list of the touch shell sends no text that its
// row had as read, so there the text from before an edit that waits does not take that edit back.
// A field that goes during a typing applies the text when the user went to something else, and drops it
// with a notice otherwise (`model/leaving.ts`, #571). In the touch shell, back and Escape during a typing
// end it without applying it (#220).

import { useRef, useState } from 'react';

import { useEditingRevision } from '../editing/EditingContext.tsx';
import { useAppliedValue } from './appliedValue.ts';
import { useTyping } from './leaving.ts';

/** A field's text being typed, and what applies it. */
export interface Draft {
  /** The text that the field shows. */
  readonly draft: string;
  /** Takes the text typed so far; the first change of a typing remembers the version shown. */
  readonly change: (text: string) => void;
  /** Ends the typing, and applies the text when it is an edit (see the header). */
  readonly commit: () => void;
  /** Applies the text when the field is left during a typing, as a blur does. */
  readonly leave: () => void;
  /** Ends a typing under way without applying it, and shows the value from before it again. */
  readonly giveUp: () => void;
}

/**
 * The text of the field `label`, which shows `value` of an object read at `version`; `onCommit`
 * applies an edited text at the version of the text that the field showed when the typing started.
 */
export function useDraft<Version>(
  label: string,
  value: string,
  version: Version,
  onCommit: ((text: string, version: Version) => void) | undefined,
): Draft {
  const { revision } = useEditingRevision();
  const [draft, setDraft] = useState(value);
  /** Whether a typing is under way, which back ends. */
  const [typed, setTyped] = useState(false);
  const typedAt = useRef(version);
  /** What was stored, and how often something was read again, when a text was applied last. */
  const appliedOver = useRef<{ readonly value: string; readonly revision: number }>(undefined);
  const { begin, underWay, changes, apply, giveUp, left, stands } = useAppliedValue(
    value,
    (text) => {
      setTyped(false);
      setDraft(text);
    },
    {
      stays: () =>
        value === appliedOver.current?.value && revision === appliedOver.current.revision,
    },
  );
  const commit = () => {
    if (underWay() || draft !== value) {
      apply(draft, (text) => {
        appliedOver.current = { value, revision };
        onCommit?.(text, typedAt.current);
      });
    }
  };
  const leave = () => {
    if (underWay()) {
      commit();
    }
  };
  const giveUpTyping = () => {
    if (underWay()) {
      giveUp();
    }
  };
  useTyping(typed, {
    held: () => (underWay() && changes(draft) ? { field: label, text: draft } : undefined),
    leave,
    giveUp: giveUpTyping,
    left,
    stands,
  });
  return {
    draft,
    change: (text) => {
      if (begin()) {
        typedAt.current = version;
      }
      setTyped(true);
      setDraft(text);
    },
    commit,
    leave,
    giveUp: giveUpTyping,
  };
}
