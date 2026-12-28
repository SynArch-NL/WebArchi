// Moving in the model tree, as Archi's tree moves by dragging and by Cut and Paste
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/views/tree/
// TreeModelViewerDragDropHandler.java, actions/CutAction.java, actions/PasteAction.java), with
// the rules and the move that both shells share (model/treeMove.ts) on headless-tree's drag and
// drop, and the clipboard of Cut and Paste.
// The same drag carries the objects to an open view as well (ArchimateDiagramTransferDropTargetListener):
// the browser's drag data holds them under the app's own type, and the view editor adds them
// (`tree-drop.ts` of `@webarchi/editing`).

import type { DragTarget, ItemInstance } from '@headless-tree/core';
import { TREE_DRAG_FORMAT, treeDragModelFormat, type DraggedObjects } from '@webarchi/editing';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { useKept } from '../../KeptContent.tsx';
import { MODEL_ITEM, ROOT_ITEM, type TreeItem } from '../../model/treeItems.ts';
import { canDrag, canDropOn, type Placed, type useMove } from '../../model/treeMove.ts';
import { clearCopy, heldCopy, onCopyChange } from '../../views/clipboard.ts';
import { useWorkbench } from '../WorkbenchContext.tsx';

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
 * Names the model of a drag that the tree started, beside its objects, for a target that reads the
 * drag's types only, as a view does while the drag is over it (#414). headless-tree puts the objects
 * in one type at the start of the drag; this runs after it, on the element around the rows, and adds
 * nothing to a drag that the tree cancelled or that carries no objects.
 */
export function nameModelOfDrag(dataTransfer: DataTransfer | null, modelId: string) {
  if (dataTransfer?.types.includes(TREE_DRAG_FORMAT) === true) {
    dataTransfer.setData(treeDragModelFormat(modelId), modelId);
  }
}

/**
 * Archi's drag in the tree (TreeModelViewerDragDropHandler), for headless-tree's drag and drop:
 * no reordering, a drop on a folder only, and the move of the dragged objects, after which the
 * folder is open so that they stay in sight and selected. The drag also carries the objects to a
 * view, as a move or, with Ctrl, a copy (which adds no connections there). A user who may not
 * edit the model, by the app-api's `access` answer, starts no drag and drops nothing (#357): a
 * drag can only move in the tree or add to a view of the same model, and both are edits. Nor does
 * anyone while the tree could not be read again (`KeptContent.tsx`, #596).
 *
 * The tree takes no drag that did not start in it, as it drops none (headless-tree's default
 * `canDropForeignDragObject`). headless-tree's default for the drag over a row takes any such
 * drag, in a reader's tree too: it shows the folder as the drop's target and opens it when the
 * drag rests on it (`openOnDropDelay`), for a drop that does nothing (#428).
 */
export function useTreeDrag(move: ReturnType<typeof useMove>) {
  const { modelId, canEdit: mayEdit } = useWorkbench();
  const canEdit = !useKept() && mayEdit;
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
      canDragForeignDragObjectOver: () => false,
      canDrag: (items: ItemInstance<TreeItem>[]) => canEdit && canDrag(items.map(placedOf)),
      canDrop: (items: ItemInstance<TreeItem>[], target: DragTarget<TreeItem>) =>
        canEdit && canDropOn(items.map(placedOf), placedOf(target.item)),
      onDrop: (items: ItemInstance<TreeItem>[], target: DragTarget<TreeItem>) => {
        target.item.expand();
        move(items.map(placedOf), placedOf(target.item));
      },
    }),
    [move, modelId, canEdit],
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
