// The keys of an input method, such as for Japanese or Chinese, or of a dead key (#621). While it
// composes, Enter accepts what is composed, Escape drops it, and the arrows and Tab go through what it
// offers. The browser tells the page of such a key all the same, where Enter would apply half a name and
// Escape would give it up. The key is the input method's: it ends or changes the composition alone.
//
// So no control gets such a key, in either shell: one listener stops it before all of them. A control
// tests `event.key` as if there were no input method, and a new one has nothing to remember. That is why
// no lint rule keeps the test of Enter and Escape in one place. It also holds for the controls that
// are not ours: React Aria's search field and its sheets go by `isComposing`, which does not tell every
// such key (below).
//
// The listener is on the document and in the capture phase, before those of React and those on the
// elements. Another one in that phase, on the document or the window, still hears the key. Those only
// note that the user typed, or which modifier is held; one that acts on a key does not belong there.
// What the browser itself does with the key is not prevented, but for the keys of `CHROMIUM_ANSWERS`.

/**
 * The key code of a key that an input method took, whichever key it is. It alone tells one:
 * - Safari sends the key just after the end of the composition, so that `isComposing` is false. WebKit
 *   turned the other order on in April 2026 (its bug 311717) and off again in June (317127);
 * - a key within a composition can be one that was not taken, and the browser acts on it as on any
 *   other. The keyboard of a phone can compose every word that is typed, and its Done then comes while
 *   one is under way.
 */
const TAKEN = 229;

/**
 * What Chromium does itself with a key in a field of these types, by the key's name, also when an input
 * method took it: it empties a search field, and steps a number. It leaves such a key alone in the other
 * fields that take text; a slider or a button still answers it, but an input method composes nothing there.
 */
const CHROMIUM_ANSWERS: Readonly<Record<string, readonly string[]>> = {
  search: ['Escape'],
  number: ['ArrowUp', 'ArrowDown'],
};

function stopTaken(event: KeyboardEvent): void {
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- nothing else tells it
  if (event.keyCode !== TAKEN) {
    return;
  }
  event.stopPropagation();
  const { target } = event;
  if (
    target instanceof HTMLInputElement &&
    CHROMIUM_ANSWERS[target.type]?.includes(event.key) === true
  ) {
    event.preventDefault();
  }
}

/** Keeps the keys of an input method from every control of the page, for as long as the page is there. */
export function leaveKeysToInputMethod(): void {
  document.addEventListener('keydown', stopTaken, true);
}
