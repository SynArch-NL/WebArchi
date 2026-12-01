// The touch shell's moves of the focus that wait (#262): the details sheet's head after `Details`
// (a frame later, as the bar that held the focus gives way), the add picker's search field after a
// choice of layer, and the name of a new property once its row is read. Meanwhile the user, or a
// test, may have put the focus in a field to type in. A move that took it from there would take
// the typing's end with it: the field's blur would apply the typing, and an Enter meant for the
// field would press what took the focus, as the sheet's head, which then folded the sheet.

/** The elements that take typing, whose focus a waiting move leaves where it is. */
const FIELD = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** What holds the focus now, to tell later whether the user moved it since. */
export const focusNow = (): Element | null => document.activeElement;

/**
 * Whether a move of the focus that waited since `from` held it may take place now: unless the
 * focus has since gone into a field that takes typing, other than `from`. A focus that is where it
 * was, that fell to the page's body as what held it left, or that went to anything else, such as
 * the element that a closed menu gave it back to, is free.
 */
export function focusIsFree(from: Element | null): boolean {
  const now = document.activeElement;
  return now === null || now === from || now === document.body || !now.matches(FIELD);
}
