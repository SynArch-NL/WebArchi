// Moving in the model tree, as Archi's tree moves by dragging and by Cut and Paste
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/views/tree/
// TreeModelViewerDragDropHandler.java, actions/CutAction.java, actions/PasteAction.java):
// - a selection with the model or a top-level folder cannot be dragged (`isValidTreeSelection`);
// - it drops on a folder only, never between items (`getTargetParent`);
// - every object stays within its top-level folder (`hasCommonAncestorFolder`), and a folder
//   never goes into itself or a folder below it (`canDropObject`);
// - an object that is in the folder already stays where it is;
// - "Move Element", "Move Folder", or for several "Move Elements".
// These rules give the feedback of the drag; the app-api checks them again for the move.
// The same drag carries the objects to an open view as well (ArchimateDiagramTransferDropTargetListener):
// the browser's drag data holds them under the app's own type, and the view editor adds them
// (`tree-drop.ts` of `@webarchi/editing`).

import type { DragTarget, ItemInstance } from '@headless-tree/core';
import { useQueryClient } from '@tanstack/react-query';
import { TREE_DRAG_FORMAT, type DraggedObjects } from '@webarchi/editing';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';

import { useEditing } from '../../editing/EditingContext.tsx';
import { readExpected } from '../../editing/operations.ts';
import { clearCopy, heldCopy, onCopyChange } from '../clipboard.ts';
import { useWorkbench } from '../WorkbenchContext.tsx';
import { MODEL_ITEM, ROOT_ITEM, type TreeItem } from './items.ts';

/** An item of the tree where it is: its data, and the folders above it, top-level first. */
export interface Placed {
  readonly item: TreeItem;
  /** The folders above the item, from the top-level folder down to its own folder. */
  readonly ancestors: readonly string[];
}

/** An item of the tree with the folders above it, as the tree holds it now. */
export function placedOf(item: ItemInstance<TreeItem>): Placed {
  const ancestors: string[] = [];
  for (
    let parent = item.getParent();
    parent !== undefined && parent.getId() !== MODEL_ITEM && parent.getId() !== ROOT_ITEM;
    parent = parent.getParent()
  ) {
    ancestors.unshift(parent.getId());
  }
  return { item: item.getItemData(), ancestors };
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

/**
 * Moves objects into a folder as one edit, with the versions they have when the move starts. The
 * objects in the folder already stay where they are; with none left, nothing happens.
 */
export function useMove() {
  const { t } = useTranslation();
  const { modelId } = useWorkbench();
  const client = useQueryClient();
  const { run, report } = useEditing();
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
      readExpected(
        modelId,
        client,
        moving.map((placed) => placed.item),
      ).then(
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

/** What a drag of these items carries to a view: the concepts and views of the model. */
export function draggedData(modelId: string, items: readonly TreeItem[]): DraggedObjects {
  return {
    modelId,
    items: items.flatMap((item) =>
      item.kind === 'element' ||
      item.kind === 'relationship' ||
      item.kind === 'view' ||
      item.kind === 'folder'
        ? [{ id: item.id, kind: item.kind, type: item.type }]
        : [],
    ),
  };
}

/**
 * Archi's drag in the tree (TreeModelViewerDragDropHandler), for headless-tree's drag and drop:
 * no reordering, a drop on a folder only, and the move of the dragged objects, after which the
 * folder is open so that they stay in sight and selected. The drag also carries the objects to a
 * view, as a move or, with Ctrl, a copy (which adds no connections there).
 */
export function useTreeDrag(move: ReturnType<typeof useMove>) {
  const { modelId } = useWorkbench();
  return useMemo(
    () => ({
      canReorder: false,
      createForeignDragObject: (items: ItemInstance<TreeItem>[]) => ({
        format: TREE_DRAG_FORMAT,
        data: JSON.stringify(
          draggedData(
            modelId,
            items.map((item) => item.getItemData()),
          ),
        ),
        effectAllowed: 'copyMove' as const,
      }),
      canDrag: (items: ItemInstance<TreeItem>[]) => canDrag(items.map(placedOf)),
      canDrop: (items: ItemInstance<TreeItem>[], target: DragTarget<TreeItem>) =>
        canDropOn(items.map(placedOf), placedOf(target.item)),
      onDrop: (items: ItemInstance<TreeItem>[], target: DragTarget<TreeItem>) => {
        target.item.expand();
        move(items.map(placedOf), placedOf(target.item));
      },
    }),
    [move, modelId],
  );
}

/** What Cut keeps for Paste (TreeModelCutAndPaste): the objects, where they were. */
export interface TreeClipboard {
  readonly items: readonly Placed[];
  readonly set: (items: readonly Placed[]) => void;
}

const ClipboardContext = createContext<TreeClipboard | undefined>(undefined);

/**
 * One clipboard for the whole tree and the filtered tree, as Archi has one. It is one with the
 * copies of views (clipboard.ts): a copy in a view replaces a cut, and a cut a copy.
 */
export function TreeClipboardProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<readonly Placed[]>([]);
  useEffect(
    () =>
      onCopyChange(() => {
        if (heldCopy() !== undefined) {
          setItems([]);
        }
      }),
    [],
  );
  const set = useCallback((next: readonly Placed[]) => {
    if (next.length > 0) {
      clearCopy();
    }
    setItems(next);
  }, []);
  const value = useMemo(() => ({ items, set }), [items, set]);
  return <ClipboardContext.Provider value={value}>{children}</ClipboardContext.Provider>;
}

/** The clipboard of the tree; a tree on its own keeps its own. */
export function useTreeClipboard(): TreeClipboard {
  const shared = useContext(ClipboardContext);
  const [items, set] = useState<readonly Placed[]>([]);
  const own = useMemo(() => ({ items, set }), [items]);
  return shared ?? own;
}

/** The objects of the clipboard that can go into a folder now (PasteAction.isAllowedToPaste). */
export function pasteable(clipboard: readonly Placed[], folder: Placed): Placed[] {
  return clipboard.filter(
    (placed) => canGoInto(placed, folder) && parentOf(placed) !== folder.item.id,
  );
}
