// The model tree, rebuilt after Archi's TreeModelViewer and TreeModelView
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/views/tree/):
// - the model at the top, then its folders and their contents in Archi's order, as the app-api
//   reads them; a folder is read when it opens;
// - the icon of each class (`ArchiLabelProvider.getImage`) and the text of `getText`, with a
//   concept that no view shows in italics (`getFont`, `HIGHLIGHT_UNUSED_ELEMENTS_IN_MODEL_TREE`
//   is on by default);
// - when the model opens, its Views folder is open and the model is selected
//   (`PROPERTY_MODEL_OPENED` in TreeModelView);
// - a click selects, Ctrl and Shift select several items, a double click or Enter opens or closes
//   a folder, and the arrow keys move the selection, as in a native tree (TreeRows.tsx);
// - an item revealed by another panel or by the search gets its folders opened, is selected, and
//   is scrolled to, as Archi's `setSelection(selection, true)`;
// - after an edit of the model, every folder read so far is read again: the open ones at once,
//   keeping their rows until every new answer is there and then taking them together, a closed
//   one when it opens again;
// - a later read that fails says nothing about the contents (#580): the rows stay, with the
//   selection and a name being typed, and the folder says beside its name that it could not be
//   read, until it is read again, when the model is (`useAnsweredAgain`) or when it opens again. Only
//   a folder that is gone (404) loses its rows;
// - the context menu and its actions (TreeRows.tsx, treeMenu.ts).

import {
  asyncDataLoaderFeature,
  expandAllFeature,
  hotkeysCoreFeature,
  dragAndDropFeature,
  selectionFeature,
  type AsyncDataLoaderDataRef,
} from '@headless-tree/core';
import { useTree } from '@headless-tree/react';
import { useQueryClient } from '@tanstack/react-query';
import { AppApiError } from '@webarchi/app-api-client';
import type { ReadKind } from '@webarchi/editing';
import { useEffect, useRef, useState } from 'react';

import { useAnsweredAgain } from '../../api/answeredAgain.ts';
import {
  folderQuery,
  FRESH_FOR_MS,
  messageOf,
  modelQuery,
  queryKeys,
  readQuery,
  readStartOf,
  treeQuery,
  useModel,
} from '../../api/queries.ts';
import { useEditingRevision } from '../../editing/EditingContext.tsx';
import { forgetCreated, wasCreated } from '../../model/newModel.ts';
import { useWorkbench } from '../WorkbenchContext.tsx';
import {
  isExpandable,
  LOADING_ITEM,
  MODEL_ITEM,
  modelItem,
  ROOT_ITEM,
  type TreeItem,
} from '../../model/treeItems.ts';
import { useMove } from '../../model/treeMove.ts';
import {
  archiKeys,
  archiPointer,
  TreeRows,
  useOpenItems,
  useReveal,
  useScrollToItem,
  useSelection,
  useTreeState,
} from './TreeRows.tsx';
import { useTreeDrag } from './move.tsx';

/** The reads that the tree shows: the model's own data, its top folders, and their folders. */
const TREE_READS: readonly ReadKind[] = ['model', 'tree', 'folder'];

/** A row under the root or a folder, as the tree takes them from their read. */
interface Row {
  readonly id: string;
  readonly data: TreeItem;
}

const omit = (failed: Readonly<Record<string, string>>, id: string) =>
  Object.fromEntries(Object.entries(failed).filter(([each]) => each !== id));

/** The whole model tree; `hidden` while the filtered tree takes its place. */
export function ModelTree({ hidden = false }: { hidden?: boolean }) {
  const { modelId, openView, selectionHandedOver } = useWorkbench();
  const client = useQueryClient();
  const [expandedItems, setExpandedItems] = useState<string[]>([MODEL_ITEM]);
  // The model is selected at the start, as Archi selects it, unless a switch from the touch shell
  // handed a selection over, which its view shows (ADR-0020).
  const treeState = useTreeState(MODEL_ITEM, !selectionHandedOver);
  const { state, setFocusedItem, setSelectedItems, selectOnly, selectItems, prune } = treeState;
  const [failed, setFailed] = useState<Readonly<Record<string, string>>>({});
  const { virtualizer, scrollToItem } = useScrollToItem();
  const { open, question } = useOpenItems();
  const drag = useTreeDrag(useMove({ modelId }));
  const viewsFolderOpened = useRef(false);
  const read = useRef(new Map<string, TreeItem>());
  /** When the read began that gave each row, in the order of events, for a rename of it (#677). */
  const readFrom = useRef(new Map<string, number | undefined>());
  const wasExpanded = useRef<readonly string[]>(expandedItems);
  /** The rows of the last answer about the root and each folder, which stay when a read fails. */
  const answers = useRef(new Map<string, Row[]>());
  /** What just failed, for `children` to take as it is, in place of a second read. */
  const justFailed = useRef<ReadonlyMap<string, unknown>>(new Map());

  const model = async () => modelItem(await readQuery(client, modelQuery(modelId)));

  /**
   * The items of the model or a folder; an answer read just before is taken as it is, also where
   * the query client's default differs, such as in tests: after an edit, which marks every answer
   * stale, the tree reads its open folders first and then takes the answers at once.
   */
  const readFolder = (itemId: string) =>
    itemId === MODEL_ITEM
      ? readQuery(client, { ...treeQuery(modelId), staleTime: FRESH_FOR_MS })
      : readQuery(client, { ...folderQuery(modelId, itemId), staleTime: FRESH_FOR_MS });

  /** When the read began that gave what the cache holds of a query. */
  const startOf = (queryKey: readonly unknown[]) =>
    readStartOf(queryKey, client.getQueryState(queryKey)?.dataUpdatedAt ?? 0);

  const rowsOf = async (itemId: string): Promise<Row[]> => {
    if (itemId === ROOT_ITEM) {
      const data = await model();
      readFrom.current.set(MODEL_ITEM, startOf(queryKeys.model(modelId)));
      return [{ id: MODEL_ITEM, data }];
    }
    const { items } = await readFolder(itemId);
    const began = startOf(
      itemId === MODEL_ITEM ? queryKeys.tree(modelId) : queryKeys.folder(modelId, itemId),
    );
    for (const item of items) {
      read.current.set(item.id, item);
      readFrom.current.set(item.id, began);
    }
    if (itemId === MODEL_ITEM && !viewsFolderOpened.current) {
      viewsFolderOpened.current = true;
      const views = items.find((item) => item.folderType === 'diagrams');
      if (views !== undefined && views.hasChildren !== false) {
        setExpandedItems((expanded) => [...expanded, views.id]);
      }
    }
    return items.map((item) => ({ id: item.id, data: item }));
  };

  /** Notes a read that failed; answers the rows that stay. */
  const rowsAfter = (itemId: string, error: unknown): Row[] => {
    setFailed((current) => ({ ...current, [itemId]: messageOf(error) }));
    if (error instanceof AppApiError && error.status === 404) {
      answers.current.delete(itemId);
    }
    return answers.current.get(itemId) ?? [];
  };

  const children = async (itemId: string): Promise<Row[]> => {
    if (justFailed.current.has(itemId)) {
      return rowsAfter(itemId, justFailed.current.get(itemId));
    }
    try {
      const rows = await rowsOf(itemId);
      answers.current.set(itemId, rows);
      setFailed((current) => (current[itemId] === undefined ? current : omit(current, itemId)));
      return rows;
    } catch (error) {
      return rowsAfter(itemId, error);
    }
  };

  const tree = useTree<TreeItem>({
    rootItemId: ROOT_ITEM,
    state: { expandedItems, focusedItem: state.focus, selectedItems: [...state.selected] },
    setExpandedItems,
    setFocusedItem,
    setSelectedItems,
    getItemName: (item) => item.getItemData().text,
    isItemFolder: (item) => isExpandable(item.getItemData()),
    createLoadingItemData: () => LOADING_ITEM,
    dataLoader: {
      // The tree asks for the data of the focused item even when its folder gave it already, and
      // keeps the last answer, so this answers the data that is known rather than a placeholder.
      // When the first read of the model fails, the workbench says so instead of showing the tree.
      getItem: async (itemId) =>
        itemId === MODEL_ITEM
          ? model().catch(() => LOADING_ITEM)
          : (read.current.get(itemId) ?? LOADING_ITEM),
      getChildrenWithData: children,
    },
    scrollToItem,
    onPrimaryAction: (item) => {
      open([item.getItemData()]);
    },
    hotkeys: archiKeys,
    ...drag,
    features: [
      asyncDataLoaderFeature,
      selectionFeature,
      dragAndDropFeature,
      hotkeysCoreFeature,
      expandAllFeature,
      archiPointer,
    ],
  });

  // A folder that could not be read is read again when it opens again.
  useEffect(() => {
    const opened = expandedItems.filter((id) => !wasExpanded.current.includes(id));
    wasExpanded.current = expandedItems;
    for (const id of opened) {
      if (failed[id] !== undefined) {
        setFailed((current) => omit(current, id));
        void tree.getItemInstance(id).invalidateChildrenIds();
      }
    }
    // Only the opening of a folder reads it again, not a new failure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expandedItems]);

  // What could not be read is read again once the model is: the tree reads outside a component, so
  // the reads that are made again for the screens (`readFailedAgain`) leave it out.
  const { isRefetchError } = useModel(modelId);
  useAnsweredAgain(isRefetchError, () => {
    for (const id of Object.keys(failed)) {
      void tree.getItemInstance(id).invalidateChildrenIds(true);
    }
  });

  // A model just created in the library opens its Default View behind the tree, and its name is
  // renamed in the tree (NewArchimateModelAction).
  const [created] = useState(() => wasCreated(modelId));
  useEffect(() => {
    if (!created) {
      return;
    }
    forgetCreated(modelId);
    void (async () => {
      const folders = await readQuery(client, treeQuery(modelId));
      const views = folders.items.find((item) => item.folderType === 'diagrams');
      if (views === undefined) {
        return;
      }
      const contents = await readQuery(client, folderQuery(modelId, views.id));
      const first = contents.items.find((item) => item.kind === 'view');
      if (first !== undefined) {
        openView({ id: first.id, label: first.label, inactive: true });
      }
    })().catch(() => undefined);
    // Once, when the workbench of the new model opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // After an edit that can have changed what the tree shows, the tree reads again what it has
  // read; an edit of a view alone, such as a move, leaves it as it is (performance plan, phase C).
  const { stale } = useEditingRevision();
  const treeStale = TREE_READS.reduce((sum, kind) => sum + stale[kind], 0);
  const seenStale = useRef(treeStale);
  useEffect(() => {
    if (treeStale === seenStale.current) {
      return;
    }
    seenStale.current = treeStale;
    const loaded = tree.getDataRef<AsyncDataLoaderDataRef<TreeItem>>().current.childrenIds;
    const open = new Set([ROOT_ITEM, MODEL_ITEM, ...expandedItems]);
    // The folder of each selected item, to select when the item leaves the model.
    const parents = new Map(
      state.selected.map((id) => [id, tree.getItemInstance(id).getParent()?.getId()] as const),
    );
    const reread: string[] = [];
    for (const id of Object.keys(loaded)) {
      if (open.has(id)) {
        reread.push(id);
      } else {
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
        delete loaded[id];
        answers.current.delete(id);
      }
    }
    // Every open folder is read first, and the tree takes all the answers at once: a concept that
    // moved from one open folder to another never shows in both while one answer is still due.
    const failures = new Map<string, unknown>();
    const fresh = Promise.all(
      reread.map((id) =>
        (id === ROOT_ITEM ? model() : readFolder(id)).catch((error: unknown) => {
          failures.set(id, error);
        }),
      ),
    );
    // A selected item that its open folder no longer holds, and that no other folder read holds,
    // has left the model; one that moved to another open folder stays selected.
    void fresh.then(async () => {
      // While the model cannot be read either, its answer has what failed read again
      // (`useAnsweredAgain`), and no second read is made here. A folder that failed alone gets one.
      const waits = client.getQueryState(queryKeys.model(modelId))?.status === 'error';
      justFailed.current = waits ? failures : new Map();
      const taken = reread.map((id) => tree.getItemInstance(id).invalidateChildrenIds(true));
      justFailed.current = new Map();
      await Promise.all(taken);
      const present = new Set(Object.values(loaded).flat());
      const removed = new Set(
        [...parents].flatMap(([id, parent]) =>
          parent !== undefined && open.has(parent) && !present.has(id) ? [id] : [],
        ),
      );
      if (removed.size > 0) {
        prune(removed, (id) => parents.get(id));
      }
    });
    // A new count reads again; the open folders of the moment are what it reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [treeStale]);

  useReveal(tree, {
    inSight: !hidden,
    holds: () => true,
    setExpandedItems,
    selectOnly,
    selectItems,
    virtualizer,
  });
  useSelection(tree, state);

  return (
    <>
      <TreeRows
        tree={tree}
        virtualizer={virtualizer}
        treeState={treeState}
        readFrom={(id) => readFrom.current.get(id)}
        failed={failed}
        openItems={open}
        {...(created ? { initialRename: MODEL_ITEM } : {})}
      />
      {question}
    </>
  );
}
