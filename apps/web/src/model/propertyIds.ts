// By what the list of properties of both shells knows a property from one read to the next (#623). A
// property has no ID: its edit names it by its place, and by the version of the list that has it there
// (`property-rows.ts` of `@webarchi/editing`). Someone else may add, remove, or move properties while the
// user types in a cell, so the list gives each property an ID of its own, by which the cell, the rows
// selected, and an open menu stay with it. They never go on with another property:
//
// - A property is the one with its name and its value. Names repeat, with equal values too, as in Archi:
//   of equal ones the order tells which is which. When fewer of them are left, it is not known which went,
//   so none goes on. Of several objects each name shows once, and the name alone tells.
// - A list as long as before keeps what is as it was at its place. A property that it has nowhere else is
//   the one at its place still, with another name or value: the user's own edit of it, which is read while
//   the next cell is open, or someone else's, which the edit of the cell meets as a conflict.
// - What goes on nowhere is gone, and its typing is told as dropped (`leaving.ts`).

import type { PropertyRow } from '@webarchi/editing';
import { useRef } from 'react';

type Row = Pick<PropertyRow, 'key' | 'value'>;

/** The place that each row of `now` had in `before`, if it is known to be one of those; see the header. */
export function placesBefore(
  before: readonly Row[],
  now: readonly Row[],
  byName: boolean,
): readonly (number | undefined)[] {
  const known = ({ key, value }: Row) => (byName ? key : JSON.stringify([key, value]));
  const [was, is] = [before.map(known), now.map(known)];
  const asLong = was.length === is.length;
  const equal = (list: readonly string[], one: string) =>
    list.flatMap((each, at) => (each === one && !(asLong && was[at] === is[at]) ? [at] : []));
  const places = is.map((one, at) => {
    if (asLong && was[at] === one) {
      return at;
    }
    const [from, to] = [equal(was, one), equal(is, one)];
    return from.length > to.length ? undefined : from[to.indexOf(at)];
  });
  return places.map((place, at) => place ?? (asLong && !places.includes(at) ? at : undefined));
}

/**
 * The IDs of the rows of a list, by which its items stay with their properties. `several` when the rows
 * are of several objects. An own edit of a name is read for one of those after the other, and may give two
 * rows one name, so that the row of the cell that is open after it is missing, for a moment or for good:
 * `holds` is the ID of such a cell, which then stays at its place, and the rows go by the list before.
 */
export function usePropertyIds(
  rows: readonly PropertyRow[],
  several: boolean,
  holds?: number,
): readonly number[] {
  const last = useRef<{
    readonly rows: readonly PropertyRow[];
    readonly several: boolean;
    readonly ids: readonly number[];
  }>({ rows: [], several, ids: [] });
  const given = useRef(0);
  const before = last.current;
  const ids = placesBefore(before.rows, rows, several || before.several).map((place) => {
    const id = place === undefined ? undefined : before.ids[place];
    return id ?? (given.current += 1);
  });
  const place = before.ids.indexOf(holds ?? -1);
  if (holds !== undefined && !ids.includes(holds) && place >= 0 && place < ids.length) {
    return [...ids.slice(0, place), holds, ...ids.slice(place + 1)];
  }
  last.current = { rows, several, ids };
  return ids;
}
