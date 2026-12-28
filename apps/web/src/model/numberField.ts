// The number field of both shells (#305), after the spinners of Archi's property sections: the text
// while it is typed, which whole number it applies (`model/wholeNumber.ts`), and what it shows around
// an edit (`model/appliedValue.ts`). Each shell draws the field and says when its text applies: the
// classic shell's `SpinnerControl` on the field's change event, so that its arrows apply at once, and
// the touch shell's `NumberInput` on Enter and when the field is left. A field that goes during a
// typing applies its number when the user went to something else, and drops it with a notice
// otherwise (`model/leaving.ts`, #571). In the touch shell, back and Escape during a typing end it without applying it (#220).

import { useState } from 'react';

import { useAppliedValue } from './appliedValue.ts';
import { useTyping } from './leaving.ts';
import { wholeNumberWithin } from './wholeNumber.ts';

/** The text of a number field, and what applies it. */
export interface NumberField {
  /** The text that the field shows. */
  readonly text: string;
  /** Takes the text typed so far. */
  readonly change: (text: string) => void;
  /** Ends the typing: applies the number of the text, or shows the value again without one. */
  readonly commit: (text: string) => void;
  /** Applies the text when the field is left during a typing, as a blur does. */
  readonly leave: (text: string) => void;
  /** Ends a typing under way without applying it, and shows the value again. */
  readonly giveUp: () => void;
}

/** The number field `label` of a stored `value`; `onValue` applies another number. */
export function useNumberField(
  label: string,
  value: number,
  {
    min,
    max,
    onStart,
    onValue,
  }: {
    readonly min: number;
    readonly max: number;
    /** Tells that a typing began on the stored value, so that its edit can take the versions shown then. */
    readonly onStart: (() => void) | undefined;
    readonly onValue: (value: number) => void;
  },
): NumberField {
  const [text, setText] = useState(String(value));
  /** Whether a typing is under way, which back ends. */
  const [typed, setTyped] = useState(false);
  const { begin, underWay, changes, apply, giveUp, left, stands } = useAppliedValue(
    value,
    (shown) => {
      setTyped(false);
      setText(String(shown));
    },
  );
  const commit = (entered: string) => {
    const number = wholeNumberWithin(entered, min, max);
    if (number === undefined) {
      giveUp();
    } else {
      apply(number, onValue);
    }
  };
  const leave = (entered: string) => {
    if (underWay()) {
      commit(entered);
    }
  };
  const giveUpTyping = () => {
    if (underWay()) {
      giveUp();
    }
  };
  useTyping(typed, {
    held: () => {
      const number = underWay() ? wholeNumberWithin(text, min, max) : undefined;
      return number !== undefined && changes(number) ? { field: label, text } : undefined;
    },
    leave: () => {
      leave(text);
    },
    giveUp: giveUpTyping,
    left,
    stands,
  });
  return {
    text,
    change: (entered) => {
      if (begin()) {
        onStart?.();
      }
      setTyped(true);
      setText(entered);
    },
    commit,
    leave,
    giveUp: giveUpTyping,
  };
}
