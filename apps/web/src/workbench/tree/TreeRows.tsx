// The rows of the model tree, shared by the whole tree and the filtered tree: Archi's text, icon,
// and font of an item (`ModelTreeViewerLabelProvider` in TreeModelViewer), its grey when the
// viewpoint of the active view does not allow it (TreeViewpointFilterProvider), the bold of a
// match while searching, Archi's mouse and keys, how a selection of several items is made and
// shown, and the context menu with its actions (TreeModelView.fillContextMenu).
//
// The tree selects as Archi's tree (an SWT tree with SWT.MULTI) does: a click selects one item,
// Ctrl+click adds or removes one, Shift+click selects a range, Shift with the arrows extends it,
// Ctrl+A selects every item in sight, and the arrows alone select the item they move to.

import type {
  CustomHotkeysConfig,
  FeatureImplementation,
  ItemInstance,
  SelectionDataRef,
  TreeInstance,
} from '@headless-tree/core';
import { useQueryClient } from '@tanstack/react-query';
import { useVirtualizer, type Virtualizer } from '@tanstack/react-virtual';
import { getViewpoint } from '@webarchi/core';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
  type SetStateAction,
} from 'react';
import { useTranslation } from 'react-i18next';

import { useModel } from '../../api/queries.ts';
import { ConfirmDialog } from '../../dialog/ConfirmDialog.tsx';
import { ClassIcon, MenuIcon } from '../../icons.tsx';
import { GoesOn, useKept } from '../../KeptContent.tsx';
import { ContextMenu } from '../../menu/ContextMenu.tsx';
import { useWorkbench, type Kept, type Selected } from '../WorkbenchContext.tsx';
import { openFindReplace } from '../../model/findReplace.ts';
import {
  openCsvExport,
  openCsvImport,
  openExchangeExport,
  openModelImport,
  openSaveAsTemplate,
} from '../../exchange/exchangeDialogs.ts';
import { Leave } from '../../model/leaving.ts';
import { openPropertiesManager, openSpecializationsManager } from '../../model/managers.ts';
import { useGenerateView } from '../../views/generateView.tsx';
import { requestValidation } from '../../model/validation.ts';
import { useTreeFind } from './treeFind.ts';
import type { Expected } from '../../editing/operations.ts';
import { newPlaceOf, useCreate } from '../../model/treeCreate.ts';
import { canMove, pasteable, useMove } from '../../model/treeMove.ts';
import { sinceNow, type WentOn } from '../../model/wentOn.ts';
import { nameModelOfDrag, placedOf, useTreeClipboard } from './move.tsx';
import { useDelete, useDuplicate } from '../../model/removeAndDuplicate.tsx';
import { useInlineRename } from '../../model/treeRename.ts';
import {
  isOutsideViewpoint,
  isUnused,
  MODEL_ITEM,
  nameOf,
  ROOT_ITEM,
  type TreeItem,
} from '../../model/treeItems.ts';
import { selectionOf } from './items.ts';
import styles from './ModelTree.module.css';
import {
  editsShown,
  refusedTreeAction,
  type NewId,
  type TreeActionId,
} from '../../model/treeActions.ts';
import { menuProfiles, treeMenu, type MenuItemState, type MenuProfile } from './treeMenu.ts';
import { useEditingActions } from '../../editing/EditingContext.tsx';

export const ROW_HEIGHT = 22;
const INDENT = 16;

/** Archi asks before it opens this many views at once (MAX_DIAGRAMS_TO_OPEN_AT_ONCE). */
export const MAX_VIEWS_AT_ONCE = 100;

export function toggle(item: ItemInstance<TreeItem>): void {
  if (item.isExpanded()) {
    item.collapse();
  } else {
    item.expand();
  }
}

/**
 * Archi's mouse: a click selects without opening, with Ctrl and Shift as a native tree has them;
 * a double click opens or closes a folder, and opens anything else (`handleOpenAction` of
 * TreeModelView).
 */
export const archiPointer: FeatureImplementation<TreeItem> = {
  key: 'archi-pointer',
  itemInstance: {
    getProps: ({ tree, item, itemId, prev }) => ({
      ...prev?.(),
      onClick: (event: MouseEvent) => {
        if (event.shiftKey) {
          item.selectUpTo(event.ctrlKey || event.metaKey);
        } else if (event.ctrlKey || event.metaKey) {
          item.toggleSelect();
        } else {
          tree.setSelectedItems([itemId]);
        }
        if (!event.shiftKey) {
          tree.getDataRef<SelectionDataRef>().current.selectUpToAnchorId = itemId;
        }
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

/** The keys of the tree beyond headless-tree's own: none yet; the actions' keys are the rows'. */
export const archiKeys: CustomHotkeysConfig<TreeItem> = {};

/** What the tree has in focus and selected, and how many times its selection was set. */
export interface TreeState {
  readonly focus: string | null;
  readonly selected: readonly string[];
  readonly serial: number;
  /** Whether the user did not make the last change of the selection. */
  readonly kept?: Kept | undefined;
  /** The items that left the model, when that is what is left without them. */
  readonly gone?: ReadonlySet<string>;
}

/** How the focus moved last: by a key without Shift, Ctrl, or Meta, which selects, or not. */
type Input = 'plain-key' | 'other';

/**
 * The focus and the selection of a tree, for its state. Every time the tree sets the selection
 * counts, also a click on the item that is selected already, so that it is selected again in the
 * workbench. A move of the focus by a plain key selects the item it moves to. With
 * `selectInitial`, the item in focus at the start is selected too.
 */
export function useTreeState(initial: string | null, selectInitial: boolean) {
  const input = useRef<Input>('other');
  const [state, setState] = useState<TreeState>({
    focus: initial,
    selected: initial === null ? [] : [initial],
    serial: selectInitial ? 1 : 0,
  });
  const setFocusedItem = useCallback((update: SetStateAction<string | null>) => {
    setState((current) => {
      const focus = typeof update === 'function' ? update(current.focus) : update;
      if (focus === current.focus) {
        return current;
      }
      if (input.current === 'plain-key' && focus !== null) {
        return { focus, selected: [focus], serial: current.serial + 1 };
      }
      return { ...current, focus };
    });
  }, []);
  const setSelectedItems = useCallback((update: SetStateAction<string[]>) => {
    setState((current) => ({
      focus: current.focus,
      selected: typeof update === 'function' ? update([...current.selected]) : update,
      serial: current.serial + 1,
    }));
  }, []);
  /** Selects items and focuses the first, as Duplicate selects its copies. */
  const selectItems = useCallback((ids: readonly string[], kept?: boolean) => {
    const [first] = ids;
    if (first !== undefined) {
      setState((current) => ({
        focus: first,
        selected: [...ids],
        serial: current.serial + 1,
        kept,
      }));
    }
  }, []);
  /** Selects and focuses one item, as a reveal and a right click on an unselected item do. */
  const selectOnly = useCallback((id: string, kept?: Kept) => {
    setState((current) => ({ focus: id, selected: [id], serial: current.serial + 1, kept }));
  }, []);
  /**
   * Takes items that left the model out of the selection. When nothing stays selected, the item
   * that `fallback` gives for the first of them is selected, as Archi selects the folder of an
   * object whose creation is undone (NewElementCommand.undo).
   */
  const prune = useCallback(
    (removed: ReadonlySet<string>, fallback: (id: string) => string | undefined) => {
      setState((current) => {
        const kept = current.selected.filter((id) => !removed.has(id));
        if (kept.length === current.selected.length) {
          return current;
        }
        if (kept.length > 0) {
          const focus =
            current.focus !== null && kept.includes(current.focus)
              ? current.focus
              : (kept[0] ?? null);
          return { focus, selected: kept, serial: current.serial + 1, kept: true, gone: removed };
        }
        const [first] = current.selected;
        const parent = (first === undefined ? undefined : fallback(first)) ?? MODEL_ITEM;
        return {
          focus: parent,
          selected: [parent],
          serial: current.serial + 1,
          kept: true,
          gone: removed,
        };
      });
    },
    [],
  );
  const inputHandlers = useMemo(
    () => ({
      onKeyDownCapture: (event: ReactKeyboardEvent) => {
        input.current = event.shiftKey || event.ctrlKey || event.metaKey ? 'other' : 'plain-key';
      },
      onPointerDownCapture: () => {
        input.current = 'other';
      },
    }),
    [],
  );
  return {
    state,
    setFocusedItem,
    setSelectedItems,
    selectOnly,
    selectItems,
    prune,
    inputHandlers,
  };
}

export type TreeStateHandle = ReturnType<typeof useTreeState>;

/** The items of a tree in the order it shows them; those it does not show come last. */
function inTreeOrder(tree: TreeInstance<TreeItem>, ids: readonly string[]): string[] {
  const order = new Map(tree.getItems().map((item, index) => [item.getId(), index]));
  return [...ids].sort(
    (a, b) =>
      (order.get(a) ?? Number.POSITIVE_INFINITY) - (order.get(b) ?? Number.POSITIVE_INFINITY),
  );
}

/**
 * Makes the selection of a tree the selection of the workbench, in the order of the tree, every
 * time the tree sets it, once the data of its items is there. It does so in the commit that shows
 * the rows selected, before the browser takes any input: a selection made after that, such as a
 * right click on a view's background, comes after it and is not taken back by it (#478). Nor does a
 * selection that the app made, as of a new object, take back one made elsewhere while its data was read
 * (#602).
 *
 * A selection of a view stays the view's (#623), as the user may be typing for it. The linked tree that
 * follows a view does not tell the workbench that it did (Archi: TreeSelectionSynchroniser's
 * `isSelecting`). What is left once items left the model the tree tells only while the workbench shows one
 * of those, by whatever panel; for a figure only when it is not selected in an open view, which tells that
 * itself.
 */
export function useSelection(
  tree: TreeInstance<TreeItem>,
  state: TreeState,
  onSelect?: (item: TreeItem) => void,
): void {
  const { select, selection: ofWorkbench, ofView } = useWorkbench();
  const handled = useRef(0);
  const data = inTreeOrder(tree, state.selected).map((id) =>
    tree.getItemInstance(id).getItemData(),
  );
  const selection: Selected[] = data.flatMap((item) => {
    const each = selectionOf(item);
    return each === undefined ? [] : [each];
  });
  // Until the data of every selected item is read, the selection waits.
  const complete = selection.length === data.length;
  const key = selection.map((each) => `${each.kind}:${each.id}`).join();
  /** The selection that waited for its data, and whether the user went on since. */
  const waited = useRef<{ readonly serial: number; readonly wentOn: WentOn } | undefined>(
    undefined,
  );
  useLayoutEffect(() => {
    const { serial, kept, gone } = state;
    if (serial === handled.current) {
      return;
    }
    if (!complete) {
      if (waited.current?.serial !== serial) {
        waited.current = { serial, wentOn: sinceNow() };
      }
      return;
    }
    handled.current = serial;
    if (kept === true && waited.current?.serial === serial && waited.current.wentOn()) {
      return;
    }
    const byView = ofView() !== undefined;
    if (
      gone === undefined
        ? kept !== 'linked'
        : ofWorkbench.some(
            ({ id, component }) => gone.has(id) && (component === undefined || !byView),
          )
    ) {
      select(selection, kept === true);
    }
    const [first] = data;
    if (first !== undefined) {
      onSelect?.(first);
    }
    // A new selection, or the data of its items once they are read; not each new object for them.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.serial, complete, key]);
}

/**
 * Opens items as Archi's `handleOpenAction` does: the views open in the editor area, the last in
 * front, and anything else shows the properties. From 100 views on, Archi asks first; so does
 * this, through the question it answers.
 */
export function useOpenItems(): {
  readonly open: (items: readonly TreeItem[]) => void;
  readonly question: React.ReactNode;
} {
  const { t } = useTranslation();
  const { openView, showPanel } = useWorkbench();
  const [asking, setAsking] = useState<readonly TreeItem[] | undefined>(undefined);
  const openViews = useCallback(
    (views: readonly TreeItem[]) => {
      for (const view of views) {
        if (view.kind === 'view') {
          openView({ id: view.id, label: view.label });
        }
      }
    },
    [openView],
  );
  const open = useCallback(
    (items: readonly TreeItem[]) => {
      if (items.some((item) => item.kind !== 'view' && item.kind !== 'loading')) {
        showPanel('properties');
      }
      const views = items.filter((item) => item.kind === 'view');
      if (views.length >= MAX_VIEWS_AT_ONCE) {
        setAsking(views);
      } else {
        openViews(views);
      }
    },
    [showPanel, openViews],
  );
  const question =
    asking === undefined ? null : (
      <GoesOn>
        <ConfirmDialog
          title={t('workbench.tree.confirmOpenTitle')}
          question={t('workbench.tree.confirmOpen', { count: asking.length })}
          onConfirm={() => {
            setAsking(undefined);
            openViews(asking);
          }}
          onCancel={() => {
            setAsking(undefined);
          }}
        />
      </GoesOn>
    );
  return { open, question };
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
    readonly selectOnly: (id: string, kept?: Kept) => void;
    /** Selects several items, the first in focus; a reveal of more than one item takes it. */
    readonly selectItems?: (ids: readonly string[]) => void;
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
    const others = (revealed.others ?? []).filter((other) => options.holds(other.id));
    options.setExpandedItems((expanded) => [
      ...new Set([
        ...expanded,
        MODEL_ITEM,
        ...revealed.path,
        ...others.flatMap((other) => other.path),
      ]),
    ]);
    if (others.length > 0 && options.selectItems !== undefined) {
      options.selectItems([revealed.id, ...others.map((other) => other.id)]);
    } else {
      options.selectOnly(revealed.id, revealed.kept);
    }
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

/** Whether an item, or a folder below it that the tree has read, can open further. */
function hasExpandableNodes(item: ItemInstance<TreeItem>): boolean {
  if (!item.isFolder()) {
    return false;
  }
  if (!item.isExpanded()) {
    return true;
  }
  return item.getChildren().some((child) => hasExpandableNodes(child));
}

interface TreeRowsProps {
  readonly tree: TreeInstance<TreeItem>;
  readonly virtualizer: RefObject<RowVirtualizer | undefined>;
  readonly treeState: TreeStateHandle;
  /** When the read began that gave a row, by its ID (`readStartOf`). */
  readonly readFrom: (id: string) => number | undefined;
  /** Why a folder could not be read, by its ID. */
  readonly failed?: Readonly<Record<string, string>>;
  /** The items that match the search, shown in bold. */
  readonly matched?: ReadonlySet<string>;
  /** Opens items, as a double click or Enter does. */
  readonly openItems: (items: readonly TreeItem[]) => void;
  /** A row to rename once it is there, as the model just created in the library. */
  readonly initialRename?: string;
}

export function TreeRows({
  tree,
  virtualizer,
  treeState,
  readFrom,
  failed = {},
  matched,
  openItems,
  initialRename,
}: TreeRowsProps) {
  const { t } = useTranslation();
  const { modelId, activeView, showPanel, canEdit, isOwner, reveal, openView, closeViews } =
    useWorkbench();
  const { notice } = useEditingActions();
  /** Whether the tree could not be read again, so that what edits its content waits (#596). */
  const waits = useKept();
  const client = useQueryClient();
  const model = useModel(modelId);
  const profiles: readonly MenuProfile[] = menuProfiles(modelId, model.data?.profiles);
  const [pendingRename, setPendingRename] = useState<
    { readonly created: Expected; readonly wentOn: WentOn } | undefined
  >(undefined);
  const create = useCreate({
    profiles,
    onCreated: useCallback((created: Expected, wentOn: WentOn) => {
      setPendingRename({ created, wentOn });
    }, []),
    // It is selected once it is stored, which is no choice of the user, as the copies below.
    reveal: useCallback(
      (id: string, path: readonly string[]) => {
        reveal(id, path, undefined, true);
      },
      [reveal],
    ),
    openView,
    closeViews,
  });
  const clipboard = useTreeClipboard();
  const move = useMove({ modelId });
  const remove = useDelete({ modelId, closeViews });
  const generate = useGenerateView({ openView });
  const findOwner = `tree:${useId()}`;
  useTreeFind(findOwner, () => selectedItems().map((item) => item.getItemData()));
  const { selectItems } = treeState;
  // The copies are selected once they are stored, which is no choice of the user.
  const selectCopies = useCallback(
    (ids: readonly string[]) => {
      selectItems(ids, true);
    },
    [selectItems],
  );
  const duplicate = useDuplicate({ select: selectCopies, openView, closeViews });
  const viewpoint =
    activeView?.viewpoint === undefined ? undefined : getViewpoint(activeView.viewpoint);
  const scrollElement = useRef<HTMLDivElement>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | undefined>(undefined);
  const rename = useInlineRename({ modelId, readFrom });
  const renamed = rename.renaming;
  /** The name that the object being renamed has now. */
  const nameOfRenamed = () =>
    renamed === undefined ? '' : nameOf(tree.getItemInstance(renamed.id).getItemData());
  const items = tree.getItems();
  // The key of each row is its item's ID, made unique for an item that shows twice for a moment
  // (one folder's answer in before another's), because rows that share a key would stay behind.
  // The tree gives the same list until it builds its rows again, not on every scroll.
  const keys = useMemo(() => {
    const seen = new Map<string, number>();
    return items.map((item) => {
      const key = item.getKey();
      const before = seen.get(key) ?? 0;
      seen.set(key, before + 1);
      return before === 0 ? key : `${key}\u0000${String(before)}`;
    });
  }, [items]);
  const rows = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollElement.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });
  virtualizer.current = rows;

  const selectedItems = () =>
    inTreeOrder(tree, treeState.state.selected).map((id) => tree.getItemInstance(id));

  /**
   * The folder that New ▸ creates in: the first selected folder, or the folder of the first
   * selected concept or view; none for the model (TreeModelViewActionFactory.getNewObjectActions).
   */
  const newPlace = () => {
    const [first] = selectedItems();
    return first === undefined
      ? undefined
      : newPlaceOf(placedOf(first), (id) => tree.getItemInstance(id).getItemData(), profiles);
  };

  // A model just created is renamed in place once its row is there (NewArchimateModelAction).
  const initialRenamed = useRef(false);
  useEffect(() => {
    if (initialRename === undefined || initialRenamed.current) {
      return;
    }
    const data = tree
      .getItems()
      .find((each) => each.getId() === initialRename)
      ?.getItemData();
    if (data !== undefined && data.kind !== 'loading') {
      initialRenamed.current = true;
      rename.start(data, initialRename);
    }
  });

  // A new object is renamed in place once its row is there, unless the user went on.
  useEffect(() => {
    const target = pendingRename?.created.target;
    if (pendingRename === undefined || target === undefined || target.kind === 'model') {
      return;
    }
    const row = tree.getItems().find((each) => each.getId() === target.id);
    const data = row?.getItemData();
    if (row === undefined || data === undefined || data.kind === 'loading') {
      return;
    }
    setPendingRename(undefined);
    if (!pendingRename.wentOn()) {
      rename.start(data, target.id, pendingRename.created);
    }
  }, [pendingRename, items, rename, tree]);

  const act = (action: TreeActionId) => {
    const selection = selectedItems();
    // A reader changes nothing, an owner alone saves a template (ADR-0016): the same rule that
    // hides the entries from the menu, for the keys that reach the actions directly.
    if (refusedTreeAction(action, { canEdit, isOwner })) {
      notice(t('workbench.readOnly'));
      return;
    }
    if (waits && editsShown(action)) {
      return;
    }
    if (action.startsWith('new:')) {
      const target = newPlace();
      if (target !== undefined) {
        create(action as NewId, target.folder);
      }
      return;
    }
    switch (action) {
      case 'cut':
        clipboard.set(selection.map(placedOf).filter((placed) => canMove(placed.item)));
        break;
      case 'paste': {
        const target = pasteTarget();
        if (target !== undefined) {
          target.folder.expand();
          move(target.objects, placedOf(target.folder));
          clipboard.set([]);
        }
        break;
      }
      case 'delete': {
        // Afterwards the item before the first deleted one, or its folder
        // (findObjectToSelectAfterDeletion).
        const [first] = selection;
        const parent = first?.getParent();
        const siblings = parent?.getChildren() ?? [];
        const index = siblings.findIndex((each) => each.getId() === first?.getId());
        const next = (index > 0 ? siblings[index - 1] : parent)?.getId();
        const wentOn = sinceNow();
        remove.start(
          selection.map((item) => item.getItemData()),
          () => {
            if (next !== undefined && next !== ROOT_ITEM && !wentOn()) {
              treeState.selectOnly(next, true);
            }
          },
        );
        break;
      }
      case 'duplicate':
        duplicate(selection.map((item) => item.getItemData()));
        break;
      case 'openViews':
        openItems(
          selection.map((item) => item.getItemData()).filter((item) => item.kind === 'view'),
        );
        break;
      case 'expand':
        for (const item of selection) {
          if (hasExpandableNodes(item)) {
            void item.expandAll();
          }
        }
        break;
      case 'collapse':
        for (const item of selection) {
          if (item.isFolder() && item.isExpanded()) {
            item.collapseAll();
          }
        }
        break;
      case 'rename': {
        const [only] = selection;
        if (selection.length === 1 && only !== undefined) {
          rename.goOn(nameOfRenamed);
          rename.start(only.getItemData(), only.getId());
        }
        break;
      }
      case 'generateView':
        generate.start(
          selection.map((item) => {
            const data = item.getItemData();
            return { id: data.id, type: data.type, label: item.getItemName() };
          }),
        );
        break;
      case 'propertiesManager':
        openPropertiesManager();
        break;
      case 'specializationsManager':
        openSpecializationsManager();
        break;
      case 'validateModel':
        // ValidateHandler: show the Validator and validate the model.
        void requestValidation(client, modelId);
        showPanel('validator');
        break;
      case 'export:exchange':
        openExchangeExport(modelId, model.data?.name ?? '');
        break;
      case 'import:model':
        openModelImport(modelId, model.data?.name ?? '');
        break;
      case 'import:csv':
        openCsvImport(modelId, model.data?.name ?? '');
        break;
      case 'export:csv':
        openCsvExport(modelId, model.data?.name ?? '');
        break;
      case 'saveAsTemplate':
        openSaveAsTemplate(modelId, model.data?.name ?? '');
        break;
      case 'findReplace':
        openFindReplace(findOwner);
        break;
      case 'properties':
        showPanel('properties');
        break;
    }
  };

  /**
   * Where Paste moves the clipboard: the first selected item, when it is a folder, and the objects
   * that can go into it (PasteAction).
   */
  const pasteTarget = () => {
    const [first] = selectedItems();
    if (first?.getItemData().kind !== 'folder') {
      return undefined;
    }
    const objects = pasteable(clipboard.items, placedOf(first));
    return objects.length === 0 ? undefined : { folder: first, objects };
  };

  /** Ends a rename by its keys: Enter applies it, Escape cancels it; the row has the focus again. */
  const endRename = (apply: boolean) => {
    if (apply) {
      rename.commit();
    } else {
      rename.cancel();
    }
    tree.updateDomFocus();
  };

  /** The menu at the item in focus, as Shift+F10 or the menu key open it. */
  const menuAtFocus = () => {
    const focused = tree.getFocusedItem();
    const box = focused.getElement()?.getBoundingClientRect();
    setMenuAt({ x: (box?.left ?? 0) + 24, y: box?.bottom ?? 0 });
  };

  const onKeyDown = (event: ReactKeyboardEvent) => {
    const control = event.ctrlKey || event.metaKey;
    if ((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu') {
      menuAtFocus();
    } else if (event.key === 'F2' && !control && !event.shiftKey && !event.altKey) {
      act('rename');
    } else if (event.key === 'Enter' && event.altKey) {
      act('properties');
    } else if (event.key.toLowerCase() === 'o' && control && event.shiftKey) {
      act('openViews');
    } else if (event.key === 'Delete' && !control && !event.shiftKey && !event.altKey) {
      act('delete');
    } else if (event.key.toLowerCase() === 'd' && control && !event.shiftKey) {
      act('duplicate');
    } else if (event.key.toLowerCase() === 'g' && control && !event.shiftKey) {
      act('generateView');
    } else if (event.key.toLowerCase() === 'f' && control && !event.shiftKey) {
      act('findReplace');
    } else if (event.key.toLowerCase() === 'x' && control && !event.shiftKey) {
      act('cut');
    } else if (event.key.toLowerCase() === 'v' && control && !event.shiftKey) {
      act('paste');
    } else if (event.key === 'Enter' && !control && !event.shiftKey) {
      // Enter does what a double click does, for the whole selection.
      const focused = tree.getFocusedItem();
      if (focused.isFolder() && treeState.state.selected.length <= 1) {
        toggle(focused);
      } else {
        openItems(selectedItems().map((item) => item.getItemData()));
      }
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  const menuState: MenuItemState[] =
    menuAt === undefined
      ? []
      : selectedItems().map((item) => ({
          item: item.getItemData(),
          expandable: hasExpandableNodes(item),
          expanded: item.isFolder() && item.isExpanded(),
        }));

  return (
    <div
      ref={scrollElement}
      className={styles.scroll}
      {...treeState.inputHandlers}
      onKeyDown={onKeyDown}
      onDragStart={(event) => {
        // After the row's own drag start, which headless-tree handles: the drag names its model.
        nameModelOfDrag(event.dataTransfer, modelId);
      }}
    >
      <div
        {...tree.getContainerProps(t('workbench.tree.label'))}
        aria-multiselectable="true"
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
              key={keys[row.index]}
              className={styles.row}
              data-selected={item.isSelected() || undefined}
              data-focused={item.isFocused() || undefined}
              data-drop-target={item.isUnorderedDragTarget() || undefined}
              title={data.text}
              style={{
                height: ROW_HEIGHT,
                transform: `translateY(${String(row.start)}px)`,
                paddingLeft: item.getItemMeta().level * INDENT,
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                // A right click on an item outside the selection selects it alone, as in Archi.
                if (!item.isSelected()) {
                  treeState.selectOnly(item.getId());
                } else {
                  item.setFocused();
                }
                setMenuAt({ x: event.clientX, y: event.clientY });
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
              {rename.renaming?.id === item.getId() ? (
                <input
                  className={styles.rename}
                  aria-label={t('workbench.tree.renameField')}
                  value={rename.renaming.value}
                  // The field takes the focus when the rename starts, as Archi's cell editor does.
                  autoFocus
                  readOnly={waits}
                  onFocus={(event) => {
                    event.currentTarget.select();
                  }}
                  onChange={(event) => {
                    rename.change(event.currentTarget.value);
                  }}
                  onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      endRename(true);
                    } else if (event.key === 'Escape') {
                      event.preventDefault();
                      endRename(false);
                    }
                  }}
                  onBlur={rename.commit}
                  onClick={(event) => {
                    event.stopPropagation();
                  }}
                  onDoubleClick={(event) => {
                    event.stopPropagation();
                  }}
                />
              ) : (
                <span className={textClasses.filter(Boolean).join(' ')}>
                  {data.kind === 'loading' ? t('workbench.tree.loading') : data.text}
                </span>
              )}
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
      {renamed === undefined ? null : <Leave {...rename.field(nameOfRenamed)} />}
      {remove.dialog}
      {generate.dialog}
      {menuAt === undefined ? null : (
        <ContextMenu
          label={t('workbench.tree.menu')}
          entries={treeMenu(menuState, t, newPlace()?.place, {
            canPaste: pasteTarget() !== undefined,
            canEdit,
            isOwner,
            waits,
          })}
          at={menuAt}
          icon={(type) => <MenuIcon icon={type} />}
          onChoose={(id) => {
            act(id as TreeActionId);
          }}
          onClose={() => {
            setMenuAt(undefined);
          }}
        />
      )}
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
