// The answer that Paste Special chose last, kept per browser for the next time: a reference at
// first (Archi's default, PasteSpecialAction).

import type { PasteSpecialBehaviour } from '@webarchi/core';

import { readStored, writeStored } from '../browserStorage.ts';

/** The answer that Paste Special chose last, a reference at first (Archi's default). */
export function lastPasteSpecial(): PasteSpecialBehaviour {
  return readStored('pasteSpecial') === 'duplicate' ? 'duplicate' : 'reference';
}

/** Keeps the answer of Paste Special for the next time. */
export function rememberPasteSpecial(choice: PasteSpecialBehaviour): void {
  // When the choice is not kept, the next Paste Special offers a reference again.
  writeStored('pasteSpecial', choice);
}
