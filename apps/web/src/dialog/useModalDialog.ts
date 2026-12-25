// A dialog shown as a modal when it mounts, with the focus on its first control or on `first`, and
// given back to its opener after. It is the one way that a modal `<dialog>` opens, in both shells: a
// lint rule refuses `showModal()` elsewhere (#305). In the touch shell, back cancels it as Escape
// does (#220).

import { useEffect, type RefObject } from 'react';

import { useDialogBackLayer } from '../shells/backLayers.tsx';

export function useModalDialog(
  dialog: RefObject<HTMLDialogElement | null>,
  first?: RefObject<HTMLElement | null>,
): void {
  useDialogBackLayer(dialog);
  useEffect(() => {
    const element = dialog.current;
    if (element === null) {
      return;
    }
    const opener = document.activeElement;
    if (!element.open) {
      if (typeof element.showModal === 'function') {
        element.showModal();
      } else {
        element.setAttribute('open', '');
      }
    }
    first?.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) {
        opener.focus();
      }
    };
  }, [dialog, first]);
}
