// The folder view of the touch shell (touch-shell-plan §2.6, #173, #191), opened from its button in
// the bar: the model tree's folders, one level at a time, as rows for a finger, with the path above
// them to go back. A concept that no view shows is in italics, as in the classic shell's tree
// (Archi's TreeModelViewer). A folder opens; a concept shows its sheet; a view opens. The `⋯` of a
// folder or a view shows its sheet, which renames, moves, duplicates, and deletes it
// (`ObjectSheet.tsx`). `New` in a folder creates a folder, or an element of the folder's layer or
// one of its specializations, as the classic shell's New ▸ (`model/treeActions.ts`); a view is
// created in the view picker. What moves (a concept, a view, a user folder) moves as the classic
// tree moves it (`model/treeMove.ts`, Archi's TreeModelViewerDragDropHandler):
// - by its handle, dragged onto a folder of the list or of the path above it; a folder that does
//   not take it shows no drop;
// - by `Move To…` in its menu at a right click or a long press, which opens the folder chooser
//   (`MoveTo.tsx`).
// Show in Model (#200) opens it at the folder of the objects asked for, with their rows marked, as
// the classic shell's Select in Model Tree selects them in the tree. Find All and Replace All of
// Find/Replace in the model (#307) do so for their matches: each folder with matches in or below it
// tells how many, as they may lie in many folders, which the classic tree expands (`foundPlaces.ts`). Only the rows in
// sight are in the page (`VirtualRows.tsx`, #307). With a view open, a concept that its viewpoint does
// not allow is grey, as in the classic tree (Archi's TreeViewpointFilterProvider,
// `model/treeItems.ts`, #179).
// An element, a relationship, or a view dragged out of the folder view, over what lies beside it,
// goes where the open model says (`outside`, #194): into the view, or into a view generated for it;
// the label under the finger says which.

import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { TreeNode } from '@webarchi/app-api-client';
import { getViewpoint } from '@webarchi/core';
import { LONG_PRESS_MS, TAP_TOLERANCE } from '@webarchi/diagram';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import { useTranslation } from 'react-i18next';

import { panelReads } from '../api/panelReads.ts';
import { folderQuery, readQuery, treePathQuery, treeQuery, useModel } from '../api/queries.ts';
import { ClassIcon } from '../icons.tsx';
import { NotReadAgain } from '../KeptContent.tsx';
import { menuProfiles } from '../model/profiles.ts';
import { isOutsideViewpoint } from '../model/treeItems.ts';
import { newEntries, type NewId } from '../model/treeActions.ts';
import type { CreateIn } from '../model/treeCreate.ts';
import { canGoInto, canMove, parentOf, useMove, type Placed } from '../model/treeMove.ts';
import { keepBrowserMenuAway } from './browserMenu.ts';
import { cls } from './classes.ts';
import { countInside, seenIn, type FoundPlaces } from './foundPlaces.ts';
import { PointMenu, type MenuEntry } from './PointMenu.tsx';
import { VirtualRows } from './VirtualRows.tsx';

/** Objects that the folder view shows at their folder, the first's, with their rows marked. */
export interface Reveal {
  readonly ids: readonly string[];
  /** What Find All found, when it is that (#307). */
  readonly found?: FoundAll | undefined;
}

/** The matches of Find All, which may lie in many folders, of which the folder view shows one. */
export interface FoundAll {
  readonly count: number;
  /** Whether the model itself is one of them, which has no row. */
  readonly model: boolean;
  /** The folders that they were found in, for the number that each folder tells. */
  readonly places: FoundPlaces;
}

/** What a release beside the folder view does with an item: add it to the view, or generate one. */
export type OutsideAction = 'view' | 'generate';

/** A drop of an item beside the folder view, which the open model decides and makes (#194). */
export interface OutsideDrop {
  /** What a release of the item at a point of the window does there; nothing for nothing. */
  readonly at: (item: TreeNode, x: number, y: number) => OutsideAction | undefined;
  readonly drop: (item: TreeNode, action: OutsideAction, x: number, y: number) => void;
}

/**
 * The drop target under the pointer: a folder of the list or the path (`data-drop`), with whether
 * it takes the item, or what a release beside the folder view does.
 */
type Over =
  | { readonly kind: 'folder'; readonly key: string; readonly allowed: boolean }
  | { readonly kind: 'outside'; readonly action: OutsideAction };

const sameOver = (a: Over | undefined, b: Over | undefined) =>
  a?.kind === 'folder' && b?.kind === 'folder'
    ? a.key === b.key && a.allowed === b.allowed
    : a?.kind === 'outside' && b?.kind === 'outside'
      ? a.action === b.action
      : a === b;

/** A drag of an item by its handle, and what lies under the pointer, if it takes anything. */
interface Dragging {
  readonly item: TreeNode;
  readonly placed: Placed;
  readonly pointerId: number;
  readonly over?: Over | undefined;
}

/** The folder of the list or the path that the pointer is over, with whether it takes the item. */
const folderOver = (dragging: Dragging | undefined, key: string) =>
  dragging?.over?.kind === 'folder' && dragging.over.key === key
    ? String(dragging.over.allowed)
    : undefined;

export function Browse({
  modelId,
  canEdit,
  onChoose,
  onNew,
  onMoveTo,
  outside,
  panel,
  reveal,
  viewpoint,
}: {
  modelId: string;
  canEdit: boolean;
  /** A concept or a view chosen; `details` asks for the sheet of a folder or a view. */
  onChoose: (node: TreeNode, details: boolean) => void;
  /** Creates a folder or an element in a folder, with the name of what it creates. */
  onNew: (what: NewId, folder: CreateIn, label: string) => void;
  /** Asks for the folder that an item moves to (`Move To…`). */
  onMoveTo: (node: TreeNode) => void;
  /** What a drop beside the folder view does, if anything. */
  outside?: OutsideDrop | undefined;
  /** The folder view's own panel: a point outside it lies beside the folder view. */
  panel?: RefObject<Element | null> | undefined;
  /** What to show at its folder: what Show in Model was asked for, or the matches of Find All. */
  reveal?: Reveal | undefined;
  /** The viewpoint of the open view, outside which concepts are grey. */
  viewpoint?: string | undefined;
}) {
  const { t } = useTranslation();
  const client = useQueryClient();
  const shownViewpoint = useMemo(
    () => (viewpoint === undefined ? undefined : getViewpoint(viewpoint)),
    [viewpoint],
  );
  /** The folders opened, from a top-level folder down. */
  const [path, setPath] = useState<readonly TreeNode[]>([]);
  /** The rows that Show in Model or Find All marks. */
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  /** The first of them, until it came into sight, also when another marked row comes before it. */
  const [toShow, setToShow] = useState<string | undefined>(undefined);
  const onShown = useCallback(() => {
    setToShow(undefined);
  }, []);
  /** The element that scrolls the rows, once it is in the page. */
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  /** Whether the folders of Show in Model could not be read. */
  const [revealFailed, setRevealFailed] = useState(false);
  /** Whether the user went to another folder while they were read, which then stays. */
  const moved = useRef(false);
  /** Goes to a folder at the user's hand, which shows from its first row. */
  const go = (folders: readonly TreeNode[]) => {
    moved.current = true;
    if (scroller !== null) {
      scroller.scrollTop = 0;
    }
    setPath(folders);
  };
  // Show in Model: the folders down to the first object's, read one after the other from the top,
  // as the tree path names them by their IDs.
  useEffect(() => {
    const [first] = reveal?.ids ?? [];
    if (first === undefined) {
      // Another search shows its match elsewhere, or had none.
      setMarked(new Set());
      return;
    }
    const run = { live: true };
    moved.current = false;
    setRevealFailed(false);
    void (async () => {
      const where = await readQuery(client, treePathQuery(modelId, first));
      const folders: TreeNode[] = [];
      let items = (await readQuery(client, treeQuery(modelId))).items;
      for (const id of where.path) {
        const folder = items.find((each) => each.id === id);
        if (folder === undefined) {
          break;
        }
        folders.push(folder);
        items = (await readQuery(client, folderQuery(modelId, id))).items;
      }
      if (run.live) {
        if (!moved.current) {
          setPath(folders);
        }
        setMarked(new Set(reveal?.ids));
        setToShow(first);
      }
    })().catch(() => {
      if (run.live) {
        setRevealFailed(true);
      }
    });
    return () => {
      run.live = false;
    };
  }, [client, modelId, reveal]);
  const [newAt, setNewAt] = useState<{ x: number; y: number } | undefined>(undefined);
  const move = useMove({ modelId });
  const [dragging, setDragging] = useState<Dragging | undefined>(undefined);
  /** The menu of an item: where it was asked, and the item. */
  const [menu, setMenu] = useState<
    { readonly at: { x: number; y: number }; readonly item: TreeNode } | undefined
  >(undefined);
  /** A press of a finger or pen on a row, until it is a long press or is no longer one. */
  const press = useRef<
    | { readonly pointerId: number; readonly x: number; readonly y: number; timer: number }
    | undefined
  >(undefined);
  /** Whether the release of a long press is still to come, whose click opens nothing. */
  const longPressed = useRef(false);
  const folder = path.at(-1);
  const top = useQuery({ ...treeQuery(modelId), enabled: folder === undefined });
  const inside = useQuery({
    ...folderQuery(modelId, folder?.id ?? ''),
    enabled: folder !== undefined,
  });
  const model = useModel(modelId);
  const read = folder === undefined ? top : inside;
  const { failed, unanswered } = panelReads(read);
  const kept = unanswered.length > 0;
  const items: readonly TreeNode[] | undefined = read.data?.items;
  const found = reveal?.found;
  /** Where the matches lie, as far as the folders shown since the search tell. */
  const [places, setPlaces] = useState<FoundPlaces | undefined>(undefined);
  useEffect(() => {
    setPlaces(found?.places);
  }, [found]);
  useEffect(() => {
    if (items !== undefined) {
      setPlaces(
        (current) =>
          current &&
          seenIn(
            current,
            path.map(({ id }) => id),
            items,
          ),
      );
    }
  }, [found, items, path]);
  const foundInside = useMemo(() => places && countInside(places), [places]);
  const topType = path[0]?.folderType;
  // New ▸ of the folder's layer, without the views, which the view picker creates.
  const entries = useMemo((): MenuEntry[] => {
    if (topType === undefined) {
      return [];
    }
    const shared = newEntries(
      { topType, profiles: menuProfiles(modelId, model.data?.profiles) },
      t,
    );
    let separated = false;
    return shared.flatMap((entry): MenuEntry[] => {
      if (entry.kind === 'separator') {
        separated = true;
        return [];
      }
      if (entry.kind !== 'action' || entry.id.startsWith('new:view:')) {
        return [];
      }
      const shown: MenuEntry = {
        id: entry.id,
        label: entry.label,
        ...(entry.icon === undefined ? {} : { icon: entry.icon }),
        ...(separated ? { separated: true } : {}),
      };
      separated = false;
      return [shown];
    });
  }, [topType, modelId, model.data?.profiles, t]);

  const pathIds = path.map((each) => each.id);
  /** The folder that a drop target names: a folder of the list, or one of the path above it. */
  const folderOf = (key: string): Placed | undefined => {
    if (key.startsWith('row:')) {
      const row = items?.find((each) => each.id === key.slice('row:'.length));
      return row?.kind === 'folder' ? { item: row, ancestors: pathIds } : undefined;
    }
    const index = Number(key.slice('crumb:'.length));
    const crumb = path[index];
    return crumb === undefined ? undefined : { item: crumb, ancestors: pathIds.slice(0, index) };
  };
  const takes = (placed: Placed, target: Placed) =>
    canGoInto(placed, target) && parentOf(placed) !== target.item.id;
  /** The drop target under a point of the window, as a drag of a finger has no hover. */
  const overAt = (
    { item, placed }: Pick<Dragging, 'item' | 'placed'>,
    x: number,
    y: number,
  ): Over | undefined => {
    const under = document.elementFromPoint(x, y);
    const own = panel?.current ?? scroller;
    if (under !== null && own !== null && !own.contains(under)) {
      const action = outside?.at(item, x, y);
      return action === undefined ? undefined : { kind: 'outside', action };
    }
    const key = under?.closest('[data-drop]')?.getAttribute('data-drop');
    const target = key == null ? undefined : folderOf(key);
    return key == null || target === undefined
      ? undefined
      : { kind: 'folder', key, allowed: takes(placed, target) };
  };
  const startDrag = (event: ReactPointerEvent, item: TreeNode) => {
    event.preventDefault();
    event.stopPropagation();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // The pointer is no longer active, or the event is synthetic.
    }
    ghostAt.current = { x: event.clientX, y: event.clientY };
    setDragging({
      item,
      placed: { item, ancestors: pathIds },
      pointerId: event.pointerId,
    });
  };
  /** The label that follows the finger, moved directly so that a move renders no list. */
  const ghost = useRef<HTMLDivElement>(null);
  /** Where the label is now, which a render of the list keeps. */
  const ghostAt = useRef({ x: 0, y: 0 });
  const dragOn = (event: ReactPointerEvent) => {
    if (dragging?.pointerId !== event.pointerId) {
      return;
    }
    ghostAt.current = { x: event.clientX, y: event.clientY };
    const node = ghost.current;
    if (node !== null) {
      node.style.left = `${String(event.clientX + 12)}px`;
      node.style.top = `${String(event.clientY + 12)}px`;
    }
    // The list renders again only when the target under the pointer changes, also to none.
    const over = overAt(dragging, event.clientX, event.clientY);
    if (!sameOver(over, dragging.over)) {
      setDragging({ ...dragging, over });
    }
  };
  const drop = (event: ReactPointerEvent) => {
    if (dragging?.pointerId !== event.pointerId) {
      return;
    }
    setDragging(undefined);
    const over = overAt(dragging, event.clientX, event.clientY);
    if (over?.kind === 'outside') {
      outside?.drop(dragging.item, over.action, event.clientX, event.clientY);
      return;
    }
    const target = over?.allowed === true ? folderOf(over.key) : undefined;
    if (target !== undefined) {
      move([dragging.placed], target);
    }
  };

  const clearPress = () => {
    if (press.current !== undefined) {
      window.clearTimeout(press.current.timer);
      press.current = undefined;
    }
  };
  // A press under way ends with the folder view, before its long press would open a menu.
  useEffect(() => clearPress, []);
  /** The items whose rows the folder view shows: none while a failure is in their place. */
  const shown = failed === undefined ? items : undefined;
  /** Whether an item's row shows its drag handle. */
  const hasHandle = useCallback((item: TreeNode) => canEdit && canMove(item), [canEdit]);
  // A drag whose handle went ends without a move, its label and marker with it (#413), however
  // the handle went: the item left the list, as a read after someone else's edit makes it go;
  // the folder is gone, as after someone else deleted it, so the list gave way to what its read
  // says; or the user may no longer move it, as when the role became reader during the
  // drag. A browser sends the loss of the capture of a removed handle to the document, so the
  // handle's own events never end the drag; the condition is the one that renders the handle. A
  // drag also ends so when the folder could not be read again, and the handles wait (#596).
  useEffect(() => {
    if (dragging === undefined) {
      return;
    }
    const row = shown?.find((each) => each.id === dragging.item.id);
    if (kept || row === undefined || !hasHandle(row)) {
      setDragging(undefined);
    }
  }, [dragging, hasHandle, shown, kept]);
  /** The menu of an item at a point, or at its row when the keys asked for it (no point). */
  const openMenu = (event: ReactMouseEvent, item: TreeNode) => {
    const box = event.currentTarget.getBoundingClientRect();
    const fromKeys = event.clientX === 0 && event.clientY === 0;
    setMenu({
      at: fromKeys ? { x: box.left, y: box.bottom } : { x: event.clientX, y: event.clientY },
      item,
    });
  };
  /** The menu of an item, which moves it, or shows its sheet. */
  const menuEntries = (item: TreeNode): MenuEntry[] => [
    ...(canEdit && canMove(item)
      ? [{ id: 'moveTo', label: t('touch.object.moveTo'), disabled: kept }]
      : []),
    { id: 'details', label: t('touch.browse.detailsEntry') },
  ];
  const rowPress = {
    onPointerDown: (event: ReactPointerEvent, item: TreeNode) => {
      if (event.pointerType === 'mouse') {
        return;
      }
      clearPress();
      const at = { x: event.clientX, y: event.clientY };
      press.current = {
        pointerId: event.pointerId,
        ...at,
        timer: window.setTimeout(() => {
          press.current = undefined;
          longPressed.current = true;
          keepBrowserMenuAway();
          setMenu({ at, item });
        }, LONG_PRESS_MS),
      };
    },
    onPointerMove: (event: ReactPointerEvent) => {
      const current = press.current;
      if (
        current?.pointerId === event.pointerId &&
        Math.hypot(event.clientX - current.x, event.clientY - current.y) > TAP_TOLERANCE
      ) {
        clearPress();
      }
    },
    onPointerEnd: () => {
      clearPress();
    },
  };

  const rowOf = (item: TreeNode) => {
    const inside = foundInside?.get(item.id);
    return (
      <>
        {hasHandle(item) ? (
          <button
            type="button"
            className={cls('dragHandle')}
            disabled={kept}
            aria-label={t('touch.browse.drag', { name: item.text })}
            onPointerDown={(event) => {
              startDrag(event, item);
            }}
            onPointerMove={dragOn}
            onPointerUp={drop}
            onPointerCancel={() => {
              setDragging(undefined);
            }}
            onLostPointerCapture={(event) => {
              // A capture lost without the release ends the drag without a move.
              if (dragging?.pointerId === event.pointerId) {
                setDragging(undefined);
              }
            }}
          >
            <span aria-hidden="true">⠿</span>
          </button>
        ) : null}
        <button
          type="button"
          className={cls(
            'row',
            item.usedInViews === false ? 'unused' : undefined,
            shownViewpoint !== undefined && isOutsideViewpoint(item, shownViewpoint)
              ? 'outside'
              : undefined,
            marked.has(item.id) ? 'marked' : undefined,
          )}
          aria-current={marked.has(item.id) ? 'true' : undefined}
          data-drop={item.kind === 'folder' ? `row:${item.id}` : undefined}
          data-over={folderOver(dragging, `row:${item.id}`)}
          onPointerDown={(event) => {
            rowPress.onPointerDown(event, item);
          }}
          onPointerMove={rowPress.onPointerMove}
          onPointerUp={rowPress.onPointerEnd}
          onPointerCancel={rowPress.onPointerEnd}
          onContextMenu={(event) => {
            event.preventDefault();
            // A finger's long press opened the menu already.
            if (longPressed.current) {
              return;
            }
            // The browser's own long press of a finger still down, before the timer: it is
            // the long press, whose release opens nothing.
            if (press.current !== undefined) {
              clearPress();
              longPressed.current = true;
              keepBrowserMenuAway();
            }
            openMenu(event, item);
          }}
          onClick={() => {
            if (longPressed.current) {
              longPressed.current = false;
              return;
            }
            if (item.kind === 'folder') {
              go([...path, item]);
            } else {
              onChoose(item, false);
            }
          }}
        >
          <ClassIcon type={item.type} className={cls('listIcon')} />
          <span className={cls('rowText')}>{item.text}</span>
          {inside === undefined ? null : (
            <span className={cls('rowAside')}>
              {t('touch.browse.foundInside', { count: inside })}
            </span>
          )}
          {item.kind === 'folder' ? <span aria-hidden="true">›</span> : null}
        </button>
        {item.kind === 'folder' || item.kind === 'view' ? (
          <button
            type="button"
            className={cls('barButton')}
            aria-label={t('touch.browse.details', { name: item.text })}
            onClick={() => {
              onChoose(item, true);
            }}
          >
            <span aria-hidden="true">⋯</span>
          </button>
        ) : null}
      </>
    );
  };

  return (
    <>
      {/* Above what scrolls, so that the path, onto which a row is dragged too, and how many matches
          there are stay in sight in a long folder. */}
      <div className={cls('browseHead')}>
        <nav className={cls('crumbs')} aria-label={t('touch.browse.path')}>
          <button
            type="button"
            className={cls('crumb')}
            aria-current={folder === undefined ? 'page' : undefined}
            onClick={() => {
              go([]);
            }}
          >
            {t('touch.browse.model')}
          </button>
          {path.map((each, index) => (
            <span key={each.id} className={cls('crumbItem')}>
              <span aria-hidden="true">›</span>
              <button
                type="button"
                className={cls('crumb')}
                aria-current={index === path.length - 1 ? 'page' : undefined}
                data-drop={`crumb:${String(index)}`}
                data-over={folderOver(dragging, `crumb:${String(index)}`)}
                onClick={() => {
                  go(path.slice(0, index + 1));
                }}
              >
                {each.label}
              </button>
            </span>
          ))}
        </nav>
        {canEdit && folder !== undefined && entries.length > 0 ? (
          <button
            type="button"
            className={cls('action')}
            disabled={kept}
            aria-haspopup="menu"
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              setNewAt({ x: box.left, y: box.bottom });
            }}
          >
            {t('touch.browse.new')}
          </button>
        ) : null}
      </div>
      {revealFailed ? (
        <p role="alert" className={cls('error', 'pickerNote')}>
          {t('touch.browse.revealFailed')}
        </p>
      ) : null}
      {found === undefined ? null : (
        <p role="status" className={cls('muted', 'pickerNote')}>
          {t('touch.browse.found', { count: found.count })}
          {found.model ? ` ${t('touch.browse.foundModel')}` : ''}
        </p>
      )}
      <div ref={setScroller} className={cls('pickerBody')}>
        {failed !== undefined ? (
          <p role="alert" className={cls('error', 'pickerNote')}>
            {t('touch.browse.failed', { message: failed.message })}
          </p>
        ) : shown === undefined ? (
          <p role="status" className={cls('muted', 'pickerNote')}>
            {t('touch.browse.loading')}
          </p>
        ) : shown.length === 0 ? (
          <p className={cls('muted', 'pickerNote')}>{t('touch.browse.empty')}</p>
        ) : (
          <VirtualRows
            rows={shown}
            scroller={scroller}
            label={folder === undefined ? t('touch.browse.model') : folder.label}
            rowOf={rowOf}
            // The handle under the finger holds the drag.
            held={dragging?.item.id}
            toShow={toShow}
            onShown={onShown}
          />
        )}
        <NotReadAgain unanswered={unanswered} />
        {dragging === undefined ? null : (
          <div
            ref={ghost}
            className={cls('dragGhost')}
            style={{ left: ghostAt.current.x + 12, top: ghostAt.current.y + 12 }}
            data-over={dragging.over?.kind === 'outside' ? 'true' : undefined}
            aria-hidden="true"
          >
            {dragging.item.text}
            {dragging.over?.kind === 'outside' ? (
              <span className={cls('dragAction')}>
                {dragging.over.action === 'view'
                  ? t('touch.browse.dropOnView')
                  : t('touch.browse.dropGenerate')}
              </span>
            ) : null}
          </div>
        )}
        <PointMenu
          at={menu?.at}
          label={t('touch.edit.actionsOf', { name: menu?.item.text ?? '' })}
          entries={menu === undefined ? [] : menuEntries(menu.item)}
          onAction={(id) => {
            longPressed.current = false;
            if (menu === undefined) {
              return;
            }
            if (id === 'moveTo') {
              onMoveTo(menu.item);
            } else {
              onChoose(menu.item, true);
            }
          }}
          onClose={() => {
            longPressed.current = false;
            setMenu(undefined);
          }}
        />
        <PointMenu
          at={newAt}
          label={t('touch.browse.new')}
          entries={kept ? entries.map((entry) => ({ ...entry, disabled: true })) : entries}
          onAction={(id) => {
            if (folder !== undefined) {
              const label = entries.find((entry) => entry.id === id)?.label ?? '';
              onNew(
                id as NewId,
                { id: folder.id, path: path.slice(0, -1).map((each) => each.id) },
                label,
              );
            }
          }}
          onClose={() => {
            setNewAt(undefined);
          }}
        />
      </div>
    </>
  );
}
