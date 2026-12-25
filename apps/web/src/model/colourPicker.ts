// The browser's colour picker behind a swatch, for both shells (#305): an `<input type="color">`
// that each shell draws in its own markup.
// - It reports a choice when it closes, by its `change` event; React's `onChange` would report
//   every move. A choice applies when it differs from the colour shown.
// - It is not a controlled input: React would set a controlled value back on every input event
//   while the picker is open, before its change event reports the choice. The colour shown follows
//   the stored one when that changes, and shows it again after an edit that came to nothing, which
//   leaves it as it was (`EditingRevision.takenBack`), unless another choice is under way.

import { useEffect, useRef, type RefObject } from 'react';

import { useEditingRevision } from '../editing/EditingContext.tsx';

/** What a swatch shows without a colour; the shell marks it as blank. */
export const NO_COLOUR = '#000000';

/**
 * The input of a colour picker that shows `colour`; `onColour` applies another one chosen, in lower
 * case. The input's `defaultValue` is `colour ?? NO_COLOUR`.
 */
export function useColourPicker(
  colour: string | undefined,
  onColour: (colour: string) => void,
): RefObject<HTMLInputElement | null> {
  const { takenBack } = useEditingRevision();
  const picker = useRef<HTMLInputElement>(null);
  /** Whether the picker is open and has moved: its choice is still to be reported. */
  const choosing = useRef(false);
  const latest = useRef({ colour, onColour });
  latest.current = { colour, onColour };
  useEffect(() => {
    const element = picker.current;
    if (element === null) {
      return;
    }
    const moved = () => {
      choosing.current = true;
    };
    const changed = () => {
      choosing.current = false;
      const chosen = element.value.toLowerCase();
      if (chosen !== latest.current.colour?.toLowerCase()) {
        latest.current.onColour(chosen);
      }
    };
    element.addEventListener('input', moved);
    element.addEventListener('change', changed);
    return () => {
      element.removeEventListener('input', moved);
      element.removeEventListener('change', changed);
    };
  }, []);
  useEffect(() => {
    if (picker.current !== null) {
      picker.current.value = colour ?? NO_COLOUR;
    }
  }, [colour]);
  useEffect(() => {
    if (picker.current !== null && !choosing.current) {
      picker.current.value = latest.current.colour ?? NO_COLOUR;
    }
  }, [takenBack]);
  return picker;
}
