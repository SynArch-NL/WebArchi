// What was typed or chosen in a field and is not applied yet when the field goes, for both shells
// (#571): it applies once, to the object that it was typed for, as leaving the field does in Archi's
// property sections (PropertySectionTextControl applies on FocusOut).
// - A press on another object in a view changes the selection before the field loses the focus: the
//   field leaves the page with what it holds, and React hears no blur of a field that it removes. So
//   does a field whose view, tab, or sheet gives way without a press, as by the address.
// - The fields of an object have a key of their own, so another object has other fields. A control
//   that stays for several objects names the one it shows by `of`, and leaves it as it shows
//   another.
// - Whatever ended the typing before leaves nothing here: Enter, a blur, and Escape or back in the
//   touch shell. A text that a refusal gave back is not being typed either.
// - Back ends a typing in the touch shell without applying it (#220) while the screen stays. A move
//   to another screen, such as a view that opens by itself, comes to the layers of back in the same
//   way, and leaves the field like any other.
// The text fields (`model/draft.ts`), the number fields (`model/numberField.ts`), the colour pickers
// (`model/colourPicker.ts`), and the cells of the classic Properties tab leave by it.

import { useLayoutEffect, useRef } from 'react';

import { useEditingActions } from '../editing/EditingContext.tsx';
import { useBackLayer } from '../shells/backLayers.tsx';

/**
 * Calls `leave` as the last render gave it, so with the object that the field was for, when the
 * field goes or shows another object. It applies what is typed or chosen, if anything is; an edit of
 * an object that is gone is not made (`EditingActions.leaving`).
 */
export function useLeaving(leave: () => void, of?: string): void {
  const { leaving } = useEditingActions();
  const last = useRef(leave);
  // Of a render, every cleanup comes before the effects: this one still finds the leave of the render
  // before. A cleanup of a layout effect runs before the element leaves the page.
  useLayoutEffect(
    () => () => {
      leaving(last.current);
    },
    [leaving, of],
  );
  useLayoutEffect(() => {
    last.current = leave;
  });
}

/**
 * A field in which something is typed while `typed`: `leave` applies it when the field goes, and
 * `giveUp` ends the typing without applying it, as back within the screen does.
 */
export function useTyping(
  typed: boolean,
  { leave, giveUp }: { readonly leave: () => void; readonly giveUp: () => void },
): void {
  useLeaving(leave);
  /** The address of the screen on which the typing began. */
  const screen = useRef('');
  useLayoutEffect(() => {
    if (typed) {
      screen.current = window.location.href;
    }
  }, [typed]);
  useBackLayer(typed, () => {
    if (window.location.href === screen.current) {
      giveUp();
    } else {
      leave();
    }
  });
}
