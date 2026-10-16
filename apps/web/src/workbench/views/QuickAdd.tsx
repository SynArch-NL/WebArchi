// Quick Add (Archi's NewElementHandler, Shift+A over a view): a popup at the pointer with a filter
// and the entries of `quickAddEntries`, the element types that the viewpoint allows in the
// palette's order, a Junction, and Note, Group, and Legend. Typing filters the entries as
// `quickAddMatch` does, with the matching parts in bold, and selects the first. The arrows move
// between the filter and the list, round at its ends; Enter in the filter adds the only entry left,
// Enter in the list or a double click adds the one selected. Escape, or the focus leaving the
// popup, closes it. At most 15 entries show at once; the rest scroll.

import {
  getViewpoint,
  quickAddEntries,
  quickAddLabel,
  quickAddMatch,
  type MatchedPart,
  type QuickAddEntry,
} from '@webarchi/core';
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';

import { ClassIcon } from '../../icons.tsx';
import styles from './QuickAdd.module.css';

/** The icon of an entry, as the palette shows it. */
const iconOf = (entry: QuickAddEntry) =>
  entry.kind === 'element'
    ? entry.elementType
    : entry.kind === 'object'
      ? entry.eClass
      : 'DiagramModelLegend';

const keyOf = (entry: QuickAddEntry) =>
  entry.kind === 'element' ? entry.elementType : entry.kind === 'object' ? entry.eClass : 'legend';

/** A label with the parts that the filter matches in bold (StyledStringHighlighter). */
function highlighted(label: string, parts: readonly MatchedPart[]): ReactNode[] {
  const nodes: ReactNode[] = [];
  let at = 0;
  for (const part of parts) {
    if (part.start > at) {
      nodes.push(label.slice(at, part.start));
    }
    nodes.push(<b key={part.start}>{label.slice(part.start, part.end)}</b>);
    at = part.end;
  }
  if (at < label.length) {
    nodes.push(label.slice(at));
  }
  return nodes;
}

export function QuickAdd({
  at,
  viewpoint,
  onChoose,
  onClose,
}: {
  /** Where the pointer was, in the window. */
  readonly at: { readonly x: number; readonly y: number };
  /** The view's viewpoint, which limits the element types. */
  readonly viewpoint: string | undefined;
  readonly onChoose: (entry: QuickAddEntry) => void;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState('');
  const [chosen, setChosen] = useState(0);
  const [place, setPlace] = useState(at);
  const popup = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const listId = useId();

  const entries = useMemo(() => quickAddEntries(getViewpoint(viewpoint)), [viewpoint]);
  const shown = useMemo(
    () =>
      entries.flatMap((entry) => {
        const label = entry.kind === 'legend' ? t('views.palette.legend') : quickAddLabel(entry);
        const parts = quickAddMatch(filter, label);
        return parts === undefined ? [] : [{ entry, label, parts }];
      }),
    [entries, filter, t],
  );

  useEffect(() => {
    field.current?.focus();
  }, []);
  // Kept within the window, as Archi keeps the popup on the monitor.
  useLayoutEffect(() => {
    const box = popup.current?.getBoundingClientRect();
    if (box === undefined) {
      return;
    }
    setPlace({
      x: Math.max(0, Math.min(at.x, window.innerWidth - box.width)),
      y: Math.max(0, Math.min(at.y, window.innerHeight - box.height)),
    });
  }, [at]);
  useEffect(() => {
    list.current
      ?.querySelector(`[data-index="${String(chosen)}"]`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [chosen]);

  const choose = (index: number) => {
    const item = shown[index];
    if (item !== undefined) {
      onChoose(item.entry);
    }
  };
  const onFieldKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (shown.length > 0) {
        setChosen(event.key === 'ArrowDown' ? 0 : shown.length - 1);
        list.current?.focus();
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (shown.length === 1) {
        choose(0);
      }
    }
  };
  const onListKey = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (chosen >= shown.length - 1) {
        setChosen(0);
        field.current?.focus();
      } else {
        setChosen(chosen + 1);
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (chosen <= 0) {
        field.current?.focus();
      } else {
        setChosen(chosen - 1);
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(chosen);
    }
  };

  return (
    <div
      ref={popup}
      className={styles.popup}
      style={{ left: place.x, top: place.y }}
      role="dialog"
      aria-label={t('views.quickAdd.title')}
      onKeyDown={(event) => {
        // The keys of the popup stay in it, away from the view's.
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
      onBlur={(event) => {
        if (!popup.current?.contains(event.relatedTarget)) {
          onClose();
        }
      }}
    >
      <input
        ref={field}
        className={styles.filter}
        value={filter}
        placeholder={t('views.quickAdd.filter')}
        aria-label={t('views.quickAdd.filter')}
        aria-controls={listId}
        onChange={(event) => {
          setFilter(event.target.value);
          setChosen(0);
        }}
        onKeyDown={onFieldKey}
      />
      <ul
        ref={list}
        id={listId}
        className={styles.list}
        role="listbox"
        aria-label={t('views.quickAdd.title')}
        tabIndex={-1}
        aria-activedescendant={shown.length === 0 ? undefined : `${listId}-${String(chosen)}`}
        onKeyDown={onListKey}
      >
        {shown.map(({ entry, label, parts }, index) => (
          <li
            key={keyOf(entry)}
            id={`${listId}-${String(index)}`}
            data-index={index}
            role="option"
            aria-selected={index === chosen}
            className={styles.item}
            onClick={() => {
              setChosen(index);
            }}
            onDoubleClick={() => {
              choose(index);
            }}
          >
            <ClassIcon type={iconOf(entry)} />
            <span>{highlighted(label, parts)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
