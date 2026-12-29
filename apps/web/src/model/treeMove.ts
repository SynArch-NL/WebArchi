// Moving in the model tree, as Archi's tree moves by dragging and by Cut and Paste
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/views/tree/
// TreeModelViewerDragDropHandler.java, actions/CutAction.java, actions/PasteAction.java), for both
// shells (ADR-0020):
// - a selection with the model or a top-level folder cannot be dragged (`isValidTreeSelection`);
// - it drops on a folder only, never between items (`getTargetParent`);
// - every object stays within its top-level folder (`hasCommonAncestorFolder`), and a folder
//   never goes into itself or a folder below it (`canDropObject`);
// - an object that is in the folder already stays where it is;
// - "Move Element", "Move Folder", or for several "Move Elements".
// These rules give the feedback of the drag; the app-api checks them again for the move.

import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

import { useEditingActions } from '../editing/EditingContext.tsx';
import { readExpected } from '../editing/operations.ts';
import { forAnEdit } from '../session/session.ts';
import type { TreeItem } from './treeItems.ts';

/** An item of the tree where it is: its data, and the folders above it, top-level first. */
export interface Placed {
  readonly item: TreeItem;
  /** The folders above the item, from the top-level folder down to its own folder. */
  readonly ancestors: readonly string[];
}

/** The folder that holds an item, if any. */
export const parentOf = (placed: Placed): string | undefined => placed.ancestors.at(-1);

/** The top-level folder of an item: the first folder above it, or a top-level folder itself. */
function topOf(placed: Placed): string {
  return placed.ancestors[0] ?? placed.item.id;
}

/** Whether an item can move: a concept, a view, or a user folder (CutAction, the drag). */
export function canMove(item: TreeItem): boolean {
  switch (item.kind) {
    case 'element':
    case 'relationship':
    case 'view':
      return true;
    case 'folder':
      return item.folderType === 'user';
    default:
      return false;
  }
}

/** Whether a selection can be dragged (`isValidTreeSelection`): not empty, every item movable. */
export function canDrag(selection: readonly Placed[]): boolean {
  return selection.length > 0 && selection.every((placed) => canMove(placed.item));
}

/**
 * Whether an object can go into a folder: within the same top-level folder, and a folder not into
 * itself or a folder below it (`hasCommonAncestorFolder`, `canDropObject`, `isAllowedToPaste`).
 */
export function canGoInto(object: Placed, folder: Placed): boolean {
  if (folder.item.kind !== 'folder' || !canMove(object.item)) {
    return false;
  }
  if (topOf(object) !== topOf(folder)) {
    return false;
  }
  return (
    object.item.kind !== 'folder' ||
    (folder.item.id !== object.item.id && !folder.ancestors.includes(object.item.id))
  );
}

/** Whether a dragged selection can drop on an item: a folder that takes every object. */
export function canDropOn(selection: readonly Placed[], target: Placed): boolean {
  return canDrag(selection) && selection.every((placed) => canGoInto(placed, target));
}

/** What `useMove` moves in, as the shell gives it. */
export interface MoveInput {
  readonly modelId: string;
}

/**
 * Moves objects into a folder as one edit, with the versions they have when the move starts. The
 * objects in the folder already stay where they are; with none left, nothing happens.
 */
export function useMove(input: MoveInput) {
  const { t } = useTranslation();
  const { modelId } = input;
  const client = useQueryClient();
  const { run, report } = useEditingActions();
  return useCallback(
    (objects: readonly Placed[], folder: Placed) => {
      const moving = objects.filter(
        (placed) => canGoInto(placed, folder) && parentOf(placed) !== folder.item.id,
      );
      const [only] = moving;
      if (only === undefined) {
        return;
      }
      const label =
        moving.length > 1
          ? t('editing.labels.moveElements')
          : only.item.kind === 'folder'
            ? t('editing.labels.moveFolder')
            : t('editing.labels.move');
      const items = moving.map((placed) => placed.item);
      forAnEdit(client, readExpected(modelId, client, items)).then(
        (expected) => {
          void run(label, {
            type: 'move',
            moves: expected.map(({ target, expected: version }) => ({
              target: target as Extract<typeof target, { id: string }>,
              expected: version,
              folder: folder.item.id,
            })),
          });
        },
        (error: unknown) => {
          report(label, error);
        },
      );
    },
    [t, modelId, client, run, report],
  );
}

/** The objects of the clipboard that can go into a folder now (PasteAction.isAllowedToPaste). */
export function pasteable(clipboard: readonly Placed[], folder: Placed): Placed[] {
  return clipboard.filter(
    (placed) => canGoInto(placed, folder) && parentOf(placed) !== folder.item.id,
  );
}
