// The answer that Paste Special chose last, kept per browser for the next time: a reference at
// first (Archi's default, PasteSpecialAction).

import type { PasteSpecialBehaviour } from '@webarchi/core';

const SPECIAL_KEY = 'webarchi.pasteSpecial';

/** The answer that Paste Special chose last, a reference at first (Archi's default). */
export function lastPasteSpecial(): PasteSpecialBehaviour {
  try {
    return window.localStorage.getItem(SPECIAL_KEY) === 'duplicate' ? 'duplicate' : 'reference';
  } catch {
    return 'reference';
  }
}

/** Keeps the answer of Paste Special for the next time. */
export function rememberPasteSpecial(choice: PasteSpecialBehaviour): void {
  try {
    window.localStorage.setItem(SPECIAL_KEY, choice);
  } catch {
    // The choice is not kept: the next Paste Special offers a reference again.
  }
}
