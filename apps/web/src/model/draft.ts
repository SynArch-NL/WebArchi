// The text of a field of the properties while it is typed, as both shells edit a stored value
// (ADR-0020), after Archi's PropertySectionTextControl: a new stored value replaces the text unless
// it is being typed; so does a reading again after an edit that was not made (the editing's
// `revision`). The text applies at the version that the field showed when the typing started, so
// that a change by someone else read meanwhile conflicts rather than being overwritten. A field that
// goes during a typing applies the text when the user went to something else, and drops it with a
// notice otherwise (`model/leaving.ts`, #571). In the touch shell, back and Escape during a typing end it without applying it (#220).

import { useEffect, useRef, useState } from 'react';

import { useEditingRevision } from '../editing/EditingContext.tsx';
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
  /** Ends a typing under way without applying it, and shows the stored value again. */
  readonly giveUp: () => void;
}

/**
 * The text of the field `label`, which shows `value` of an object read at `version`; `onCommit`
 * applies an edited text at the version that the field showed when the typing started.
 */
export function useDraft<Version>(
  label: string,
  value: string,
  version: Version,
  onCommit: ((text: string, version: Version) => void) | undefined,
): Draft {
  const { revision } = useEditingRevision();
  const [draft, setDraft] = useState(value);
  const typing = useRef(false);
  /** Whether a typing is under way, which back ends. */
  const [typed, setTyped] = useState(false);
  const typedAt = useRef(version);
  useEffect(() => {
    if (!typing.current) {
      setDraft(value);
    }
  }, [value, revision]);
  const giveUp = () => {
    if (typing.current) {
      typing.current = false;
      setTyped(false);
      setDraft(value);
    }
  };
  const commit = () => {
    typing.current = false;
    setTyped(false);
    if (draft !== value) {
      onCommit?.(draft, typedAt.current);
    }
  };
  const leave = () => {
    if (typing.current) {
      commit();
    }
  };
  useTyping(typed, {
    held: () => (typing.current && draft !== value ? { field: label, text: draft } : undefined),
    leave,
    giveUp,
  });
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
