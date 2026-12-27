// A dialog shown as a modal when it mounts, with the focus on its first control or on `first`, and
// given back to its opener after. It is the one way that a modal `<dialog>` opens, in both shells: a
// lint rule refuses `showModal()` elsewhere (#305). In the touch shell, back cancels it as Escape
// does (#220).
//
// The component alone ends its dialog, by unmounting it: its `onCancel` prevents every `cancel` and
// ends the dialog, or lets it wait, as one that saves does. A browser honours that only a few times
// between two actions of the user: in Chromium the second or third Escape in a row, or back on an
// Android phone, sends a `cancel` that cannot be prevented, and closes the dialog. So that no dialog
// goes while its component is there (#595):
// - Escape does not get to the browser: a dialog that takes the key itself prevents it, and any other
//   Escape, such as one while no control has the focus, becomes a `cancel` that can be prevented;
// - a dialog that the browser closes all the same is shown again at once, with its fields as they
//   were and the focus where it was, so that what it waits for is still told.

import { useEffect, type RefObject } from 'react';

import { useDialogBackLayer } from '../shells/backLayers.tsx';

/** A modal dialog whose component is there, and what shows it, also when the browser closed it. */
interface Shown {
  readonly element: HTMLDialogElement;
  readonly show: () => void;
}

/** The modal dialogs of the page in the order that they opened in: the last one is on top. */
const dialogs: Shown[] = [];

/** Those that are in the page: React tells a component that it has gone after taking it out. */
function inPage(): Shown[] {
  return dialogs.filter(({ element }) => element.isConnected);
}

/** A `cancel` that the component can prevent, as the browser's first ones are. */
function askToCancel(element: HTMLDialogElement): void {
  element.dispatchEvent(new Event('cancel', { cancelable: true }));
}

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
    let focused: HTMLElement | undefined;
    /** Whether the `cancel` before a `close` was answered, so that the `close` asks nothing more. */
    let answered = false;
    const shown: Shown = {
      element,
      show() {
        const before = focused;
        if (!element.open) {
          if (typeof element.showModal === 'function') {
            element.showModal();
          } else {
            element.setAttribute('open', '');
          }
        }
        first?.current?.focus();
        // Without effect on a control that can no longer take it, such as a button disabled since.
        before?.focus();
      },
    };
    const onFocus = ({ target }: FocusEvent) => {
      if (target instanceof HTMLElement) {
        focused = target;
      }
    };
    const onCancel = (event: Event) => {
      // Not the `cancel` of a file input in the dialog, or of a dialog within it.
      if (event.target !== element) {
        return;
      }
      answered = !event.cancelable;
      if (inPage().at(-1) !== shown) {
        // Chromium cancels and closes the dialog under one that it closed and that was shown again
        // in the same go. What the user asks is for the dialog on top alone.
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    const onClose = () => {
      const asked = answered;
      answered = false;
      // With those under it that the browser closed too, in their order, so that it is on top again.
      for (const each of inPage()) {
        if (!each.element.open) {
          each.show();
        }
      }
      if (!asked) {
        askToCancel(element);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && inPage().at(-1) === shown) {
        event.preventDefault();
        askToCancel(element);
      }
    };
    element.addEventListener('focusin', onFocus);
    // Before React's own listener, which calls the component's `onCancel`.
    element.addEventListener('cancel', onCancel, true);
    element.addEventListener('close', onClose);
    // After React's own, so that the keys that a dialog takes itself do not come here.
    document.addEventListener('keydown', onKeyDown);
    dialogs.push(shown);
    shown.show();
    return () => {
      element.removeEventListener('focusin', onFocus);
      element.removeEventListener('cancel', onCancel, true);
      element.removeEventListener('close', onClose);
      document.removeEventListener('keydown', onKeyDown);
      dialogs.splice(dialogs.indexOf(shown), 1);
      if (opener instanceof HTMLElement) {
        opener.focus();
      }
    };
  }, [dialog, first]);
}
