// The model tree while the search filters it, as Archi's SearchWidget shows it: only the matches
// and the folders above them (or every folder, "Show All Folders"), all open, the matches in bold
// (`getFont` of TreeModelViewer while searching). The app-api applies the filter and answers the
// nodes in the order of the tree; this places them under their folders.

import {
  expandAllFeature,
  hotkeysCoreFeature,
  dragAndDropFeature,
  selectionFeature,
  syncDataLoaderFeature,
} from '@headless-tree/core';
import { useTree } from '@headless-tree/react';
import { useQuery } from '@tanstack/react-query';
import type { SearchNode, SearchResponse } from '@webarchi/app-api-client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { panelReads } from '../../api/panelReads.ts';
import { queryKeys, readStartOf, searchQuery, useModel } from '../../api/queries.ts';
import { KeptContent, NotReadAgain } from '../../KeptContent.tsx';
import { useWorkbench } from '../WorkbenchContext.tsx';
import {
  LOADING_ITEM,
  MODEL_ITEM,
  modelItem,
  ROOT_ITEM,
  type ModelItem,
  type TreeItem,
} from '../../model/treeItems.ts';
import { useMove } from '../../model/treeMove.ts';
import styles from './ModelTree.module.css';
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

/** The nodes of the filtered tree, each under the last folder of its path. */
function filteredTree(model: ModelItem, result: SearchResponse) {
  const data = new Map<string, TreeItem>([[MODEL_ITEM, model]]);
  const children = new Map<string, string[]>([[ROOT_ITEM, [MODEL_ITEM]]]);
  const place = (node: SearchNode) => {
    data.set(node.id, node);
    const parent = node.path.at(-1) ?? MODEL_ITEM;
    const list = children.get(parent);
    if (list === undefined) {
      children.set(parent, [node.id]);
    } else {
      list.push(node.id);
    }
  };
  // In each folder, its folders come before its other contents, as in the model tree; both lists
  // are in the order of the tree, and the folders hold the folders that match.
  result.folders.forEach(place);
  result.matches.filter((match) => match.kind !== 'folder').forEach(place);
  return { data, children, matched: new Set(result.matches.map((match) => match.id)) };
}

export function FilteredTree({
  query,
  onSelect,
}: {
  /** The query of the search, from `searchParams`. */
  query: string;
  /** Called with a node that the user selects, with the folders above it. */
  onSelect?: (node: SearchNode) => void;
}) {
  const { t } = useTranslation();
  const { modelId } = useWorkbench();
  const model = useModel(modelId);
  const search = useQuery(searchQuery(modelId, query));
  const nodes = useMemo(
    () =>
      search.data === undefined || model.data === undefined
        ? undefined
        : filteredTree(modelItem(model.data), search.data),
    [search.data, model.data],
  );

  const { failed, unanswered } = panelReads(search);
  if (failed !== undefined) {
    return (
      <p role="alert" className={styles.message}>
        {t('workbench.search.failed', { message: failed.message })}
      </p>
    );
  }
  if (search.data === undefined || nodes === undefined) {
    return (
      <p role="status" className={styles.message}>
        {t('workbench.search.searching')}
      </p>
    );
  }
  if (search.data.total === 0) {
    return (
      <>
        <p role="status" className={styles.message}>
          {t('workbench.search.none')}
        </p>
        <NotReadAgain unanswered={unanswered} />
      </>
    );
  }
  return (
    <>
      {search.data.total > search.data.matches.length ? (
        <p role="status" className={styles.message}>
          {t('workbench.search.limited', {
            shown: search.data.matches.length.toLocaleString('en'),
            total: search.data.total.toLocaleString('en'),
          })}
        </p>
      ) : null}
      <KeptContent unanswered={unanswered}>
        <FilteredRows
          key={query}
          nodes={nodes}
          readFrom={(id) =>
            id === MODEL_ITEM
              ? readStartOf(queryKeys.model(modelId), model.dataUpdatedAt)
              : readStartOf(queryKeys.search(modelId, query), search.dataUpdatedAt)
          }
          {...(onSelect === undefined ? {} : { onSelect })}
        />
      </KeptContent>
    </>
  );
}

function FilteredRows({
  nodes,
  readFrom,
  onSelect,
}: {
  nodes: ReturnType<typeof filteredTree>;
  /** When the read began that gave a row, by its ID. */
  readFrom: (id: string) => number | undefined;
  onSelect?: (node: SearchNode) => void;
}) {
  const { modelId, selected } = useWorkbench();
  const { data, children, matched } = nodes;
  // Every folder open, as Archi's tree expands all while it filters.
  const [expandedItems, setExpandedItems] = useState<string[]>(() => [...children.keys()]);
  // After an edit the search answers again: the tree takes the new nodes, with the folders that
  // are new to it open. headless-tree builds its rows again only when the open folders change.
  const shown = useRef(nodes);
  useEffect(() => {
    const previous = shown.current;
    if (previous === nodes) {
      return;
    }
    shown.current = nodes;
    const added = [...children.keys()].filter((id) => !previous.children.has(id));
    setExpandedItems((expanded) => [...expanded, ...added]);
  }, [nodes, children]);
  // The selection stays when it is in the filtered tree; a click on an item selects it.
  const treeState = useTreeState(
    selected !== undefined && data.has(selected.id) ? selected.id : MODEL_ITEM,
    false,
  );
  const { state, setFocusedItem, setSelectedItems, selectOnly, selectItems } = treeState;
  const { virtualizer, scrollToItem } = useScrollToItem();
  const { open, question } = useOpenItems();
  const drag = useTreeDrag(useMove({ modelId }));
  const tree = useTree<TreeItem>({
    rootItemId: ROOT_ITEM,
    state: { expandedItems, focusedItem: state.focus, selectedItems: [...state.selected] },
    setExpandedItems,
    setFocusedItem,
    setSelectedItems,
    getItemName: (item) => item.getItemData().text,
    isItemFolder: (item) => (children.get(item.getId())?.length ?? 0) > 0,
    dataLoader: {
      getItem: (itemId) => data.get(itemId) ?? LOADING_ITEM,
      getChildren: (itemId) => children.get(itemId) ?? [],
    },
    scrollToItem,
    onPrimaryAction: (item) => {
      open([item.getItemData()]);
    },
    hotkeys: archiKeys,
    ...drag,
    features: [
      syncDataLoaderFeature,
      selectionFeature,
      dragAndDropFeature,
      hotkeysCoreFeature,
      expandAllFeature,
      archiPointer,
    ],
  });
  useReveal(tree, {
    inSight: true,
    holds: (id) => data.has(id),
    setExpandedItems,
    selectOnly,
    selectItems,
    virtualizer,
  });
  useSelection(tree, state, (item) => {
    if (item.kind !== 'model' && item.kind !== 'loading' && 'path' in item) {
      onSelect?.(item as SearchNode);
    }
  });
  return (
    <>
      <TreeRows
        tree={tree}
        virtualizer={virtualizer}
        treeState={treeState}
        readFrom={readFrom}
        matched={matched}
        openItems={open}
      />
      {question}
    </>
  );
}
