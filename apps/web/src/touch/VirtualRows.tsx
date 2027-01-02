// A list of the touch shell of which only the rows in sight, and a few beside them, are in the page
// (#280), so that thousands of rows scroll and filter on a phone: all views in the view picker, and a
// folder of the folder view (#307).

import { defaultRangeExtractor, useVirtualizer, type Range } from '@tanstack/react-virtual';
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { useRowKeys } from '../model/rowKeys.ts';
import { cls } from './classes.ts';

/** The height of a row before it is measured: a target of 44 px and its border. */
const ROW_HEIGHT = 48;
const estimateRow = () => ROW_HEIGHT;
const idOf = ({ id }: { readonly id: string }) => id;

/**
 * The rows, as a list of which only those in sight of `scroller` and a few beside them are in the page.
 * The list may lie below a `head`, such as notes in the same scroller, whose height the virtualiser takes
 * as its margin: it is measured whenever `head` changes size, also as an element in it comes or goes. A row
 * that holds the focus stays in the page while it scrolls out of sight, so that the focus stays on it.
 */
export function VirtualRows<Row extends { readonly id: string }>({
  rows,
  scroller,
  head,
  label,
  rowOf,
  held,
  toShow,
  onShown,
}: {
  rows: readonly Row[];
  scroller: HTMLElement | null;
  /** What lies above the list in `scroller`, if anything. */
  head?: HTMLElement | null | undefined;
  label: string;
  rowOf: (row: Row) => ReactNode;
  /** The ID of a row that stays in the page too, such as one whose handle a pointer drags. */
  held?: string | undefined;
  /** The ID of a row that comes to the middle of what is in sight once it is in the list. */
  toShow?: string | undefined;
  /** It came there, and the user may scroll away from it. */
  onShown?: (() => void) | undefined;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [margin, setMargin] = useState(0);
  useLayoutEffect(() => {
    const element = list.current;
    if (
      scroller === null ||
      head == null ||
      element === null ||
      typeof ResizeObserver === 'undefined'
    ) {
      return undefined;
    }
    const observer = new ResizeObserver(() => {
      const top =
        element.getBoundingClientRect().top -
        scroller.getBoundingClientRect().top -
        scroller.clientTop +
        scroller.scrollTop;
      setMargin((current) => (Math.abs(current - top) < 1 ? current : top));
    });
    // A new observation reports the size at once, so the margin is measured now too.
    observer.observe(head, { box: 'border-box' });
    return () => {
      observer.disconnect();
    };
  }, [scroller, head]);
  const places = useMemo(() => new Map(rows.map((row, index) => [row.id, index])), [rows]);
  const [focused, setFocused] = useState<string | undefined>(undefined);
  const rangeExtractor = useCallback(
    (range: Range) => {
      const indexes = new Set(defaultRangeExtractor(range));
      for (const id of [focused, held]) {
        const place = id === undefined ? undefined : places.get(id);
        if (place !== undefined) {
          indexes.add(place);
        }
      }
      return [...indexes].sort((a, b) => a - b);
    },
    [focused, held, places],
  );
  const getItemKey = useRowKeys(rows, idOf);
  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller,
    estimateSize: estimateRow,
    getItemKey,
    rangeExtractor,
    overscan: 10,
    scrollMargin: margin,
  });
  const placeToShow = toShow === undefined ? undefined : places.get(toShow);
  useLayoutEffect(() => {
    if (placeToShow !== undefined && scroller !== null) {
      virtual.scrollToIndex(placeToShow, { align: 'center' });
      onShown?.();
    }
  }, [placeToShow, scroller, virtual, onShown]);
  return (
    <ul
      ref={list}
      className={cls('rows', 'virtualRows')}
      aria-label={label}
      style={{ height: virtual.getTotalSize() }}
      onFocus={(event) => {
        const row = event.target.closest('li');
        setFocused(rows[Number(row?.dataset.index)]?.id);
      }}
      onBlur={(event) => {
        if (
          !(event.relatedTarget instanceof Node) ||
          !event.currentTarget.contains(event.relatedTarget)
        ) {
          setFocused(undefined);
        }
      }}
    >
      {virtual.getVirtualItems().map((item) => {
        const row = rows[item.index];
        return row === undefined ? null : (
          <li
            key={item.key}
            data-index={item.index}
            ref={virtual.measureElement}
            className={cls('pickRow', 'virtualRow')}
            // The list's size and the row's place in it, as most of its rows are not in the page.
            aria-setsize={rows.length}
            aria-posinset={item.index + 1}
            style={{ transform: `translateY(${String(item.start - margin)}px)` }}
          >
            {rowOf(row)}
          </li>
        );
      })}
    </ul>
  );
}
