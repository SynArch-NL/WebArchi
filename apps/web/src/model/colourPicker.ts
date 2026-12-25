// The browser's colour picker behind a swatch, for both shells (#305): an `<input type="color">`
// that each shell draws in its own markup.
// - It reports a choice when it closes, by its `change` event; React's `onChange` would report
//   every move.
// - It is not a controlled input: React would set a controlled value back on every input event
//   while the picker is open, before its change event reports the choice. What it shows around an
//   edit, and which choice applies, is the rule of `model/appliedValue.ts`.

import { useEffect, useRef, type RefObject } from 'react';

import { useAppliedValue } from './appliedValue.ts';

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
  const { begin, apply } = useAppliedValue(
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
  useEffect(() => {
    const element = picker.current;
    if (element === null) {
      return;
    }
    const changed = () => {
      const chosen = element.value.toLowerCase();
      apply(chosen, () => {
        latest.current(chosen);
      });
    };
    element.addEventListener('input', begin);
    element.addEventListener('change', changed);
    return () => {
      element.removeEventListener('input', begin);
      element.removeEventListener('change', changed);
    };
  }, [begin, apply]);
  return picker;
}
