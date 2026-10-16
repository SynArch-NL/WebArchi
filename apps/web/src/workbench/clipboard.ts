// WebArchi's clipboard of copied components (Archi: LocalClipboard with a CopySnapshot): the
// snapshot that the app-api answers for a copy, with the offset of its last paste, which every
// paste without a point pressed moves by another 10. It is kept in the browser's storage, so that
// another tab, with another model, can paste it: one clipboard for the browser, as Archi has one
// for its application. A cut in the model tree replaces it, and a copy replaces a cut in the tree
// (TreeClipboardProvider), as Archi's one clipboard holds either.
//
// Deviation from Archi (refinement of iteration 14): Archi's clipboard is lost when anything else
// is copied to the system's clipboard; this one lasts until the next copy or cut in WebArchi.

import type { CopySnapshot } from '@webarchi/app-api-client';
import { useSyncExternalStore } from 'react';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** A copy of components, with the offset of its last paste: 0, 0 before the first. */
export interface HeldCopy {
  readonly snapshot: CopySnapshot;
  readonly offset: Point;
  /**
   * The mark of the copy, the same for every paste of it: another tab's copy has another one (a
   * copy kept before marks has none).
   */
  readonly copy?: string;
}

/** A new mark of a copy, unique enough between the tabs of a browser. */
const newMark = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

const KEY = 'webarchi.clipboard';
const listeners = new Set<() => void>();

function stored(): HeldCopy | undefined {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw === null ? undefined : (JSON.parse(raw) as HeldCopy);
  } catch {
    return undefined;
  }
}

let held: HeldCopy | undefined = typeof window === 'undefined' ? undefined : stored();

function hold(value: HeldCopy | undefined): void {
  held = value;
  try {
    if (value === undefined) {
      window.localStorage.removeItem(KEY);
    } else {
      window.localStorage.setItem(KEY, JSON.stringify(value));
    }
  } catch {
    // A copy too large for the storage, or storage that is blocked: this tab keeps it, and the
    // other tabs no longer find the copy before it there.
    try {
      window.localStorage.removeItem(KEY);
    } catch {
      // Blocked storage holds nothing.
    }
  }
  for (const listener of listeners) {
    listener();
  }
}

/**
 * The number of the last copy or clearing, here or in another tab: a copy whose read answers after
 * a later one began, or after the clipboard was emptied, is not kept.
 */
let turn = 0;

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === KEY || event.key === null) {
      const before = held;
      held = stored();
      // A copy or a clearing in another tab replaces a copy that is still being read here; a paste
      // there, which only moves the offset of the same copy, does not.
      if (held?.copy !== before?.copy) {
        turn += 1;
      }
      for (const listener of listeners) {
        listener();
      }
    }
  });
}

/** Keeps a new copy, replacing what the clipboard held (CopyAction). */
export function holdCopy(snapshot: CopySnapshot): void {
  turn += 1;
  hold({ snapshot, offset: { x: 0, y: 0 }, copy: newMark() });
}

/** The copy being read, which a paste waits for: Archi's copy is done before a paste can start. */
let copying: Promise<unknown> = Promise.resolve();

/** Keeps the copy that the app-api reads, once it is read; a paste meanwhile waits for it. */
export function holdCopyOf(reading: Promise<CopySnapshot>): Promise<void> {
  turn += 1;
  const mine = turn;
  const done = reading.then((snapshot) => {
    if (mine === turn) {
      holdCopy(snapshot);
    }
  });
  copying = done.catch(() => undefined);
  return done;
}

/** Waits for a copy being read, if any. */
export function whenCopied(): Promise<void> {
  return copying.then(() => undefined);
}

/** The offset of the last paste of the copy held, for the next one. */
export function setPasteOffset(offset: Point): void {
  if (held !== undefined) {
    hold({ ...held, offset });
  }
}

/** Empties the clipboard of copied components, as a cut in the tree does. */
export function clearCopy(): void {
  turn += 1;
  if (held !== undefined) {
    hold(undefined);
  }
}

/** The copy that the clipboard holds now. */
export function heldCopy(): HeldCopy | undefined {
  return held;
}

/** Calls `listener` whenever the clipboard of copied components changes, in this tab or another. */
export function onCopyChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The copy that the clipboard holds, for a component that shows whether Paste can paste. */
export function useHeldCopy(): HeldCopy | undefined {
  return useSyncExternalStore(onCopyChange, heldCopy, () => undefined);
}
