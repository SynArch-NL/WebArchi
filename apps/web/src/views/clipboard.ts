// WebArchi's clipboard of copied components (Archi: LocalClipboard with a CopySnapshot): the
// snapshot that the app-api answers for a copy, with the offset of its last paste, which every
// paste without a point pressed moves by another 10. It is kept in the browser's storage, so that
// another tab, with another model, can paste it: one clipboard for the browser, as Archi has one
// for its application. A cut in the model tree replaces it, and a copy replaces a cut in the tree
// (TreeClipboardProvider), as Archi's one clipboard holds either.
//
// Deviation from Archi (refinement of iteration 14): Archi's clipboard is lost when anything else
// is copied to the system's clipboard; this one lasts until the next copy or cut in WebArchi, and
// no longer than the session of the user who copied (#301, ADR-0016): the copy is content of a
// model, which the browser's storage removes when a session ends (browserStorage.ts), and this
// page forgets it then, with a copy that is still being read.

import type { CopySnapshot } from '@webarchi/app-api-client';
import type { HeldCopy } from '@webarchi/editing';
import type { Point } from '@webarchi/notation';
import { useSyncExternalStore } from 'react';

import {
  forgetAtSessionEnd,
  onStoredChange,
  readStoredJson,
  removeStored,
  writeStoredJson,
} from '../browserStorage.ts';

/** A new mark of a copy, unique enough between the tabs of a browser. */
const newMark = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

const listeners = new Set<() => void>();

function stored(): HeldCopy | undefined {
  const value = readStoredJson('clipboard');
  return typeof value === 'object' && value !== null ? (value as HeldCopy) : undefined;
}

let held: HeldCopy | undefined = stored();

function hold(value: HeldCopy | undefined): void {
  held = value;
  if (value === undefined || !writeStoredJson('clipboard', value)) {
    // Nothing to keep; or a copy too large for the storage, or storage that is blocked: this tab
    // keeps it, and the other tabs no longer find the copy before it there.
    removeStored('clipboard');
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

/** A copy that a paste takes, with the offset of its last paste, which the paste moves. */
export interface CopyToPaste {
  readonly held: () => HeldCopy | undefined;
  readonly setOffset: (offset: Point) => void;
}

/** The copy that the clipboard holds, as it is when the paste takes it. */
const theHeldCopy: CopyToPaste = { held: heldCopy, setOffset: setPasteOffset };

/**
 * A copy that the clipboard does not keep, for the pastes that waited for it: one that a later copy or cut
 * replaced before it was read, or none, as the session ended meanwhile.
 */
function copyNotKept(copy: HeldCopy | undefined): CopyToPaste {
  let own = copy;
  return {
    held: () => own,
    setOffset: (offset) => {
      own = own && { ...own, offset };
    },
  };
}

/** A new copy, not pasted yet. */
const newCopy = (snapshot: CopySnapshot): HeldCopy => ({
  snapshot,
  offset: { x: 0, y: 0 },
  copy: newMark(),
});

/**
 * The copy made last, which a paste waits for: Archi's copy is done before a paste can start. It answers what
 * the paste takes, or nothing when the copy could not be read.
 */
let copying: Promise<CopyToPaste | undefined> = Promise.resolve(theHeldCopy);

/** A later copy or clearing: what was being read is not kept, and a paste from now on does not wait for it. */
function takeTurn(): number {
  turn += 1;
  copying = Promise.resolve(theHeldCopy);
  return turn;
}

onStoredChange('clipboard', () => {
  const before = held;
  held = stored();
  // A copy or a clearing in another tab replaces a copy that is still being read here; a paste
  // there, which only moves the offset of the same copy, does not.
  if (held?.copy !== before?.copy) {
    takeTurn();
  }
  for (const listener of listeners) {
    listener();
  }
});

/** Counts the ends of sessions: a copy that is read after one is not for a paste either. */
let sessionsEnded = 0;

// The end of a session, here or in another tab: the storage holds no copy any more, and a copy
// that is still being read is the user's who left.
forgetAtSessionEnd(() => {
  sessionsEnded += 1;
  takeTurn();
  held = stored();
  for (const listener of listeners) {
    listener();
  }
});

/** Keeps a new copy, replacing what the clipboard held (CopyAction). */
export function holdCopy(snapshot: CopySnapshot): void {
  takeTurn();
  hold(newCopy(snapshot));
}

/**
 * Keeps the copy that the app-api reads, once it is read; a paste meanwhile waits for it, and takes it also
 * when a later copy or cut replaced it. When it cannot be read, a paste is not made until the next copy or
 * cut: the copy held before is not what the user copied last (#574). This page holds that one, so that a
 * paste can say why it is not made; the browser's storage does not, so that another tab, or this one after a
 * reload, does not paste it either.
 */
export function holdCopyOf(reading: Promise<CopySnapshot>): Promise<void> {
  const mine = takeTurn();
  const session = sessionsEnded;
  const read = reading.then((snapshot) => {
    if (mine === turn) {
      holdCopy(snapshot);
      return theHeldCopy;
    }
    return copyNotKept(session === sessionsEnded ? newCopy(snapshot) : undefined);
  });
  copying = read.catch(() => {
    if (mine === turn) {
      removeStored('clipboard');
    }
    return undefined;
  });
  return read.then(() => undefined);
}

/**
 * Waits for the copy made last, if it is still being read, and answers what a paste takes, or nothing when
 * that copy could not be read.
 */
export function copyToPaste(): Promise<CopyToPaste | undefined> {
  return copying;
}

/** The offset of the last paste of the copy held, for the next one. */
export function setPasteOffset(offset: Point): void {
  if (held !== undefined) {
    hold({ ...held, offset });
  }
}

/** Empties the clipboard of copied components, as a cut in the tree does. */
export function clearCopy(): void {
  takeTurn();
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
