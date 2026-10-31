// A dialog shown as a modal when it mounts, with the focus given back to its opener after; the
// dialogs of the access and the administration share it (ConfirmDialog keeps its own, older copy).

import { useEffect, type RefObject } from 'react';

export function useModalDialog(
  dialog: RefObject<HTMLDialogElement | null>,
  first?: RefObject<HTMLElement | null>,
): void {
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
