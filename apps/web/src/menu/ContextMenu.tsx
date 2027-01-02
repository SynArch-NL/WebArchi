// A context menu, as Archi's menus behave on the desktop: it opens at the pointer or at the item
// it is for, its first enabled item takes the focus, the arrow keys move through the enabled items
// (and open and close a submenu), Enter or Space chooses, and Escape, a press elsewhere, or
// leaving the window closes it and gives the focus back. The pointer opens a submenu by going to
// its item, and a press on that item opens it or leaves it open, and chooses nothing. Each item may
// show its key, as Archi's menus show their accelerators. It keeps the entries it opened with until
// it closes, as Archi fills a menu when it shows (a MenuManager with `setRemoveAllWhenShown`, as in
// TreeModelView's hookContextMenu), so nothing moves under the pointer while it is open.
//
// A menu that asks a question (`asks`), which an edit waits for, takes its turn with the other questions
// of the page (`useTurnToAsk`, #644): it waits for a modal dialog that asks something too, and steps
// aside for one that opens later.

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';

import { useBackLayer } from '../shells/backLayers.tsx';
import styles from './ContextMenu.module.css';
import { useTurnToAsk } from './turnToAsk.ts';

export interface MenuAction {
  readonly kind: 'action';
  readonly id: string;
  readonly label: string;
  /** The key that does the same, as the menu shows it, such as Ctrl+Shift+O. */
  readonly keys?: string;
  readonly disabled?: boolean;
  /** An icon class of the app's icons, such as BusinessActor. */
  readonly icon?: string;
  /** A setting that is on or off, shown with a check mark, as Archi's Snap to Grid. */
  readonly checked?: boolean;
  /**
   * One choice of several, the chosen one shown with a dot, as Archi's Connection Router ▸ Manual
   * and Manhattan; with `checked`.
   */
  readonly radio?: boolean;
}

export interface MenuSubmenu {
  readonly kind: 'submenu';
  readonly id: string;
  readonly label: string;
  /** An icon class of the app's icons, as for an action. */
  readonly icon?: string;
  readonly entries: readonly MenuEntry[];
}

export interface MenuSeparator {
  readonly kind: 'separator';
}

export type MenuEntry = MenuAction | MenuSubmenu | MenuSeparator;

export interface ContextMenuProps {
  readonly label: string;
  /** The entries as they are when the menu opens; it shows no later ones while it is open. */
  readonly entries: readonly MenuEntry[];
  /** Where it opens, in the coordinates of the window. */
  readonly at: { readonly x: number; readonly y: number };
  readonly onChoose: (id: string) => void;
  readonly onClose: () => void;
  /** Renders an icon before a label. */
  readonly icon?: (type: string) => React.ReactNode;
  /**
   * The menu asks what an edit waits for, and the user did not open it: it shows in its turn. The press
   * that answers another question, which has nothing to do with it, would close it as a press elsewhere
   * does, and under a dialog it could not be used.
   */
  readonly asks?: boolean;
}

const isChoosable = (entry: MenuEntry): entry is MenuAction | MenuSubmenu =>
  entry.kind !== 'separator' && !(entry.kind === 'action' && entry.disabled === true);

/** The place of the first entry that can be chosen, or -1 in a list without one. */
const firstOf = (entries: readonly MenuEntry[]) => entries.findIndex(isChoosable);

/**
 * A path through the menu: the place of an entry in each list, from the menu itself through the
 * submenus that lead to it.
 */
type Path = readonly number[];

/** The entries of the list that a path leads to: the menu itself, or a submenu. */
const listAt = (entries: readonly MenuEntry[], above: Path) =>
  above.reduce<readonly MenuEntry[]>((list, index) => {
    const entry = list[index];
    return entry?.kind === 'submenu' ? entry.entries : [];
  }, entries);

/** The menu at a place of the window, with its submenus, until it closes. */
export function ContextMenu({ label, at, onChoose, onClose, icon, ...props }: ContextMenuProps) {
  const asks = props.asks === true;
  const { isTurn: shows, over } = useTurnToAsk(asks);
  // In the touch shell, back closes the menu (#220).
  useBackLayer(shows, onClose);
  // The entries of the opening. A caller may compute them again while the menu is open, from state
  // that changes meanwhile: the model tree offers Expand once it has read the model's folders. An
  // entry added or removed would move the items under the pointer, and the path, which goes by the
  // places of the entries, would lead to others: Import ▸ open instead of the Export ▸ that was
  // opened.
  const [entries] = useState(props.entries);
  // The one state of the menu (#626): the active entry of every list that shows. The submenu of an
  // entry is open when the path goes on after it, and the last entry has the focus and takes the
  // keys. So no list can be left with keys that it does not take.
  const [path, setPath] = useState<Path>(() => [firstOf(entries)]);
  // What had the focus when the menu showed first, and not what had it in a dialog before that. When that
  // was nothing, or went meanwhile, with a dialog that the menu lay over, it is what that dialog gave the
  // focus back to. An entry of the menu itself can stand here for nothing: it goes with the menu.
  const opener = useRef<Element | null>(null);
  if (shows && typeof document !== 'undefined') {
    const { activeElement, body } = document;
    if (opener.current?.isConnected !== true || opener.current === body) {
      opener.current = activeElement;
    }
  }
  const root = useRef<HTMLDivElement>(null);

  // A press outside the menu, or the window losing the focus, closes it.
  useEffect(() => {
    if (!shows) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || root.current?.contains(event.target) !== true) {
        onClose();
      }
    };
    const onBlur = () => {
      onClose();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('resize', onBlur);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('resize', onBlur);
    };
  }, [onClose, shows]);

  const close = (restoreFocus: boolean) => {
    onClose();
    if (restoreFocus && opener.current instanceof HTMLElement) {
      opener.current.focus();
    }
  };
  const entryAt = (to: Path) => listAt(entries, to.slice(0, -1))[to.at(-1) ?? -1];
  /** Goes to an entry. Its submenu opens, or stays as it is when it is open; any other closes. */
  const goTo = (to: Path) => {
    const entry = entryAt(to);
    if (entry === undefined || !isChoosable(entry)) {
      return;
    }
    setPath((now) => {
      const isOn = to.every((index, level) => now[level] === index);
      if (entry.kind === 'action') {
        return isOn ? now : to;
      }
      return isOn && now.length > to.length ? now : [...to, firstOf(entry.entries)];
    });
  };
  /** Chooses an entry, by a press or a key; on a submenu that only goes to it. */
  const choose = (to: Path) => {
    const entry = entryAt(to);
    if (entry?.kind === 'action' && isChoosable(entry)) {
      close(true);
      onChoose(entry.id);
    } else {
      goTo(to);
    }
  };

  const onKeyDown = (event: ReactKeyboardEvent) => {
    // The keys of an open menu stay in it: React passes them on to the component that renders the
    // menu, such as the model tree, whose Delete or F2 would act behind the menu.
    event.stopPropagation();
    // They go to the last list, whichever item of the menu has the focus.
    const above = path.slice(0, -1);
    const choosable = listAt(entries, above).flatMap((entry, index) =>
      isChoosable(entry) ? [index] : [],
    );
    const move = (index: number | undefined) => {
      if (index !== undefined) {
        setPath([...above, index]);
      }
    };
    const step = (by: number) => {
      const from = choosable.indexOf(path.at(-1) ?? -1);
      move(choosable[(from + by + choosable.length) % choosable.length]);
    };
    switch (event.key) {
      case 'ArrowDown':
        step(1);
        break;
      case 'ArrowUp':
        step(-1);
        break;
      case 'Home':
        move(choosable[0]);
        break;
      case 'End':
        move(choosable.at(-1));
        break;
      case 'ArrowRight':
        goTo(path);
        break;
      case 'ArrowLeft':
        if (above.length > 0) {
          setPath(above);
        }
        break;
      case 'Enter':
      case ' ':
        choose(path);
        break;
      case 'Escape':
        if (above.length > 0) {
          setPath(above);
        } else {
          close(true);
        }
        break;
      case 'Tab':
        close(false);
        return;
      default:
        return;
    }
    event.preventDefault();
  };

  if (!shows) {
    return null;
  }
  return createPortal(
    <div
      ref={root}
      onKeyDown={onKeyDown}
      // The path alone gives the focus: a press would give it to the item that it meets, or take
      // it from the menu on a separator.
      onMouseDown={(event) => {
        event.preventDefault();
      }}
    >
      <MenuList
        label={label}
        entries={entries}
        at={at}
        above={[]}
        path={path}
        onPoint={goTo}
        onPress={choose}
        {...(icon === undefined ? {} : { icon })}
      />
    </div>,
    // Inside or over a modal dialog, the menu goes into the dialog: what lies outside it is inert.
    (asks ? over : opener.current?.closest('dialog[open]')) ?? document.body,
  );
}

/** Where a list lies in the window. */
interface Place {
  readonly x?: number;
  readonly y: number;
  /** In place of `x`: how far it ends before the right edge of the window. */
  readonly right?: number;
  /** Whether a submenu went to the left of its item; its own submenus go on to that side. */
  readonly leftward?: boolean;
  /** The room that it has where it lies, when it may need more. */
  readonly maxHeight?: number;
}

/** A coordinate at which something of a size lies within the window, which ends at `end`. */
const within = (from: number, size: number, end: number) => Math.max(0, Math.min(from, end - size));

/**
 * Where a submenu goes: beside its item, on the side to which its parent went or else on the other.
 * Where neither side has room, below or above the item, as high as the room there. So it never lies
 * over its item, where the pointer is that opened it, and a press there meets the item (#626).
 */
function besideItem(item: DOMRect, { width, height }: DOMRect, leftward: boolean): Place {
  const { innerWidth, innerHeight } = window;
  const fitsRight = item.right + width <= innerWidth;
  const fitsLeft = item.left >= width;
  if (fitsRight || fitsLeft) {
    const goesLeft = fitsLeft && (leftward || !fitsRight);
    const x = goesLeft ? item.left - width : item.right;
    return { x, y: within(item.top, height, innerHeight), leftward: goesLeft };
  }
  // By its right edge, as a list that is higher than its room gets a scroll bar, which makes it wider.
  const right = innerWidth - width - within(item.right, width, innerWidth);
  const roomBelow = innerHeight - item.bottom;
  return height <= roomBelow || roomBelow >= item.top
    ? { right, y: item.bottom, leftward, maxHeight: roomBelow }
    : { right, y: Math.max(0, item.top - height), leftward, maxHeight: item.top };
}

interface MenuListProps extends Pick<ContextMenuProps, 'label' | 'entries' | 'at' | 'icon'> {
  /** The item of a submenu, beside which it opens; the menu itself opens at `at`. */
  readonly item?: () => HTMLElement | null | undefined;
  /** Whether the list that the submenu's item is in went to the left of its own item. */
  readonly leftward?: boolean;
  /** The path to this list, and the path of the menu. */
  readonly above: Path;
  readonly path: Path;
  /** The pointer came to an entry, and a press on one. */
  readonly onPoint: (to: Path) => void;
  readonly onPress: (to: Path) => void;
}

/** The menu itself or a submenu, with the submenu that is open in it. */
function MenuList(props: MenuListProps) {
  const { label, entries, at, icon, item, leftward = false, above, path } = props;
  const { onPoint, onPress } = props;
  const list = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLElement | null)[]>([]);
  const [place, setPlace] = useState<Place>(at);
  const active = path[above.length] ?? -1;
  const isLast = path.length === above.length + 1;
  const submenu = isLast ? undefined : entries[active];

  // Within the window: a menu that does not fit to the right or below opens to the left or above.
  useLayoutEffect(() => {
    if (list.current === null) {
      return;
    }
    const size = list.current.getBoundingClientRect();
    const box = item?.()?.getBoundingClientRect();
    setPlace(
      box === undefined
        ? {
            x: within(at.x, size.width, window.innerWidth),
            y: within(at.y, size.height, window.innerHeight),
          }
        : besideItem(box, size, leftward),
    );
    // Only where it opens decides.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at.x, at.y]);

  // The last entry of the path has the focus; in a list without one that can be chosen, the list.
  useLayoutEffect(() => {
    if (isLast) {
      (items.current[active] ?? list.current)?.focus();
    }
  }, [active, isLast]);

  return (
    <>
      <div
        ref={list}
        role="menu"
        tabIndex={-1}
        aria-label={label}
        className={styles.menu}
        style={{
          left: place.x,
          right: place.right,
          top: place.y,
          maxHeight: place.maxHeight,
        }}
        onContextMenu={(event) => {
          event.preventDefault();
        }}
      >
        {entries.map((entry, index) =>
          entry.kind === 'separator' ? (
            <div key={`separator-${String(index)}`} role="separator" className={styles.separator} />
          ) : (
            <div
              key={entry.id}
              ref={(element) => {
                items.current[index] = element;
              }}
              role={
                entry.kind === 'action' && entry.checked !== undefined
                  ? entry.radio === true
                    ? 'menuitemradio'
                    : 'menuitemcheckbox'
                  : 'menuitem'
              }
              tabIndex={index === active ? 0 : -1}
              aria-checked={
                entry.kind === 'action' && entry.checked !== undefined ? entry.checked : undefined
              }
              aria-disabled={entry.kind === 'action' && entry.disabled === true ? true : undefined}
              aria-haspopup={entry.kind === 'submenu' ? 'menu' : undefined}
              aria-expanded={
                entry.kind === 'submenu' ? submenu !== undefined && index === active : undefined
              }
              className={styles.item}
              data-active={index === active || undefined}
              // A move, not an arrival: the browser also tells of an arrival when a submenu closes
              // over a pointer that rests, and React tells of none when what was under the pointer
              // has just gone, as the "Reading…" of the model tree (#626).
              onPointerMove={() => {
                onPoint([...above, index]);
              }}
              onClick={() => {
                onPress([...above, index]);
              }}
            >
              <span className={styles.icon} aria-hidden="true">
                {entry.kind === 'action' && entry.checked === true
                  ? entry.radio === true
                    ? '•'
                    : '✓'
                  : entry.icon !== undefined
                    ? icon?.(entry.icon)
                    : null}
              </span>
              <span className={styles.label}>{entry.label}</span>
              <span className={styles.keys}>
                {entry.kind === 'action' ? (entry.keys ?? '') : '▸'}
              </span>
            </div>
          ),
        )}
      </div>
      {submenu?.kind === 'submenu' ? (
        <MenuList
          {...props}
          key={submenu.id}
          label={submenu.label}
          entries={submenu.entries}
          item={() => items.current[active]}
          leftward={place.leftward === true}
          above={[...above, active]}
        />
      ) : null}
    </>
  );
}
