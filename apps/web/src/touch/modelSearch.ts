// The search of the touch shell's pickers (touch-shell-plan §2.2 and §2.4): the matches of a filter
// of the model tree (the `search` route), as many as the route answers at most, filtered here by
// name as one types, so that typing makes no request. When the model has more matches than that,
// the field asks the app-api for the names typed, as many again at most, and the next matches of
// either search are read on request, as many again each time (#183), so that every match can be
// reached.

import {
  useInfiniteQuery,
  type InfiniteData,
  type UseInfiniteQueryResult,
} from '@tanstack/react-query';
import type { SearchNode, SearchResponse } from '@webarchi/app-api-client';
import { searchParams, NO_FILTER, type TreeFilter } from '@webarchi/editing';
import { useMemo } from 'react';

import { panelReads, type PanelReads } from '../api/panelReads.ts';
import { searchPagesQuery } from '../api/queries.ts';

/** The most matches that one answer of the search holds (the app-api's MAX_SEARCH_LIMIT). */
export const MOST_MATCHES = 5000;

/** What the filter finds besides the name: the views, or concepts of some types. */
export type SearchBase = Partial<Omit<TreeFilter, 'text'>>;

/** The search for the matches of a filter whose names hold a text, or all of them. */
export const searchFor = (base: SearchBase, text: string) =>
  `${searchParams({ ...NO_FILTER, ...base, text })}&limit=${String(MOST_MATCHES)}`;

export interface ModelSearch {
  /** The read of the matches shown: all of them, or those the app-api found by name. */
  readonly search: UseInfiniteQueryResult<InfiniteData<SearchResponse>>;
  /** What the picker shows of a failure of that read, but one of the next matches (`moreFailed`). */
  readonly reads: PanelReads;
  /** Every match of the filter read so far, without the name; empty while it is read. */
  readonly all: readonly SearchNode[];
  /** The matches whose names hold the text typed, of those read so far. */
  readonly shown: readonly SearchNode[];
  /** How many matches the search has read, of how many, while it has more. */
  readonly limited: { readonly shown: number; readonly total: number } | undefined;
  /**
   * Reads the next matches of the search shown, as many as one answer holds at most; `undefined`
   * when it has read them all.
   */
  readonly more: (() => void) | undefined;
  /** How many matches the next read brings, while there is one. */
  readonly next: number;
  /** Whether the next matches are being read. */
  readonly readingMore: boolean;
  /**
   * Whether the search is being read, its next matches or its pages again after an edit, so that
   * `more` waits: a read of the next matches would cancel the pages read again.
   */
  readonly busy: boolean;
  /** Why the last read of the next matches failed, until it is asked again. */
  readonly moreFailed: Error | undefined;
  /** The text typed, trimmed and folded as the app-api folds it; empty without one. */
  readonly wanted: string;
}

/** The matches of the pages read, each once, as a change between two reads may move one. */
function matchesOf(data: InfiniteData<SearchResponse> | undefined): readonly SearchNode[] {
  const seen = new Set<string>();
  return (data?.pages ?? []).flatMap((page) =>
    page.matches.filter((match) => {
      if (seen.has(match.id)) {
        return false;
      }
      seen.add(match.id);
      return true;
    }),
  );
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
  const all = useInfiniteQuery({
    ...searchPagesQuery(modelId, searchFor(base, '')),
    enabled: open,
  });
  const complete = all.data !== undefined && !all.hasNextPage;
  const typed = text.trim();
  // A complete list is filtered here as one types; otherwise the app-api finds the names.
  const asked = !complete && typed !== '';
  const named = useInfiniteQuery({
    ...searchPagesQuery(modelId, searchFor(base, typed)),
    enabled: open && asked,
  });
  const search = asked ? named : all;
  const wantedKinds = kinds.join(',');
  const every = useMemo<readonly SearchNode[]>(
    () => matchesOf(all.data).filter((match) => wantedKinds.split(',').includes(match.kind)),
    [all.data, wantedKinds],
  );
  const found = useMemo<readonly SearchNode[]>(
    () => matchesOf(named.data).filter((match) => wantedKinds.split(',').includes(match.kind)),
    [named.data, wantedKinds],
  );
  // Case folded as the app-api folds it, the same in every locale of the browser.
  const wanted = typed.toLowerCase();
  const shown = asked
    ? found
    : wanted === ''
      ? every
      : every.filter((match) => match.label.toLowerCase().includes(wanted));
  const pages = search.data?.pages ?? [];
  const read = pages.reduce((sum, page) => sum + page.matches.length, 0);
  const total = pages.at(-1)?.total ?? 0;
  const limited = search.hasNextPage ? { shown: read, total } : undefined;
  const moreFailed = search.isFetchNextPageError ? search.error : undefined;
  return {
    search,
    reads: moreFailed === undefined ? panelReads(search) : { failed: undefined, unanswered: [] },
    all: every,
    shown,
    limited,
    more: search.hasNextPage
      ? () => {
          if (!search.isFetching) {
            void search.fetchNextPage({ cancelRefetch: false });
          }
        }
      : undefined,
    next: search.hasNextPage ? Math.min(MOST_MATCHES, total - read) : 0,
    readingMore: search.isFetchingNextPage,
    busy: search.isFetching,
    moreFailed,
    wanted,
  };
}
