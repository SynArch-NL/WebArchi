// The text of a field of the properties while it is typed, as both shells edit a stored value
// (ADR-0020), after Archi's PropertySectionTextControl.
// - A new stored value replaces the text unless it is being typed; so does a reading again after an
//   edit that was not made (the editing's `revision`).
// - A text that was applied stays while an edit is under way or waits, as a value does that is chosen
//   (`model/appliedValue.ts`): its own edit may be the one that waits, such as behind a question that a
//   view asks out of sight, while the user's edits elsewhere are stored and read (#573). It also stays
//   until the reads after its edit are in. Then the field shows what is stored: the text, or another one
//   when the edit was not made. A refusal that reads nothing again leaves the text, as a long one would
//   be lost otherwise, unless something was read again since the text was applied.
// - The text applied last is no edit again while that is not known: not by leaving the field once more,
//   nor when the same is typed. The stored text is one, as it takes the applied one back.
// - The text applies at the version that the field showed when the typing started, so that a change by
//   someone else read meanwhile conflicts rather than being overwritten.
// - A field that goes during a typing applies the text when the user went to something else
//   (`model/leaving.ts`, #571). In the touch shell, back and Escape during a typing end it without
//   applying it (#220).

import { useEffect, useRef, useState } from 'react';

import {
  useEditingActions,
  useEditingRest,
  useEditingRevision,
} from '../editing/EditingContext.tsx';
import { useTyping } from './leaving.ts';

/** A field's text being typed, and what applies it. */
export interface Draft {
  /** The text that the field shows. */
  readonly draft: string;
  /** Takes the text typed so far; the first change of a typing remembers the version shown. */
  readonly change: (text: string) => void;
  /** Ends the typing, and applies the text when it differs from the stored value. */
  readonly commit: () => void;
  /** Applies the text when the field is left during a typing, as a blur does. */
  readonly leave: () => void;
  /** Ends a typing under way without applying it, and shows the value from before it again. */
  readonly giveUp: () => void;
}

/** What the text was held to last: the stored value, and how often the reads after edits began. */
interface HeldTo {
  readonly value: string;
  readonly revision: number;
  /** The text applied since, until it is known what became of its edit. */
  readonly applied?: {
    readonly text: string;
    /** What was asked of the editing then, this edit among it. */
    readonly asked: number;
    /** The last rest of the editing that is not the one after this edit. */
    rested: number;
  };
}

/**
 * The text of a field that shows `value` of an object read at `version`; `onCommit` applies an
 * edited text at the version that the field showed when the typing started.
 */
export function useDraft<Version>(
  value: string,
  version: Version,
  onCommit: ((text: string, version: Version) => void) | undefined,
): Draft {
  const { revision } = useEditingRevision();
  const rested = useEditingRest();
  const { underWay, asked } = useEditingActions();
  const [draft, setDraft] = useState(value);
  const typing = useRef(false);
  /** Whether a typing is under way, which back ends. */
  const [typed, setTyped] = useState(false);
  const typedAt = useRef(version);
  const heldTo = useRef<HeldTo>({ value, revision });
  useEffect(() => {
    const { applied, ...before } = heldTo.current;
    const another = value !== before.value;
    // Once the text applied is read back, what others make of it shows, also while an edit waits.
    if (applied !== undefined && !(another && value === applied.text)) {
      if (underWay()) {
        applied.rested = rested;
        return;
      }
      if (!another && rested === applied.rested) {
        return; // the reads after its edit are not in
      }
    }
    heldTo.current = { value, revision };
    // A rest alone tells of a refusal that read nothing again.
    if (!typing.current && (another || revision !== before.revision)) {
      setDraft(value);
    }
  }, [value, revision, rested, underWay]);
  const giveUp = () => {
    if (typing.current) {
      typing.current = false;
      setTyped(false);
      setDraft(heldTo.current.applied?.text ?? value);
    }
  };
  const commit = () => {
    const entered = typing.current;
    typing.current = false;
    setTyped(false);
    const { applied } = heldTo.current;
    const isEdit =
      applied === undefined
        ? draft !== value
        : entered && (draft !== applied.text || asked() !== applied.asked);
    if (isEdit) {
      onCommit?.(draft, typedAt.current);
      heldTo.current = { value, revision, applied: { text: draft, asked: asked(), rested } };
    }
  };
  const leave = () => {
    if (typing.current) {
      commit();
    }
  };
  useTyping(typed, { leave, giveUp });
  return {
    draft,
    change: (text) => {
      if (!typing.current) {
        typedAt.current = version;
      }
      typing.current = true;
      setTyped(true);
      setDraft(text);
    },
    commit,
    leave,
    giveUp,
  };
}
