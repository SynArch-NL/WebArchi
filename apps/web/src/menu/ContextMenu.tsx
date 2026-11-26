// A context menu, as Archi's menus behave on the desktop: it opens at the pointer or at the item
// it is for, its first enabled item takes the focus, the arrow keys move through the enabled items
// (and open and close a submenu), Enter or Space chooses, and Escape, a press elsewhere, or
// leaving the window closes it and gives the focus back. Each item may show its key, as Archi's
// menus show their accelerators. It keeps the entries it opened with until it closes, as Archi
// fills a menu when it shows (a MenuManager with `setRemoveAllWhenShown`, as in TreeModelView's
// hookContextMenu), so nothing moves under the pointer while it is open.

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';

import { useBackLayer } from '../shells/backLayers.tsx';
import styles from './ContextMenu.module.css';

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
}

const isChoosable = (entry: MenuEntry): entry is MenuAction | MenuSubmenu =>
  entry.kind !== 'separator' && !(entry.kind === 'action' && entry.disabled === true);

/** The menu at a place of the window, with its submenus, until it closes. */
export function ContextMenu(props: ContextMenuProps) {
  const { onClose } = props;
  // In the touch shell, back closes the menu (#220).
  useBackLayer(true, onClose);
  // The entries of the opening. A caller may compute them again while the menu is open, from state
  // that changes meanwhile: the model tree offers Expand once it has read the model's folders. An
  // entry added or removed would move the items under the pointer, and the item in focus and the
  // open submenu, which a list keeps by their place, would become others: Import ▸ open instead of
  // the Export ▸ that was opened.
  const [entries] = useState(props.entries);
  const opener = useRef<Element | null>(null);
  if (opener.current === null && typeof document !== 'undefined') {
    opener.current = document.activeElement;
  }
  const root = useRef<HTMLDivElement>(null);

  // A press outside the menu, or the window losing the focus, closes it.
  useEffect(() => {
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
  }, [onClose]);

  const close = useCallback(
    (restoreFocus: boolean) => {
      onClose();
      if (restoreFocus && opener.current instanceof HTMLElement) {
        opener.current.focus();
      }
    },
    [onClose],
  );

  return createPortal(
    <div ref={root}>
      <MenuList
        {...props}
        entries={entries}
        level={0}
        onCloseAll={close}
        onCloseLevel={() => {
          close(true);
        }}
      />
    </div>,
    // Inside a modal dialog, the menu goes into the dialog: what lies outside it is inert.
    (opener.current instanceof Element ? opener.current.closest('dialog[open]') : null) ??
      document.body,
  );
}

interface MenuListProps extends Omit<ContextMenuProps, 'onClose'> {
  readonly level: number;
  readonly onCloseAll: (restoreFocus: boolean) => void;
  /** Closes this list: the whole menu at the top, or only the submenu. */
  readonly onCloseLevel: () => void;
}

function MenuList({
  label,
  entries,
  at,
  onChoose,
  level,
  onCloseAll,
  onCloseLevel,
  icon,
}: MenuListProps) {
  const list = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(at);
  const [active, setActive] = useState(() => entries.findIndex(isChoosable));
  const [open, setOpen] = useState<{ index: number; at: { x: number; y: number } } | undefined>();
  const items = useRef<(HTMLElement | null)[]>([]);

  // Within the window: a menu that does not fit to the right or below opens to the left or above.
  useLayoutEffect(() => {
    const element = list.current;
    if (element === null) {
      return;
    }
    const { width, height } = element.getBoundingClientRect();
    const x = Math.max(0, Math.min(at.x, window.innerWidth - width));
    const y = Math.max(0, Math.min(at.y, window.innerHeight - height));
    if (x !== position.x || y !== position.y) {
      setPosition({ x, y });
    }
    // Only where it opens decides.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at.x, at.y]);

  useEffect(() => {
    if (open === undefined) {
      items.current[active]?.focus();
    }
  }, [active, open]);

  const choosable = entries.flatMap((entry, index) => (isChoosable(entry) ? [index] : []));
  const move = (step: number) => {
    if (choosable.length === 0) {
      return;
    }
    const at = choosable.indexOf(active);
    const next = choosable[(at + step + choosable.length) % choosable.length];
    if (next !== undefined) {
      setActive(next);
    }
  };
  const openSubmenu = (index: number) => {
    const element = items.current[index];
    const box = element?.getBoundingClientRect();
    setActive(index);
    setOpen({ index, at: { x: box?.right ?? position.x, y: box?.top ?? position.y } });
  };
  const choose = (index: number) => {
    const entry = entries[index];
    if (entry === undefined || !isChoosable(entry)) {
      return;
    }
    if (entry.kind === 'submenu') {
      openSubmenu(index);
      return;
    }
    onCloseAll(true);
    onChoose(entry.id);
  };

  const onKeyDown = (event: ReactKeyboardEvent) => {
    // The keys of an open menu stay in it: React passes them on to the component that renders the
    // menu, such as the model tree, whose Delete or F2 would act behind the menu.
    event.stopPropagation();
    if (open !== undefined) {
      return;
    }
    switch (event.key) {
      case 'ArrowDown':
        move(1);
        break;
      case 'ArrowUp':
        move(-1);
        break;
      case 'Home':
        setActive(choosable[0] ?? -1);
        break;
      case 'End':
        setActive(choosable.at(-1) ?? -1);
        break;
      case 'ArrowRight':
        if (entries[active]?.kind === 'submenu') {
          openSubmenu(active);
        }
        break;
      case 'ArrowLeft':
        if (level > 0) {
          onCloseLevel();
        }
        break;
      case 'Enter':
      case ' ':
        choose(active);
        break;
      case 'Escape':
        onCloseLevel();
        break;
      case 'Tab':
        onCloseAll(false);
        return;
      default:
        return;
    }
    event.preventDefault();
  };

  const submenu = open === undefined ? undefined : entries[open.index];
  return (
    <>
      <div
        ref={list}
        role="menu"
        aria-label={label}
        className={styles.menu}
        style={{ left: position.x, top: position.y }}
        onKeyDown={onKeyDown}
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
              aria-expanded={entry.kind === 'submenu' ? open?.index === index : undefined}
              className={styles.item}
              data-active={index === active || undefined}
              onPointerEnter={() => {
                if (isChoosable(entry)) {
                  if (entry.kind === 'submenu') {
                    openSubmenu(index);
                  } else {
                    setOpen(undefined);
                    setActive(index);
                  }
                }
              }}
              onClick={() => {
                choose(index);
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
      {submenu?.kind === 'submenu' && open !== undefined ? (
        <MenuList
          label={submenu.label}
          entries={submenu.entries}
          at={open.at}
          onChoose={onChoose}
          level={level + 1}
          onCloseAll={onCloseAll}
          onCloseLevel={() => {
            setOpen(undefined);
          }}
          {...(icon === undefined ? {} : { icon })}
        />
      ) : null}
    </>
  );
}
