// How far each view may be from Archi's image of it (#388): the pixels that differed when it was
// measured, in tolerances.json, give or take the margin that the file holds for all views.
//
// The tolerance holds both ways. A view that is further from Archi's image than it was fails, and so
// does one that comes closer: its tolerance goes down in the same change, or the old difference could
// come back unseen. A view without a tolerance fails, and a tolerance without a view.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { Comparison, Difference, ReferenceView } from './types.ts';

/** The one file with the tolerances; `pnpm measure:archi` writes it, and a comparison never does. */
export const TOLERANCES_FILE = fileURLToPath(new URL('tolerances.json', import.meta.url));

/** A comparison with the view that it is of. */
export type NamedComparison = Comparison & Pick<ReferenceView, 'key' | 'name'>;

export interface Tolerances {
  /** How many pixels a view may lie from its measured number, either way. */
  readonly margin: number;
  /** Per view its name, the pixels that differed, and their share of the drawing, for the reader. */
  readonly views: Readonly<
    Record<string, { readonly name: string; readonly differing: number; readonly share: string }>
  >;
}

/** The share of a view's drawing that differs. */
export const shareOf = ({ differing, drawn }: Pick<Difference, 'differing' | 'drawn'>): string =>
  `${((100 * differing) / Math.max(1, drawn)).toFixed(2)}%`;

export const readTolerances = (): Tolerances =>
  JSON.parse(readFileSync(TOLERANCES_FILE, 'utf8')) as Tolerances;

/** What was measured as the tolerances, with a margin. */
export const tolerancesOf = (
  comparisons: readonly NamedComparison[],
  margin: number,
): Tolerances => ({
  margin,
  views: Object.fromEntries(
    comparisons.map((row) => [
      row.key,
      { name: row.name, differing: row.differing, share: shareOf(row) },
    ]),
  ),
});

/** What is wrong with a comparison: a line per view outside its tolerance, or without its match. */
export function failuresOf(
  comparisons: readonly Pick<NamedComparison, 'key' | 'name' | 'differing'>[],
  { margin, views }: Tolerances,
): string[] {
  const compared = new Set(comparisons.map(({ key }) => key));
  return [
    ...comparisons.flatMap(({ key, name, differing }) => {
      const measured = views[key]?.differing;
      if (measured === undefined) {
        return [`${key} (${name}) has no tolerance`];
      }
      const change = differing - measured;
      return Math.abs(change) <= margin
        ? []
        : [
            `${key} (${name}): ${String(differing)} pixels differ from Archi's image, ${String(Math.abs(change))} ${change > 0 ? 'more' : 'fewer'} than the ${String(measured)} of its tolerance`,
          ];
    }),
    ...Object.keys(views)
      .filter((key) => !compared.has(key))
      .map((key) => `${key} has a tolerance, and no such view was compared`),
  ];
}
