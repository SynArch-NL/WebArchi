// The web's moves of the focus that wait (#262), in both shells: the details sheet's head after
// `Details` (a frame later, as the bar that held the focus gives way), the add picker's search
// field after a choice of layer, Find/Replace's find field after its find or replacement, the name
// of a new property once its row is read after the write, and a field that takes the focus when it
// shows after reads. Meanwhile the user, or a test, may have moved the focus on, such as into a
// field to type in. A move that took it from there would take the typing's end with it: the field's
// blur would apply the typing, and an Enter meant for the field would press what took the focus,
// as the sheet's head, which then folded the sheet.

/** The elements that take typing. */
const FIELD = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** Whether an element takes typing: an input, a text area, a choice, or editable content. */
export const isField = (element: Element): boolean => element.matches(FIELD);

/**
 * Whether a field is disabled, as the classic panel's are once the user may only read (ADR-0016). The
 * browser reports a change of the field that it takes the focus from then, which nobody entered: the
 * text stays in the field until the user goes to something else (#571).
 */
export const isDisabled = (field: Element): boolean =>
  field.matches(':disabled, fieldset[disabled] *');

/** Leaves the field that holds the focus, if one does, as a press elsewhere does: its text applies. */
export function leaveField(): void {
  const now = document.activeElement;
  if (now instanceof HTMLElement && isField(now)) {
    now.blur();
  }
}

/**
 * A press on a view gives it the focus, in both shells, so that the keys of the view work after it,
 * also the space bar (#686); the diagram keeps the browser from doing so itself. A field that had the
 * focus loses it, so that its text applies (#663). The view gets no ring by it (`markPressedFocus`),
 * and one that it had goes.
 */
export function focusPressed(view: HTMLElement): void {
  view.dataset.focusFromPress = '';
  view.focus({ preventScroll: true });
}

/**
 * The ring around a view is for whoever moves the focus by the keys. Browsers show one as well for a
 * focus that the page gives after a press: at a press on the view, and when a menu, a question, or a
 * picker that a press opened gives the focus back. So a view that gets the focus, in whatever way, is
 * marked for its style (`data-focus-from-press`) when the last thing that the user did was a press and
 * not a key, until the focus goes elsewhere. Typing in a field is no such key, also by the keyboard on the
 * screen, such as in a label that a double tap opened; Tab is one there too. A window that loses the focus
 * leaves it at the view, and so leaves the mark.
 *
 * It listens until what it answers is called.
 */
export function markPressedFocus(view: HTMLElement): () => void {
  const listening = new AbortController();
  const { signal } = listening;
  let pressedLast = false;
  const pressed = () => {
    pressedLast = true;
  };
  const keyed = ({ key, target }: KeyboardEvent) => {
    if (key === 'Tab' || !(target instanceof Element && isField(target))) {
      pressedLast = false;
    }
  };
  const got = () => {
    if (pressedLast) {
      view.dataset.focusFromPress = '';
    }
  };
  const lost = () => {
    if (document.activeElement !== view) {
      delete view.dataset.focusFromPress;
    }
  };
  // Before anything on the page answers the press or the key, which may move the focus.
  window.addEventListener('pointerdown', pressed, { capture: true, signal });
  window.addEventListener('keydown', keyed, { capture: true, signal });
  view.addEventListener('focus', got, { signal });
  view.addEventListener('blur', lost, { signal });
  return () => {
    listening.abort();
  };
}

/** What holds the focus now, to tell later whether it moved since. */
export const focusNow = (): Element | null => document.activeElement;

/**
 * Whether a move of the focus that waited since `from` held it may take place now: when the focus
 * is still at `from` or has fallen to the page's body, or when `from` has left the page, as a bar
 * or a menu that gives way does, and the focus is in no field, such as on the element that a
 * closed menu gave it back to. Any other place of the focus is the user's, who moved it on.
 */
export function focusIsFree(from: Element | null): boolean {
  const now = document.activeElement;
  if (now === null || now === document.body || now === from) {
    return true;
  }
  return !(from?.isConnected ?? false) && !isField(now);
}
