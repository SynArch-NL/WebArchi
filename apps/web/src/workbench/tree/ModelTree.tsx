// The model tree, rebuilt after Archi's TreeModelViewer and TreeModelView
// (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/views/tree/):
// - the model at the top, then its folders and their contents in Archi's order, as the app-api
//   reads them; a folder is read when it opens;
// - the icon of each class (`ArchiLabelProvider.getImage`) and the text of `getText`, with a
//   concept that no view shows in italics (`getFont`, `HIGHLIGHT_UNUSED_ELEMENTS_IN_MODEL_TREE`
//   is on by default);
// - when the model opens, its Views folder is open and the model is selected
//   (`PROPERTY_MODEL_OPENED` in TreeModelView);
// - a click selects, a double click or Enter opens or closes a folder, and the arrow keys move
//   the selection, as in a native tree (TreeRows.tsx);
// - an item revealed by another panel or by the search gets its folders opened, is selected, and
//   is scrolled to, as Archi's `setSelection(selection, true)`.
// The selection is a single item: Archi's multiple selection serves its edit actions, which follow
// with the editing iterations.

import { asyncDataLoaderFeature, hotkeysCoreFeature } from '@headless-tree/core';
import { useTree } from '@headless-tree/react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

import { folderQuery, modelQuery, treeQuery } from '../../api/queries.ts';
import { useWorkbench } from '../WorkbenchContext.tsx';
import {
  isExpandable,
  LOADING_ITEM,
  MODEL_ITEM,
  modelItem,
  ROOT_ITEM,
  type TreeItem,
} from './items.ts';
import {
  archiKeys,
  archiPointer,
  TreeRows,
  useOpenItem,
  useScrollToItem,
  useSelection,
} from './TreeRows.tsx';

export function ModelTree() {
  const { modelId, revealed } = useWorkbench();
  const client = useQueryClient();
  const [expandedItems, setExpandedItems] = useState<string[]>([MODEL_ITEM]);
  const [focusedItem, setFocusedItem] = useState<string | null>(MODEL_ITEM);
  const [failed, setFailed] = useState<Readonly<Record<string, string>>>({});
  const { virtualizer, scrollToItem } = useScrollToItem();
  const openItem = useOpenItem();
  const viewsFolderOpened = useRef(false);
  const read = useRef(new Map<string, TreeItem>());
  const wasExpanded = useRef<readonly string[]>(expandedItems);
  const pendingScroll = useRef<string | undefined>(undefined);

  const model = async () => modelItem(await client.query(modelQuery(modelId)));

  const children = async (itemId: string): Promise<{ id: string; data: TreeItem }[]> => {
    try {
      if (itemId === ROOT_ITEM) {
        return [{ id: MODEL_ITEM, data: await model() }];
      }
      const items =
        itemId === MODEL_ITEM
          ? (await client.query(treeQuery(modelId))).items
          : (await client.query(folderQuery(modelId, itemId))).items;
      for (const item of items) {
        read.current.set(item.id, item);
      }
      if (itemId === MODEL_ITEM && !viewsFolderOpened.current) {
        viewsFolderOpened.current = true;
        const views = items.find((item) => item.folderType === 'diagrams');
        if (views !== undefined && views.hasChildren !== false) {
          setExpandedItems((expanded) => [...expanded, views.id]);
        }
      }
      return items.map((item) => ({ id: item.id, data: item }));
    } catch (error) {
      setFailed((current) => ({
        ...current,
        [itemId]: error instanceof Error ? error.message : String(error),
      }));
      return [];
    }
  };

  const tree = useTree<TreeItem>({
    rootItemId: ROOT_ITEM,
    state: { expandedItems, focusedItem },
    setExpandedItems,
    setFocusedItem,
    getItemName: (item) => item.getItemData().text,
    isItemFolder: (item) => isExpandable(item.getItemData()),
    createLoadingItemData: () => LOADING_ITEM,
    dataLoader: {
      // The tree asks for the data of the focused item even when its folder gave it already, and
      // keeps the last answer, so this answers the data that is known rather than a placeholder.
      // When the model cannot be read, the workbench says so instead of showing the tree.
      getItem: async (itemId) =>
        itemId === MODEL_ITEM
          ? model().catch(() => LOADING_ITEM)
          : (read.current.get(itemId) ?? LOADING_ITEM),
      getChildrenWithData: children,
    },
    scrollToItem,
    onPrimaryAction: openItem,
    hotkeys: archiKeys,
    features: [asyncDataLoaderFeature, hotkeysCoreFeature, archiPointer],
  });

  // A folder that could not be read is read again when it opens again.
  useEffect(() => {
    const opened = expandedItems.filter((id) => !wasExpanded.current.includes(id));
    wasExpanded.current = expandedItems;
    for (const id of opened) {
      if (failed[id] !== undefined) {
        setFailed((current) =>
          Object.fromEntries(Object.entries(current).filter(([failedId]) => failedId !== id)),
        );
        void tree.getItemInstance(id).invalidateChildrenIds();
      }
    }
    // Only the opening of a folder reads it again, not a new failure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expandedItems]);

  // An item to reveal: its folders open, it is selected, and once its row exists, scrolled to.
  useEffect(() => {
    if (revealed === undefined) {
      return;
    }
    setExpandedItems((expanded) => [...new Set([...expanded, MODEL_ITEM, ...revealed.path])]);
    setFocusedItem(revealed.id);
    pendingScroll.current = revealed.id;
    // A new request has a new serial.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed?.serial]);
  useEffect(() => {
    const id = pendingScroll.current;
    if (id === undefined) {
      return;
    }
    const index = tree.getItems().findIndex((item) => item.getId() === id);
    if (index >= 0) {
      pendingScroll.current = undefined;
      virtualizer.current?.scrollToIndex(index, { align: 'center' });
    }
  });

  useSelection(tree, focusedItem, { selectFirst: true });

  return <TreeRows tree={tree} virtualizer={virtualizer} failed={failed} />;
}
