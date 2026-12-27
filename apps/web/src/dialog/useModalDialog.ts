// A dialog shown as a modal when it mounts, with the focus on its first control or on `first`, and
// given back to its opener after. It is the one way that a modal `<dialog>` opens, in both shells: a
// lint rule refuses `showModal()` elsewhere (#305). In the touch shell, back cancels it as Escape
// does (#220). A dialog of a panel that is behind another tab opens once the panel is in sight, and
// one whose panel goes behind another tab opens again when the panel comes back (#573): off the page
// the browser refuses to open it, and an open one is modal no more.

import { useEffect, useRef, type RefObject } from 'react';

import { useDialogBackLayer } from '../shells/backLayers.tsx';
import { useInSight } from '../shells/inSight.tsx';

export function useModalDialog(
  dialog: RefObject<HTMLDialogElement | null>,
  first?: RefObject<HTMLElement | null>,
): void {
  useDialogBackLayer(dialog);
  const inSight = useInSight();
  const inSightNow = useRef(inSight);
  inSightNow.current = inSight;
  /** What had the focus when the dialog opened, the first time when it opens again. */
  const opener = useRef<Element | null>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element === null || !inSight) {
      return;
    }
    opener.current ??= document.activeElement;
    if (!element.open) {
      if (typeof element.showModal === 'function') {
        element.showModal();
      } else {
        element.setAttribute('open', '');
      }
    }
    first?.current?.focus();
    return () => {
      if (!inSightNow.current) {
        // Out of sight with its panel, and not closed: the focus stays where the user went.
        element.close();
      } else if (opener.current instanceof HTMLElement) {
        opener.current.focus();
      }
    };
  }, [dialog, first, inSight]);
}
