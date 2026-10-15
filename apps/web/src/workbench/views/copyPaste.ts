// Copy, Cut, Paste, and Paste Special of a view (Archi: CopyAction, CutAction, PasteAction, and
// PasteSpecialAction of diagram/actions, with CopySnapshot), on the rules of core
// (copy-snapshot.ts) and the clipboard of clipboard.ts. The app-api reads the snapshot of a copy and
// pastes it with one operation; this decides what the view asks it for.

import type { CopySnapshot, Operation } from '@webarchi/app-api-client';
import {
  canCopy,
  canPaste,
  nextPasteOffset,
  type AnyDiagramModel,
  type CopySnapshot as CoreSnapshot,
  type PasteSpecialBehaviour,
} from '@webarchi/core';

import type { HeldCopy, Point } from '../clipboard.ts';

/** Whether the selection of a view can be copied or cut: it holds an object (CopyAction). */
export function canCopySelection(view: unknown, selected: readonly string[]): boolean {
  return view !== undefined && canCopy(view as AnyDiagramModel, selected);
}

const asCore = (snapshot: CopySnapshot) => snapshot as unknown as CoreSnapshot;

/**
 * Whether a view can take the copy held (PasteAction.calculateEnabled, canPasteToDiagram): a view
 * of the class copied from, and a component it can take. A view reference counts only within its
 * model; the app-api leaves out one whose view is gone.
 */
export function canPasteInto(
  held: HeldCopy | undefined,
  view: { readonly eClass?: unknown } | undefined,
  modelId: string,
): boolean {
  return (
    held !== undefined &&
    view !== undefined &&
    canPaste(asCore(held.snapshot), {
      viewClass: String(view.eClass),
      hasView: () => held.snapshot.model === modelId,
    })
  );
}

/**
 * The paste of the copy held into a view, with its offset (calculateXYOffset): the top left of the
 * copy at the point pressed in the view since the last copy or paste, or another 10 past the
 * offset of the last paste.
 */
export function pasteOf(
  held: HeldCopy,
  viewId: string,
  pressed: Point | undefined,
  special?: PasteSpecialBehaviour,
): { readonly operation: Operation; readonly offset: Point } {
  const offset = nextPasteOffset(held.offset, asCore(held.snapshot), pressed);
  return {
    operation: {
      type: 'paste',
      view: viewId,
      snapshot: held.snapshot,
      offset: { x: Math.round(offset.x), y: Math.round(offset.y) },
      ...(special === undefined ? {} : { special }),
    },
    offset,
  };
}

/**
 * What Cut deletes after the copy (CutAction): the selected objects, with what is nested in or
 * attached to them, not a selected connection between objects that stay.
 */
export function cutTargets(
  selected: readonly string[],
  isObject: (id: string) => boolean,
): readonly string[] {
  return selected.filter(isObject);
}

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
