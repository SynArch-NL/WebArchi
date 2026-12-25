// The keys of a virtual list's rows (#280, #305). The virtualiser takes a function that gives the key
// of the row at an index, and lays out every row of the list again whenever it gets another one: a
// function made in each render lays out thousands of rows at every scroll.

import { useRef } from 'react';

interface Held<Row> {
  readonly rows: readonly Row[];
  readonly keys: readonly string[];
  readonly keyAt: (index: number) => string | number;
}

/**
 * The key of each row by its index, for `getItemKey` of a virtual list: a function that stays the
 * same until the keys of the rows, or their order, change, also when the rows are made again.
 */
export function useRowKeys<Row>(
  rows: readonly Row[],
  keyOf: (row: Row) => string,
): (index: number) => string | number {
  const held = useRef<Held<Row> | undefined>(undefined);
  const before = held.current;
  if (before?.rows === rows) {
    return before.keyAt;
  }
  const keys = rows.map(keyOf);
  const same =
    before?.keys.length === keys.length && keys.every((key, index) => key === before.keys[index]);
  const next = same
    ? { ...before, rows }
    : { rows, keys, keyAt: (index: number) => keys[index] ?? index };
  held.current = next;
  return next.keyAt;
}
