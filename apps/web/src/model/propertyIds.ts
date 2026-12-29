// By what the list of properties of both shells knows a property from one read to the next (#623). A
// property has no ID: its edit names it by its place, and by the version of the list that has it there
// (`property-rows.ts` of `@webarchi/editing`). Someone else may add, remove, or move properties while the
// user types in a cell, so the list gives each property an ID of its own, by which the cell, the rows
// selected, and an open menu stay with it. They never go on with another property:
//
// - A property is the one with its name and its value. Names repeat, with equal values too, as in Archi:
//   of equal ones the order tells which is which. When fewer of them are left, it is not known which went,
//   so none goes on.
// - A list as long as before keeps what is as it was at its place. A property that it has nowhere else is
//   the one at its place still when that has its name or its value: someone else changed it, which the edit
//   of the cell meets as a conflict. When both are new, or what it still has is empty, it is another one.
// - Of several objects each name shows once, and the name alone tells.
// - What the user's own edits here made of a property is known from their answer (`edited`), before the
//   list is read with it. So it is still that one when a read brings a new name and a new value, or, of
//   several objects, when it shares the row of its new name with a property that had that name.
// - What goes on nowhere is gone, and its typing is told as dropped (`leaving.ts`).

import type { PropertyRow } from '@webarchi/editing';
import { useCallback, useRef } from 'react';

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
  /** Whether the property at a place still has its name or its value. */
  const still = (at: number) =>
    asLong &&
    !byName &&
    (['key', 'value'] as const).some(
      (part) => now[at]?.[part] !== '' && now[at]?.[part] === before[at]?.[part],
    );
  return places.map((place, at) => place ?? (still(at) && !places.includes(at) ? at : undefined));
}

/** The IDs of the rows of a list, by which its items stay with their properties. */
export interface PropertyIds {
  readonly ids: readonly number[];
  /**
   * Tells what an own edit makes of the property with an ID, once it is `answered` (`run`): with
   * nothing when it was not made.
   */
  readonly edited: (id: number, change: Partial<Row>, answered: Promise<unknown>) => void;
}

/** `several` when the rows are of several objects; see the header. */
export function usePropertyIds(rows: readonly PropertyRow[], several: boolean): PropertyIds {
  const last = useRef<{
    readonly several: boolean;
    /** The rows as read, and their IDs. */
    readonly rows: readonly Row[];
    readonly ids: readonly number[];
    /** The properties, as the own edits that were answered since leave them. */
    readonly known: readonly (Row & { readonly id: number })[];
  }>({ several, rows: [], ids: [], known: [] });
  const given = useRef(0);
  const before = last.current;
  const asRead =
    before.several === several &&
    before.rows.length === rows.length &&
    before.rows.every(({ key, value }, at) => key === rows[at]?.key && value === rows[at].value);
  if (!asRead) {
    const places = placesBefore(before.known, rows, several || before.several);
    const known = rows.map(({ key, value }, at) => {
      const id = before.known[places[at] ?? -1]?.id ?? (given.current += 1);
      return { id, key, value };
    });
    last.current = { several, rows, ids: known.map(({ id }) => id), known };
  }
  const edited: PropertyIds['edited'] = useCallback((id, change, answered) => {
    void answered.then((result) => {
      if (result !== undefined) {
        const { known, several: byName } = last.current;
        last.current = {
          ...last.current,
          known: known.flatMap((each) =>
            each.id === id
              ? [{ ...each, ...change }]
              : byName && each.key === change.key
                ? []
                : [each],
          ),
        };
      }
    });
  }, []);
  return { ids: last.current.ids, edited };
}
