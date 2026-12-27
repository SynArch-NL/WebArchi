// The browser's colour picker behind a swatch, for both shells (#305): an `<input type="color">`
// that each shell draws in its own markup.
// - It reports a choice when it closes, by its `change` event; React's `onChange` would report
//   every move. Closed on the colour that it was opened with, as on Escape, it reports nothing, but
//   an `input` event has brought that colour back, which ends the choice. The colour is the one held
//   at the click that opened the picker, so whoever opens one from a program clicks it.
// - A picker that goes, or shows another object, while it is open applies the colour that it moved
//   to (`model/leaving.ts`, #571): the press that closes it may take its object away first.
// - It is not a controlled input: React would set a controlled value back on every input event
//   while the picker is open, before its change event reports the choice. What it shows around an
//   edit, and which choice applies, is the rule of `model/appliedValue.ts`.

import { useEffect, useRef, type RefObject } from 'react';

import { useAppliedValue } from './appliedValue.ts';
import { useLeaving } from './leaving.ts';

/** What a swatch shows without a colour; the shell marks it as blank. */
export const NO_COLOUR = '#000000';

/**
 * The input of a colour picker that shows `colour`; `onColour` applies another one chosen, in lower
 * case. The input's `defaultValue` is `colour ?? NO_COLOUR`. A picker that serves several objects
 * names the one it shows by `of`.
 */
export function useColourPicker(
  colour: string | undefined,
  onColour: (colour: string) => void,
  of?: string,
): RefObject<HTMLInputElement | null> {
  const picker = useRef<HTMLInputElement>(null);
  const { begin, underWay, apply, giveUp } = useAppliedValue(
    colour?.toLowerCase(),
    (shown) => {
      if (picker.current !== null) {
        picker.current.value = shown ?? NO_COLOUR;
      }
    },
    of,
  );
  const latest = useRef(onColour);
  latest.current = onColour;
  /** The colour that the open picker moved to last. */
  const moving = useRef(NO_COLOUR);
  useLeaving(() => {
    if (underWay()) {
      const chosen = moving.current;
      apply(chosen, () => {
        onColour(chosen);
      });
    }
  }, of);
  useEffect(() => {
    const element = picker.current;
    if (element === null) {
      return;
    }
    let opened: string | undefined;
    const clicked = () => {
      opened = element.value;
    };
    const moved = () => {
      if (element.value === opened) {
        giveUp();
      } else {
        moving.current = element.value.toLowerCase();
        begin();
      }
    };
    const changed = () => {
      const chosen = element.value.toLowerCase();
      apply(chosen, () => {
        latest.current(chosen);
      });
    };
    element.addEventListener('click', clicked);
    element.addEventListener('input', moved);
    element.addEventListener('change', changed);
    return () => {
      element.removeEventListener('click', clicked);
      element.removeEventListener('input', moved);
      element.removeEventListener('change', changed);
    };
  }, [begin, apply, giveUp]);
  return picker;
}
