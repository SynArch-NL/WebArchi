// A dialog shown as a modal when it mounts, with the focus on its first control or on `first`, and
// given back to its opener after. It is the one way that a modal `<dialog>` opens, in both shells: a
// lint rule refuses `showModal()` elsewhere (#305). In the touch shell, back cancels it as Escape
// does (#220).
//
// A dialog is modal only while it is on the page, and dockview takes a panel off the page when another
// tab comes in front of it, and for a moment when the panel is moved to another area (#573). Off the
// page the browser refuses to open a dialog, and it ends the modal state of an open one, of which only
// the attribute `open` is left. So a dialog of a panel behind another tab opens once the panel is in
// sight, one whose panel goes behind another tab opens again when the panel comes back, and one whose
// panel is moved opens again at its new place. The attribute is taken away and the dialog is not
// closed: that is no answer to it, and tells nobody of one by a `close`.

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
    const show = () => {
      if (!element.open) {
        if (typeof element.showModal === 'function') {
          element.showModal();
        } else {
          element.setAttribute('open', '');
        }
      }
      first?.current?.focus();
    };
    show();
    // A panel that is moved leaves the page and is back within one task, so it is in sight all along:
    // what tells is that the dialog came into the page again.
    const moves = new MutationObserver((changes) => {
      const cameBack = changes.some(({ addedNodes }) =>
        [...addedNodes].some((node) => node.contains(element)),
      );
      if (cameBack && element.isConnected) {
        element.removeAttribute('open');
        show();
      }
    });
    moves.observe(document, { childList: true, subtree: true });
    return () => {
      moves.disconnect();
      if (!inSightNow.current) {
        // Out of sight with its panel, and not ended: the focus stays where the user went.
        element.removeAttribute('open');
      } else if (opener.current instanceof HTMLElement) {
        opener.current.focus();
      }
    };
  }, [dialog, first, inSight]);
}
