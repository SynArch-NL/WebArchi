// Copy, Cut, Paste, and Paste Special of a view (Archi: CopyAction, CutAction, PasteAction, and
// PasteSpecialAction of diagram/actions, with CopySnapshot), on the rules of core
// (copy-snapshot.ts) and a clipboard that holds a copy. The app-api reads the snapshot of a copy
// and pastes it with one operation; this decides what the view asks it for. The clipboard itself,
// and the answer that Paste Special keeps, are the shell's.

import type { CopySnapshot, Operation } from '@webarchi/app-api-client';
import {
  canCopy,
  canPaste,
  nextPasteOffset,
  type AnyDiagramModel,
  type CopySnapshot as CoreSnapshot,
  type PasteSpecialBehaviour,
} from '@webarchi/core';
import type { Point } from '@webarchi/notation';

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

/** Whether the selection of a view can be copied or cut: it holds an object (CopyAction). */
export function canCopySelection(view: unknown, selected: readonly string[]): boolean {
  return view !== undefined && canCopy(view as AnyDiagramModel, selected);
}

const asCore = (snapshot: CopySnapshot) => snapshot as unknown as CoreSnapshot;

/**
 * Whether a view can take the copy held (PasteAction.calculateEnabled, canPasteToDiagram): a view
 * of the class copied from, and a top-level object it can take. A view reference counts only
 * within its model and not in the view that it refers to, as the app-api pastes it; the app-api
 * also leaves out one whose view is gone.
 */
export function canPasteInto(
  held: HeldCopy | undefined,
  view: { readonly eClass?: unknown; readonly id?: unknown } | undefined,
  modelId: string,
): boolean {
  return (
    held !== undefined &&
    view !== undefined &&
    canPaste(asCore(held.snapshot), {
      viewClass: String(view.eClass),
      hasView: (id) => held.snapshot.model === modelId && id !== view.id,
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
