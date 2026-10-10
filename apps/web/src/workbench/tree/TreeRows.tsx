// The rows of the model tree, shared by the whole tree and the filtered tree: Archi's text, icon,
// and font of an item (`ModelTreeViewerLabelProvider` in TreeModelViewer), its grey when the
// viewpoint of the active view does not allow it (TreeViewpointFilterProvider), the bold of a
// match while searching, Archi's mouse and keys, and how the focus selects and a reveal shows.

import type {
  CustomHotkeysConfig,
  FeatureImplementation,
  ItemInstance,
  TreeInstance,
} from '@headless-tree/core';
import { useVirtualizer, type Virtualizer } from '@tanstack/react-virtual';
import { getViewpoint } from '@webarchi/core';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from 'react';
import { useTranslation } from 'react-i18next';

import { ClassIcon } from '../../icons.tsx';
import { useWorkbench } from '../WorkbenchContext.tsx';
import { isOutsideViewpoint, isUnused, MODEL_ITEM, selectionOf, type TreeItem } from './items.ts';
import styles from './ModelTree.module.css';

export const ROW_HEIGHT = 22;
const INDENT = 16;

export function toggle(item: ItemInstance<TreeItem>): void {
  if (item.isExpanded()) {
    item.collapse();
  } else {
    item.expand();
  }
}

/**
 * Archi's mouse: a click selects without opening; a double click opens or closes a folder, and
 * opens anything else (`handleOpenAction` of TreeModelView: a view opens in the editor area).
 */
export const archiPointer: FeatureImplementation<TreeItem> = {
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
        } else {
          item.primaryAction();
        }
      },
    }),
  },
};

/** Enter does what a double click does. */
export const archiKeys: CustomHotkeysConfig<TreeItem> = {
  customOpenOrClose: {
    hotkey: 'Enter',
    preventDefault: true,
    handler: (_event, tree) => {
      const item = tree.getFocusedItem();
      if (item.isFolder()) {
        toggle(item);
      } else {
        item.primaryAction();
      }
    },
  },
};

/** The primary action of an item: a view opens in the editor area. */
export function useOpenItem(): (item: ItemInstance<TreeItem>) => void {
  const { openView } = useWorkbench();
  return (item) => {
    const data = item.getItemData();
    if (data.kind === 'view') {
      openView({ id: data.id, label: data.label });
    }
  };
}

export type RowVirtualizer = Virtualizer<HTMLDivElement, Element>;

/** Scrolls the virtualised rows to an item, for the tree's `scrollToItem`. */
export function useScrollToItem(): {
  virtualizer: RefObject<RowVirtualizer | undefined>;
  scrollToItem: (item: ItemInstance<TreeItem>) => void;
} {
  const virtualizer = useRef<RowVirtualizer | undefined>(undefined);
  return {
    virtualizer,
    scrollToItem: (item) => {
      virtualizer.current?.scrollToIndex(item.getItemMeta().index);
    },
  };
}

/** The focused item of a tree, and how many times the tree has set its focus. */
export interface Focus {
  readonly item: string | null;
  readonly serial: number;
}

/**
 * The focus of a tree, for its state. Every time the tree sets it counts: a click, also on the
 * item that has the focus already, a key, or a reveal. With `selectFirst`, the item focused from
 * the start counts too.
 */
export function useFocus(
  initial: string | null,
  selectFirst: boolean,
): [Focus, Dispatch<SetStateAction<string | null>>] {
  const [focus, setFocus] = useState<Focus>({ item: initial, serial: selectFirst ? 1 : 0 });
  const setFocusedItem = useCallback((update: SetStateAction<string | null>) => {
    setFocus((current) => ({
      item: typeof update === 'function' ? update(current.item) : update,
      serial: current.serial + 1,
    }));
  }, []);
  return [focus, setFocusedItem];
}

/**
 * Makes the focused item of a tree the selection of the workbench every time the tree sets its
 * focus, once the item's data is there.
 */
export function useSelection(
  tree: TreeInstance<TreeItem>,
  focus: Focus,
  onSelect?: (item: TreeItem) => void,
): void {
  const { select } = useWorkbench();
  const handled = useRef(0);
  const data = focus.item === null ? undefined : tree.getItemInstance(focus.item).getItemData();
  const selection = data === undefined ? undefined : selectionOf(data);
  useEffect(() => {
    if (focus.serial === handled.current || selection === undefined || data === undefined) {
      return;
    }
    handled.current = focus.serial;
    select(selection);
    onSelect?.(data);
    // A new focus, or the data of the focused item once it is read; not each new object for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus.serial, selection?.id, selection?.kind]);
}

/**
 * Shows an item that another panel reveals, as Archi's `setSelection(selection, true)`: its
 * folders open, it is selected, and once its row exists, it is scrolled to. Only the tree in sight
 * takes a reveal, and only when it holds the item: Archi's filtered tree cannot select what its
 * filter hides. A reveal from before the tree was there is not repeated.
 */
export function useReveal(
  tree: TreeInstance<TreeItem>,
  options: {
    readonly inSight: boolean;
    readonly holds: (id: string) => boolean;
    readonly setExpandedItems: Dispatch<SetStateAction<string[]>>;
    readonly setFocusedItem: Dispatch<SetStateAction<string | null>>;
    readonly virtualizer: RefObject<RowVirtualizer | undefined>;
  },
): void {
  const { revealed } = useWorkbench();
  const seen = useRef(revealed?.serial);
  const pendingScroll = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (revealed === undefined || revealed.serial === seen.current) {
      return;
    }
    seen.current = revealed.serial;
    if (!options.inSight || !options.holds(revealed.id)) {
      return;
    }
    options.setExpandedItems((expanded) => [
      ...new Set([...expanded, MODEL_ITEM, ...revealed.path]),
    ]);
    options.setFocusedItem(revealed.id);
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
      options.virtualizer.current?.scrollToIndex(index, { align: 'center' });
    }
  });
}

interface TreeRowsProps {
  readonly tree: TreeInstance<TreeItem>;
  readonly virtualizer: RefObject<RowVirtualizer | undefined>;
  /** Why a folder could not be read, by its ID. */
  readonly failed?: Readonly<Record<string, string>>;
  /** The items that match the search, shown in bold. */
  readonly matched?: ReadonlySet<string>;
}

export function TreeRows({ tree, virtualizer, failed = {}, matched }: TreeRowsProps) {
  const { t } = useTranslation();
  const { activeView } = useWorkbench();
  const viewpoint =
    activeView?.viewpoint === undefined ? undefined : getViewpoint(activeView.viewpoint);
  const scrollElement = useRef<HTMLDivElement>(null);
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
          const textClasses = [
            styles.text,
            isUnused(data) ? styles.unused : undefined,
            matched?.has(item.getId()) === true ? styles.match : undefined,
            viewpoint !== undefined && isOutsideViewpoint(data, viewpoint)
              ? styles.ghost
              : undefined,
          ];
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
              <span className={textClasses.filter(Boolean).join(' ')}>
                {data.kind === 'loading' ? t('workbench.tree.loading') : data.text}
              </span>
              {item.isExpanded() && 'isLoading' in item && item.isLoading() ? (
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
