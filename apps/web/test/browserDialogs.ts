// Modal dialogs as the browsers open them (#573). A dialog that is not on the page cannot open, nor can
// one that has the attribute `open` already, and both are an error; happy-dom opens either. A dialog that
// leaves the page is modal no more and keeps the attribute, in happy-dom too, so that it is a modal one
// again only when it is opened once more: that is what a test counts.

import { beforeEach, vi } from 'vitest';

/** Opens the dialogs of the tests of the calling file so, and tells how many the test has opened, and which. */
export function useBrowserDialogs(): {
  readonly opened: () => number;
  /** The names of those that it opened, in that order: the last one is on top. */
  readonly names: () => (string | null)[];
} {
  let opened: HTMLDialogElement[] = [];
  beforeEach(() => {
    opened = [];
    const showModal = vi
      .spyOn(HTMLDialogElement.prototype, 'showModal')
      .mockImplementation(function (this: HTMLDialogElement) {
        if (!this.isConnected || this.hasAttribute('open')) {
          throw new DOMException('The dialog cannot open.', 'InvalidStateError');
        }
        opened.push(this);
        this.setAttribute('open', '');
      });
    return () => {
      showModal.mockRestore();
    };
  });
  return {
    opened: () => opened.length,
    names: () => opened.map((dialog) => dialog.getAttribute('aria-label')),
  };
}
