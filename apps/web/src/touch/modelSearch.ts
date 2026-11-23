// The search of the touch shell's pickers (touch-shell-plan §2.2 and §2.4): the matches of a filter
// of the model tree (the `search` route), as many as the route answers at most, filtered here by
// name as one types, so that typing makes no request. When the model has more matches than that,
// the field asks the app-api for the names typed, as many again at most: a match is found by a
// name that narrows the matches before it to that many. A way past them is #183.

import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { SearchNode, SearchResponse } from '@webarchi/app-api-client';
import { searchParams, NO_FILTER, type TreeFilter } from '@webarchi/editing';
import { useMemo } from 'react';

import { searchQuery } from '../api/queries.ts';

/** The most matches that the search answers (the app-api's MAX_SEARCH_LIMIT). */
export const MOST_MATCHES = 5000;

/** What the filter finds besides the name: the views, or concepts of some types. */
export type SearchBase = Partial<Omit<TreeFilter, 'text'>>;

/** The search for the matches of a filter whose names hold a text, or all of them. */
export const searchFor = (base: SearchBase, text: string) =>
  `${searchParams({ ...NO_FILTER, ...base, text })}&limit=${String(MOST_MATCHES)}`;

export interface ModelSearch {
  /** The read of the matches shown: all of them, or those the app-api found by name. */
  readonly search: UseQueryResult<SearchResponse>;
  /** Every match of the filter, without the name; empty while it is read. */
  readonly all: readonly SearchNode[];
  /** The matches whose names hold the text typed. */
  readonly shown: readonly SearchNode[];
  /** How many matches the search answered, of how many, when it answered fewer than all. */
  readonly limited: { readonly shown: number; readonly total: number } | undefined;
  /** The text typed, trimmed and folded as the app-api folds it; empty without one. */
  readonly wanted: string;
}

/**
 * The matches of a filter in a model whose names hold a text, read while `open`. Only matches of
 * the kinds asked for are kept, as the search answers the folders above them too.
 */
export function useModelSearch(
  modelId: string,
  base: SearchBase,
  kinds: readonly SearchNode['kind'][],
  text: string,
  open: boolean,
): ModelSearch {
  const all = useQuery({ ...searchQuery(modelId, searchFor(base, '')), enabled: open });
  const complete = all.data !== undefined && all.data.total <= all.data.matches.length;
  const typed = text.trim();
  // A complete list is filtered here as one types; otherwise the app-api finds the names.
  const asked = !complete && typed !== '';
  const named = useQuery({
    ...searchQuery(modelId, searchFor(base, typed)),
    enabled: open && asked,
  });
  const search = asked ? named : all;
  const wantedKinds = kinds.join(',');
  const every = useMemo<readonly SearchNode[]>(
    () => (all.data?.matches ?? []).filter((match) => wantedKinds.split(',').includes(match.kind)),
    [all.data, wantedKinds],
  );
  // Case folded as the app-api folds it, the same in every locale of the browser.
  const wanted = typed.toLowerCase();
  const shown = asked
    ? (named.data?.matches ?? []).filter((match) => kinds.includes(match.kind))
    : wanted === ''
      ? every
      : every.filter((match) => match.label.toLowerCase().includes(wanted));
  const limited =
    search.data !== undefined && search.data.total > search.data.matches.length
      ? { shown: search.data.matches.length, total: search.data.total }
      : undefined;
  return { search, all: every, shown, limited, wanted };
}
