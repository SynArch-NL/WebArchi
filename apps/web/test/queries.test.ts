// @vitest-environment happy-dom
// Reads outside a component (api/queries.ts): a read that a newer read of the same query cancelled
// is read again, as happens when a panel refetches a folder that the model tree reads after an
// edit (iteration 10, workset 6). A read under way when the model is written is started again, so
// that no read keeps the state before the write (iteration 10, workset 12).

import {
  CancelledError,
  InfiniteQueryObserver,
  QueryClient,
  QueryObserver,
} from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

import { READ_KINDS } from '@webarchi/editing';

import {
  nextEventSequence,
  queryKeys,
  readAgain,
  readsEnded,
  readKindOf,
  searchPagesQuery,
  uncancelled,
  viewOfKey,
  viewQuery,
  viewReadStartOf,
} from '../src/api/queries.ts';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('reading a query outside a component', () => {
  it('reads again after a cancellation, and gives up after three', async () => {
    let calls = 0;
    const flaky = () => {
      calls += 1;
      return calls < 3 ? Promise.reject(new CancelledError()) : Promise.resolve('read');
    };
    await expect(uncancelled(flaky)).resolves.toBe('read');
    expect(calls).toBe(3);

    calls = 0;
    await expect(
      uncancelled(() => {
        calls += 1;
        return Promise.reject(new CancelledError());
      }),
    ).rejects.toBeInstanceOf(CancelledError);
    expect(calls).toBe(3);
  });

  it('passes on any other failure at once', async () => {
    let calls = 0;
    await expect(
      uncancelled(() => {
        calls += 1;
        return Promise.reject(new Error('refused'));
      }),
    ).rejects.toThrow('refused');
    expect(calls).toBe(1);
  });

  it('gets the answer of a read that a refetch of the same query replaced', async () => {
    const client = new QueryClient();
    let answer = 0;
    const options = {
      queryKey: ['folder'],
      queryFn: async () => {
        answer += 1;
        const mine = answer;
        await new Promise((resolve) => setTimeout(resolve, 20));
        return mine;
      },
    };
    const read = uncancelled(() => client.query(options));
    // A refetch that cancels the read under way, as invalidating an active query does.
    await new Promise((resolve) => setTimeout(resolve, 5));
    void client.refetchQueries({ queryKey: ['folder'] }, { cancelRefetch: true });
    await expect(read).resolves.toBeGreaterThan(0);
    client.clear();
  });
});

describe('reading again after a write', () => {
  const folder = ['models', 'm', 'tree', 'functions'];
  /** A folder read that answers the model as it was when the read began. */
  const reading = (model: { state: string }) => ({
    queryKey: folder,
    queryFn: async () => {
      const seen = model.state;
      await pause(20);
      return seen;
    },
  });

  it('starts a first read under way again, for whoever waits for it and joins it', async () => {
    const client = new QueryClient();
    const model = { state: 'before' };
    const first = uncancelled(() => client.query(reading(model)));
    await pause(5);
    model.state = 'after';
    void readAgain(client, { queryKey: ['models', 'm'] });
    // The read of the tree after the edit joins the read under way.
    const second = uncancelled(() => client.query(reading(model)));
    await expect(first).resolves.toBe('after');
    await expect(second).resolves.toBe('after');
    expect(client.getQueryData(folder)).toBe('after');
    client.clear();
  });

  it('starts a read again of a query that has an answer already', async () => {
    const client = new QueryClient();
    const model = { state: 'first' };
    await client.query(reading(model));
    model.state = 'before';
    const refetch = uncancelled(() => client.query(reading(model)));
    await pause(5);
    model.state = 'after';
    void readAgain(client, { queryKey: ['models', 'm'] });
    const second = uncancelled(() => client.query(reading(model)));
    await expect(refetch).resolves.toBe('after');
    await expect(second).resolves.toBe('after');
    client.clear();
  });

  it('waits for the reads under way, one started again and one that fails among them (#305)', async () => {
    const client = new QueryClient();
    const model = { state: 'first' };
    const ended: string[] = [];
    void uncancelled(() => client.query(reading(model))).then((state) => ended.push(state));
    const failing = {
      queryKey: ['models', 'm', 'tree', 'gone'],
      queryFn: async () => {
        await pause(10);
        throw new Error('gone');
      },
    };
    client.query(failing).catch(() => ended.push('failed'));
    // A read of something else, which it does not wait for.
    const other = { queryKey: ['users'], queryFn: () => pause(10_000) };
    client.query(other).catch(() => undefined);
    const waited = readsEnded(client, { queryKey: ['models', 'm'] });
    await pause(5);
    model.state = 'after';
    void readAgain(client, { queryKey: folder });
    await waited;
    expect(ended).toEqual(['failed', 'after']);
    // Nothing under way: it answers at once, and starts no read.
    await readsEnded(client, { queryKey: ['models', 'm'] });
    expect(client.isFetching({ queryKey: ['models', 'm'] })).toBe(0);
    client.clear();
  });

  it('reads a next page under way again after the pages it follows (#183)', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } });
    const model = { state: 'before' };
    const key = ['models', 'm', 'search', 'q', 'pages'];
    const options = {
      queryKey: key,
      initialPageParam: 0,
      queryFn: async ({ pageParam }: { pageParam: number }) => {
        const state = model.state;
        await pause(10);
        return `${state} ${String(pageParam)}`;
      },
      getNextPageParam: (_last: string, pages: readonly string[]) =>
        pages.length < 3 ? pages.length : undefined,
    };
    await client.infiniteQuery(options);
    // The picker that shows the pages, which reads the next one (#429: only for an observer).
    const observer = new InfiniteQueryObserver(client, options);
    const unsubscribe = observer.subscribe(() => undefined);
    const more = observer.fetchNextPage();
    await pause(5);
    model.state = 'after';
    void readAgain(client, { queryKey: ['models', 'm'] });
    await more;
    // The page read again, and then the next one, both after the edit.
    await vi.waitFor(() => {
      expect(client.getQueryData<{ pages: string[] }>(key)?.pages).toEqual(['after 0', 'after 1']);
    });
    unsubscribe();
    client.clear();
  });

  /**
   * A picker's pages (`searchPagesQuery`) that read their next page as an edit is answered, and
   * the pages read again (`readAgain`) that do not reach the picker: it closes before they end,
   * which cancels them (`leaving`), or, with a read that does not take the abort signal, lets them
   * answer for nobody (`unheard`); or the end of the editing (`close`) cancels them while the
   * picker stays open (`end`). Gives the pages read and the query's state after it.
   */
  async function pagesReadAgainForNobody(by: 'leaving' | 'unheard' | 'end') {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } });
    const model = { state: 'before' };
    const reads: string[] = [];
    const key = ['models', 'm', 'search', 'q', 'pages'];
    const observer = new InfiniteQueryObserver(client, {
      queryKey: key,
      initialPageParam: 0,
      // A read that takes the abort signal, as every read of the app-api does, but for `unheard`:
      // TanStack Query cancels a read when its last observer leaves only when it took the signal.
      queryFn: async (context: { pageParam: number; signal: AbortSignal }) => {
        const page = `${model.state} ${String(context.pageParam)}`;
        reads.push(page);
        if (by === 'unheard') {
          await pause(20);
          return page;
        }
        const { signal } = context;
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, 20);
          signal.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(new Error('aborted'));
          });
        });
        return page;
      },
      getNextPageParam: (_last: string, pages: readonly string[]) =>
        pages.length < 3 ? pages.length : undefined,
    });
    const unsubscribe = observer.subscribe(() => undefined);
    await vi.waitFor(() => {
      expect(client.getQueryData<{ pages: string[] }>(key)?.pages).toEqual(['before 0']);
    });
    void observer.fetchNextPage().catch(() => undefined);
    await pause(5);
    model.state = 'after';
    void readAgain(client, { queryKey: ['models', 'm'] });
    expect(reads).toEqual(['before 0', 'before 1', 'after 0']);
    if (by === 'end') {
      void client.cancelQueries({ queryKey: ['models', 'm'] });
      void client.invalidateQueries({ queryKey: ['models', 'm'], refetchType: 'none' });
    } else {
      unsubscribe();
    }
    await pause(80);
    const state = client.getQueryState(key);
    unsubscribe();
    client.clear();
    return { reads, state };
  }

  it('reads no next page after pages read again that their last observer cancelled, and leaves them marked (#429)', async () => {
    const { reads, state } = await pagesReadAgainForNobody('leaving');
    expect(reads).toEqual(['before 0', 'before 1', 'after 0']);
    expect(state).toMatchObject({
      fetchStatus: 'idle',
      data: { pages: ['before 0'] },
      isInvalidated: true,
    });
  });

  it('reads no next page after pages read again that the end of the editing cancelled, and leaves them marked (#429)', async () => {
    const { reads, state } = await pagesReadAgainForNobody('end');
    expect(reads).toEqual(['before 0', 'before 1', 'after 0']);
    expect(state).toMatchObject({
      fetchStatus: 'idle',
      data: { pages: ['before 0'] },
      isInvalidated: true,
    });
  });

  it('reads no next page after pages read again that answered when nothing showed them any more (#429)', async () => {
    const { reads, state } = await pagesReadAgainForNobody('unheard');
    expect(reads).toEqual(['before 0', 'before 1', 'after 0']);
    expect(state).toMatchObject({
      fetchStatus: 'idle',
      data: { pages: ['after 0'] },
      isInvalidated: false,
    });
  });

  it('leaves a read it started again marked stale when its last observer leaves and cancels it (#429)', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } });
    const model = { state: 'before' };
    const options = {
      queryKey: folder,
      // A read that takes the abort signal, as every read of the app-api does: the last observer
      // that leaves cancels it, and TanStack Query restores the state from before the read.
      queryFn: async ({ signal }: { signal: AbortSignal }) => {
        const seen = model.state;
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, 20);
          signal.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(new Error('aborted'));
          });
        });
        return seen;
      },
    };
    await client.query(options);
    const observer = new QueryObserver(client, options);
    const unsubscribe = observer.subscribe(() => undefined);
    void observer.refetch().catch(() => undefined);
    await pause(5);
    model.state = 'after';
    void readAgain(client, { queryKey: ['models', 'm'] });
    // The view or folder closes before the read that was started again ends.
    unsubscribe();
    await pause(30);
    const state = client.getQueryState(folder);
    expect(state?.fetchStatus).toBe('idle');
    expect(state?.data).toBe('before');
    expect(state?.isInvalidated).toBe(true);
    // Opened again within the fresh time, it reads the state after the write.
    const reopened = new QueryObserver(client, options);
    const results: unknown[] = [];
    const stop = reopened.subscribe((result) => results.push(result.data));
    await vi.waitFor(() => {
      expect(results.at(-1)).toBe('after');
    });
    stop();
    client.clear();
  });

  it('marks a query that is not being read stale, and leaves other queries alone', async () => {
    const client = new QueryClient();
    const model = { state: 'before' };
    await client.query(reading(model));
    client.setQueryData(['models', 'other'], 'kept');
    await readAgain(client, { queryKey: ['models', 'm'] });
    expect(client.getQueryState(folder)?.isInvalidated).toBe(true);
    expect(client.getQueryState(['models', 'other'])?.isInvalidated).toBe(false);
    model.state = 'after';
    await expect(client.query(reading(model))).resolves.toBe('after');
    client.clear();
  });
});

describe('when a read of a view began', () => {
  it("answers the start of the read that gave an answer, by that answer's time, also for an earlier one", async () => {
    const original = globalThis.fetch;
    let reads = 0;
    globalThis.fetch = () => {
      reads += 1;
      return new Promise((resolve) => {
        setTimeout(() => {
          resolve(new Response(JSON.stringify({ read: reads }), { status: 200 }));
        }, 5);
      });
    };
    try {
      const client = new QueryClient();
      const query = { ...viewQuery('m', 'v'), staleTime: 0 };
      const before = nextEventSequence();
      await client.query(query);
      const first = client.getQueryState(query.queryKey)?.dataUpdatedAt ?? 0;
      const firstStart = viewReadStartOf('m', 'v', first);
      await pause(5);
      const between = nextEventSequence();
      await client.query(query);
      const second = client.getQueryState(query.queryKey)?.dataUpdatedAt ?? 0;
      const secondStart = viewReadStartOf('m', 'v', second);
      expect(firstStart).toBeDefined();
      expect(secondStart).toBeDefined();
      // The starts are in the order of events, after the marks taken before each read.
      expect(firstStart ?? 0).toBeGreaterThan(before);
      expect(secondStart ?? 0).toBeGreaterThan(between);
      // The first answer's time still gives the first read's start, after the second completed.
      expect(viewReadStartOf('m', 'v', first)).toBe(firstStart);
      expect(viewReadStartOf('m', 'v', 0)).toBeUndefined();
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe('the kind of a read, for what an edit can have changed', () => {
  const sample: Record<keyof typeof queryKeys, readonly unknown[]> = {
    metamodel: queryKeys.metamodel,
    models: queryKeys.models,
    model: queryKeys.model('m'),
    tree: queryKeys.tree('m'),
    folder: queryKeys.folder('m', 'f'),
    search: queryKeys.search('m', 'q'),
    propertyKeys: queryKeys.propertyKeys('m'),
    propertyKeyUsage: queryKeys.propertyKeyUsage('m'),
    propertyValues: queryKeys.propertyValues('m', 'k'),
    concept: queryKeys.concept('m', 'c'),
    relations: queryKeys.relations('m', 'c'),
    conceptViews: queryKeys.conceptViews('m', 'c'),
    view: queryKeys.view('m', 'v'),
    images: queryKeys.images('m', ['a.png']),
    imageList: queryKeys.imageList('m'),
    profiles: queryKeys.profiles('m'),
    treePath: queryKeys.treePath('m', 'o'),
    componentLabelPreview: queryKeys.componentLabelPreview('m', 'v', 'o', '${name}'),
    folderLabelPreview: queryKeys.folderLabelPreview('m', 'f', '${name}'),
  };

  it('knows every key of the model but the metamodel, under its own name', () => {
    for (const [name, key] of Object.entries(sample)) {
      const kind = readKindOf(key);
      if (name === 'metamodel') {
        expect(kind).toBeUndefined();
      } else {
        expect(kind).toBe(name);
        expect(READ_KINDS).toContain(kind);
      }
    }
  });

  it("gives the pages of a search the search's kind, so that an edit reads them again (#183)", () => {
    expect(readKindOf(searchPagesQuery('m', 'q').queryKey)).toBe('search');
  });

  it('names the grants, and any other key under the model as other, so that nothing stays stale', () => {
    expect(readKindOf(['models', 'm', 'access'])).toBe('access');
    expect(readKindOf(['models', 'm', 'something-new', 'x'])).toBe('other');
  });

  it('names the view of a read of a view, or of a label preview in one', () => {
    expect(viewOfKey(queryKeys.view('m', 'v'))).toBe('v');
    expect(viewOfKey(queryKeys.componentLabelPreview('m', 'v', 'o', 'e'))).toBe('v');
    expect(viewOfKey(queryKeys.folder('m', 'f'))).toBeUndefined();
  });
});
