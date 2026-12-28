// The browser's colour picker behind a swatch, for both shells (#305): an `<input type="color">`
// that each shell draws in its own markup.
// - It reports a choice when it closes, by its `change` event; React's `onChange` would report
//   every move. Closed on the colour that it was opened with, as on Escape, it reports nothing, but
//   an `input` event has brought that colour back, which ends the choice. The colour is the one held
//   at the click that opened the picker, so whoever opens one from a program clicks it.
// - A picker that goes, or shows another object, while it is open applies the colour that it moved to
//   when the user went to something else, and drops it with a notice otherwise (`model/leaving.ts`,
//   #571): the press that closes it may take its object away first. One that stays open after that, as a window of its own, was opened for the
//   object before: what it reports is no choice for the object shown since, until a click opens it.
// - It is not a controlled input: React would set a controlled value back on every input event
//   while the picker is open, before its change event reports the choice. What it shows around an
//   edit, and which choice applies, is the rule of `model/appliedValue.ts`.

import { useLayoutEffect, useRef, type RefObject } from 'react';

import { isDisabled } from '../focusMoves.ts';
import { useKept } from '../KeptContent.tsx';
import { useAppliedValue } from './appliedValue.ts';
import { useLeaving } from './leaving.ts';

/** What a swatch shows without a colour; the shell marks it as blank. */
export const NO_COLOUR = '#000000';

/**
 * The input `label` of a colour picker that shows `colour`; `onColour` applies another one chosen, in lower
 * case. The input's `defaultValue` is `colour ?? NO_COLOUR`. A picker that serves several objects
 * names the one it shows by `of`. `version` is that of what it shows, where the edit needs it:
 * `onColour` gets the one of when the choice began, as that of a text does (`model/draft.ts`), so that a
 * change that it did not show conflicts.
 */
export function useColourPicker<Version>(
  label: string,
  colour: string | undefined,
  onColour: (colour: string, version: Version | undefined) => void,
  { of, version }: { readonly of?: string | undefined; readonly version?: Version } = {},
): RefObject<HTMLInputElement | null> {
  const picker = useRef<HTMLInputElement>(null);
  const { begin, underWay, changes, apply, giveUp, left, stands } = useAppliedValue(
    colour?.toLowerCase(),
    (shown) => {
      if (picker.current !== null) {
        picker.current.value = shown ?? NO_COLOUR;
      }
    },
    { of },
  );
  const kept = useKept();
  const latest = useRef({ onColour, kept, version });
  latest.current = { onColour, kept, version };
  /** The object shown, and the one that the picker was opened for last, if it was. */
  const shownOf = useRef(of);
  shownOf.current = of;
  const openedOf = useRef<{ readonly of: string | undefined } | undefined>(undefined);
  /** The colour that the open picker moved to last, and the version on which it began to. */
  const moving = useRef(NO_COLOUR);
  const begunAt = useRef(version);
  useLeaving(
    {
      held: () =>
        underWay() && changes(moving.current) ? { field: label, text: moving.current } : undefined,
      leave: () => {
        const chosen = moving.current;
        apply(chosen, () => {
          onColour(chosen, begunAt.current);
        });
      },
      giveUp,
      left,
      stands,
    },
    of,
  );
  // Not heard any more as the input goes, which may report a change of its own then (`useLeaving`).
  useLayoutEffect(() => {
    const element = picker.current;
    if (element === null) {
      return;
    }
    let opened: string | undefined;
    const clicked = () => {
      opened = element.value;
      openedOf.current = { of: shownOf.current };
    };
    /** Whether the picker is still open for another object than the one shown. */
    const outlived = () =>
      openedOf.current !== undefined && openedOf.current.of !== shownOf.current;
    const take = () => {
      moving.current = element.value.toLowerCase();
      if (begin()) {
        begunAt.current = latest.current.version;
      }
    };
    const moved = () => {
      if (outlived() || element.value === opened) {
        giveUp();
      } else {
        take();
      }
    };
    const changed = () => {
      // One in a panel that could not be read again is disabled as well, and its choice is left (#596).
      if (isDisabled(element) && !latest.current.kept) {
        return;
      }
      if (outlived()) {
        giveUp();
        return;
      }
      take();
      const chosen = moving.current;
      apply(chosen, () => {
        latest.current.onColour(chosen, begunAt.current);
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
