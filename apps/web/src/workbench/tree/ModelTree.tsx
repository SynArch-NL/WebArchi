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
//   the selection, as in a native tree.
// The selection is a single item: Archi's multiple selection serves its edit actions, which follow
// with the editing iterations.

import {
  asyncDataLoaderFeature,
  hotkeysCoreFeature,
  type CustomHotkeysConfig,
  type FeatureImplementation,
  type ItemInstance,
} from '@headless-tree/core';
import { useTree } from '@headless-tree/react';
import { useQueryClient } from '@tanstack/react-query';
import { useVirtualizer, type Virtualizer } from '@tanstack/react-virtual';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { folderQuery, modelQuery, treeQuery } from '../../api/queries.ts';
import { ClassIcon } from '../../icons.tsx';
import { useWorkbench } from '../WorkbenchContext.tsx';
import {
  isExpandable,
  isUnused,
  LOADING_ITEM,
  MODEL_ITEM,
  modelItem,
  ROOT_ITEM,
  selectionOf,
  type TreeItem,
} from './items.ts';
import styles from './ModelTree.module.css';

export const ROW_HEIGHT = 22;
const INDENT = 16;

function toggle(item: ItemInstance<TreeItem>): void {
  if (item.isExpanded()) {
    item.collapse();
  } else {
    item.expand();
  }
}

/** Archi's mouse: a click selects without opening, a double click opens or closes a folder. */
const archiPointer: FeatureImplementation<TreeItem> = {
  key: 'archi-pointer',
  itemInstance: {
    getProps: ({ item, prev }) => ({
      ...prev?.(),
      'aria-selected': item.isFocused() ? 'true' : 'false',
      onClick: () => {
        item.setFocused();
      },
      onDoubleClick: () => {
        if (item.isFolder()) {
          toggle(item);
        }
      },
    }),
  },
};

/** Enter opens or closes a folder, as a double click does. */
const archiKeys: CustomHotkeysConfig<TreeItem> = {
  customOpenOrClose: {
    hotkey: 'Enter',
    preventDefault: true,
    handler: (_event, tree) => {
      const item = tree.getFocusedItem();
      if (item.isFolder()) {
        toggle(item);
      }
    },
  },
};

export function ModelTree() {
  const { t } = useTranslation();
  const { modelId, select } = useWorkbench();
  const client = useQueryClient();
  const [expandedItems, setExpandedItems] = useState<string[]>([MODEL_ITEM]);
  const [focusedItem, setFocusedItem] = useState<string | null>(MODEL_ITEM);
  const [failed, setFailed] = useState<Readonly<Record<string, string>>>({});
  const scrollElement = useRef<HTMLDivElement>(null);
  const virtualizer = useRef<Virtualizer<HTMLDivElement, Element> | undefined>(undefined);
  const viewsFolderOpened = useRef(false);
  const read = useRef(new Map<string, TreeItem>());
  const wasExpanded = useRef<readonly string[]>(expandedItems);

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
    scrollToItem: (item) => {
      virtualizer.current?.scrollToIndex(item.getItemMeta().index);
    },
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

  // The selected item of the tree is the selection of the workbench.
  const focused =
    focusedItem === null ? undefined : tree.getItemInstance(focusedItem).getItemData();
  const selection = focused === undefined ? undefined : selectionOf(focused);
  useEffect(() => {
    if (selection !== undefined) {
      select(selection);
    }
    // The selection changes with the item, not with each new object for the same item.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection?.id, selection?.kind]);

  const items = tree.getItems();
  const rows = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollElement.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });
  virtualizer.current = rows;

  return (
    <div ref={scrollElement} className={styles.scroll}>
      <div
        {...tree.getContainerProps(t('workbench.tree.label'))}
        className={styles.tree}
        style={{ height: rows.getTotalSize() }}
      >
        {rows.getVirtualItems().map((row) => {
          const item = items[row.index];
          if (item === undefined) {
            return null;
          }
          const data = item.getItemData();
          const failure = failed[item.getId()];
          return (
            <div
              {...item.getProps()}
              key={item.getKey()}
              className={styles.row}
              data-selected={item.isFocused() || undefined}
              title={data.text}
              style={{
                height: ROW_HEIGHT,
                transform: `translateY(${String(row.start)}px)`,
                paddingLeft: item.getItemMeta().level * INDENT,
              }}
            >
              <span
                className={styles.twisty}
                data-expanded={item.isExpanded() || undefined}
                aria-hidden="true"
                onClick={(event) => {
                  event.stopPropagation();
                  toggle(item);
                }}
              >
                {item.isFolder() ? <Chevron /> : null}
              </span>
              <ClassIcon type={data.type} className={styles.icon ?? ''} />
              <span className={isUnused(data) ? `${styles.text} ${styles.unused}` : styles.text}>
                {data.kind === 'loading' ? t('workbench.tree.loading') : data.text}
              </span>
              {item.isExpanded() && item.isLoading() ? (
                <span className={styles.note}>{t('workbench.tree.loading')}</span>
              ) : null}
              {failure === undefined ? null : (
                <span className={styles.failure} title={failure}>
                  {t('workbench.tree.failed', { message: failure })}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Chevron() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}
