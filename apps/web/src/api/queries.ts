// The read models of the app-api as TanStack queries, and the import as a mutation. The web app
// holds no truth of its own: everything it shows comes from these calls (AGENTS.md).

import {
  expectOk,
  AppApiError,
  createAppApi,
  expectData,
  type ImportErrorResponse,
  type ImportResponse,
  getApiMetamodel,
  getApiModelsByModelId,
  getApiModelsByModelIdTree,
  getApiModelsByModelIdTreeByFolderId,
  getApiModelsByModelIdSearch,
  getApiModelsByModelIdPropertyKeys,
  getApiModelsByModelIdPropertyValues,
  getApiModelsByModelIdConceptsByConceptId,
  getApiModelsByModelIdConceptsByConceptIdRelations,
  getApiModelsByModelIdConceptsByConceptIdViews,
  getApiModelsByModelIdViewsByViewIdLabelPreview,
  getApiModelsByModelIdFind,
  postApiModelsByModelIdViewsByViewIdSnapshot,
  getApiModelsByModelIdTreeByFolderIdLabelPreview,
  getApiModelsByModelIdViewsByViewId,
  getApiModelsByModelIdImages,
  getApiModelsByModelIdPropertyKeyUsage,
  getApiModelsByModelIdProfiles,
  getApiModelsByModelIdTreePathByObjectId,
  getApiModels,
  postApiModels,
  deleteApiModelsByModelId,
  pathSegment,
} from '@webarchi/app-api-client';
import {
  CancelledError,
  hashKey,
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type DefaultError,
  type Query,
  type QueryClient,
  type QueryExecuteOptions,
  type QueryFilters,
  type QueryKey,
} from '@tanstack/react-query';
import type { ReadKind } from '@webarchi/editing';
import type { SceneImage } from '@webarchi/notation';
import i18next from 'i18next';

import { forgetAtSessionEnd } from '../browserStorage.ts';
import { changing } from './changesUnderWay.ts';

// The refusal of an ID that no address can name (#489) says it in a text of the catalogue
// (ADR-0013), as the views do, wherever a reader shows the message of its failure.
export const api = createAppApi({
  describeUnaddressable: (id) => i18next.t('app.unaddressableId', { id }),
  onCall: (request, answer) => {
    if (request.method !== 'GET') {
      void changing(answer);
    }
  },
});

/** The message of a refusal or a failure, for the screens that show it as it is. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * How long an answer of the app-api stays fresh: read models change only by an import or an edit,
 * and an edit marks them stale (`readAgain`). The query client's default (main.tsx), and the model
 * tree's reads, which take the answers it read just before an edit at once (ModelTree.tsx).
 */
export const FRESH_FOR_MS = 60_000;

/**
 * How often `readQuery` reads a query before it gives up. Every read after the first follows an act
 * of its own: the last component that shows the query left, which cancelled the read, or a write came
 * just after the answer. So this guards against a loop and is no limit that a user meets who selects
 * back and forth while a slow read is under way. It does not count a read that a write replaced while
 * it was under way: the caller waits for the read that replaced it.
 */
export const READS_AT_MOST = 10;

/**
 * Reads a query outside a component, as the model tree reads its folders, and answers its data
 * from the cache or from a read, but never the data from before a read that was cancelled (#582).
 *
 * TanStack Query shares one read among all who ask for a query, and cancels it when the last
 * component that shows the query leaves, such as the Properties panel at the next selection: a
 * reader outside a component does not count. Whoever waited then gets the data from before the
 * read, as if it were the answer, or a `CancelledError` when there is none. The read was not
 * refused, so the query is read again. The mark of a write (`readAgain`) does not tell the data
 * from before: a caller with `staleTime: 0` reads without one, as does one whose data grew old. So
 * data is taken in two cases only: it is fresh by the caller's own `staleTime`, where `'static'`
 * takes any data there is; or the query got it since the read began, and no write has marked it
 * stale since.
 *
 * After `READS_AT_MOST` reads that gave nothing to take it throws a `CancelledError`, and the caller
 * fails rather than takes the state from before a write for the one after it. Each of these reads
 * ended by a cancel as the last component left, or by a write just after its answer. A read that a
 * write replaces while it is under way (`startAgain`) is none of them: TanStack Query has the caller
 * wait for the read that replaced it, for as long as such writes go on.
 *
 * A query that is removed or reset while it is read, at the end of the session, of the access to the
 * model, or of the model itself, is not read again: nobody is left to read for. The caller gets the
 * `CancelledError` of that end, which is `silent`; a silent cancel reaches it only when no other read
 * replaced the one that it waited for.
 */
export async function readQuery<
  TQueryFnData,
  TError = DefaultError,
  TData = TQueryFnData,
  TQueryData = TQueryFnData,
  TQueryKey extends QueryKey = QueryKey,
>(
  client: QueryClient,
  options: QueryExecuteOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey>,
): Promise<TData> {
  const defaulted = client.defaultQueryOptions(options);
  const { staleTime } = defaulted;
  for (let read = 1; read <= READS_AT_MOST; read++) {
    // Held here, as it can leave the cache while it is read.
    const query = client.getQueryCache().build(client, defaulted);
    const answersBefore = query.state.dataUpdateCount;
    try {
      const data = await client.query(options);
      const { dataUpdateCount, isInvalidated } = query.state;
      const answered = dataUpdateCount !== answersBefore && !isInvalidated;
      if (
        answered ||
        !query.isStaleByTime(typeof staleTime === 'function' ? staleTime(query) : staleTime)
      ) {
        return data;
      }
    } catch (error: unknown) {
      if (!(error instanceof CancelledError) || error.silent === true) {
        throw error;
      }
    }
  }
  throw new CancelledError();
}

/**
 * Starts a read under way again: it began before a write and would answer the state before it,
 * which TanStack Query hands to every read of the same query meanwhile and keeps as fresh. It is
 * cancelled and started again, and whoever waits for it gets the answer after the write. A read of
 * the next page of pages, such as a picker's next matches (#183), is started again after the pages
 * read again, so that it is not lost. The query is marked stale before the read starts again
 * (#429): when its last observer leaves before the read ends, TanStack Query cancels it and
 * restores the state from before it, which then holds the mark, so that what shows the query next
 * reads it; an answer clears the mark. The next page is read only when the pages read again
 * answered, which the cleared mark shows, and something still shows them: a cancel, by the last
 * observer leaving or by the end of the editing, resolves the read with the pages restored, and a
 * next page read on them would be read for nobody, after the write, behind pages from before it,
 * and would clear the mark.
 */
export function startAgain(query: Query): void {
  const more = query.state.fetchMeta?.fetchMore;
  void query.cancel({ silent: true });
  query.invalidate();
  query
    .fetch()
    .then(() =>
      more === undefined || query.state.isInvalidated || query.getObserversCount() === 0
        ? undefined
        : query.fetch(undefined, { meta: { fetchMore: more } }),
    )
    .catch(() => undefined);
}

/**
 * Reads a query anew (`readQuery`) after an edit that is stored, whose mark it may not have yet, as the reads
 * after the edits may be held (#609): neither data from before is taken, nor the answer of a read under way,
 * which may have begun before the edit and is started again.
 */
export const readAnew: typeof readQuery = (client, options) => {
  const query = client
    .getQueryCache()
    .find({ queryKey: options.queryKey, fetchStatus: 'fetching' });
  if (query !== undefined) {
    startAgain(query);
  }
  return readQuery(client, { ...options, staleTime: 0 });
};

/**
 * Marks the queries of `filters` stale after a write, so that what shows them reads them again.
 * A read under way is started again (`startAgain`), so that a folder of the model tree read again
 * after an edit cannot show the model as it was before.
 */
export function readAgain(client: QueryClient, filters: QueryFilters): Promise<void> {
  const restarted = new Set<Query>();
  for (const query of client.getQueryCache().findAll({ ...filters, fetchStatus: 'fetching' })) {
    restarted.add(query);
    startAgain(query);
  }
  return client.invalidateQueries({
    ...filters,
    predicate: (query) => !restarted.has(query) && (filters.predicate?.(query) ?? true),
  });
}

/**
 * Answers once the reads of `filters` that are under way now have ended, whether they answered or
 * failed, such as those that `readAgain` set off or started again. A read that a newer one of the
 * same query replaces meanwhile ends with that one.
 */
export async function readsEnded(client: QueryClient, filters: QueryFilters): Promise<void> {
  const reads = client.getQueryCache().findAll({ ...filters, fetchStatus: 'fetching' });
  // The fetch of a query that is being read already starts nothing, and answers with that read.
  await Promise.allSettled(reads.map((query) => query.fetch()));
}

export const queryKeys = {
  metamodel: ['metamodel'] as const,
  models: ['models'] as const,
  model: (modelId: string) => ['models', modelId] as const,
  tree: (modelId: string) => ['models', modelId, 'tree'] as const,
  folder: (modelId: string, folderId: string) => ['models', modelId, 'tree', folderId] as const,
  search: (modelId: string, query: string) => ['models', modelId, 'search', query] as const,
  propertyKeys: (modelId: string) => ['models', modelId, 'property-keys'] as const,
  propertyKeyUsage: (modelId: string) => ['models', modelId, 'property-key-usage'] as const,
  propertyValues: (modelId: string, key: string) =>
    ['models', modelId, 'property-values', key] as const,
  concept: (modelId: string, conceptId: string) =>
    ['models', modelId, 'concepts', conceptId] as const,
  relations: (modelId: string, conceptId: string) =>
    ['models', modelId, 'concepts', conceptId, 'relations'] as const,
  conceptViews: (modelId: string, conceptId: string) =>
    ['models', modelId, 'concepts', conceptId, 'views'] as const,
  view: (modelId: string, viewId: string) => ['models', modelId, 'views', viewId] as const,
  images: (modelId: string, paths: readonly string[]) =>
    ['models', modelId, 'images', ...paths] as const,
  imageList: (modelId: string) => ['models', modelId, 'image-list'] as const,
  profiles: (modelId: string) => ['models', modelId, 'profiles'] as const,
  treePath: (modelId: string, objectId: string) =>
    ['models', modelId, 'tree-path', objectId] as const,
  componentLabelPreview: (
    modelId: string,
    viewId: string,
    componentId: string,
    expression: string,
  ) => ['models', modelId, 'views', viewId, 'label-preview', componentId, expression] as const,
  folderLabelPreview: (modelId: string, folderId: string, expression: string) =>
    ['models', modelId, 'tree', folderId, 'label-preview', expression] as const,
};

/**
 * The kind of a read of a model, for what an edit can have changed (`readsChangedBy` of the
 * editing package); nothing for a key of something else, such as the metamodel, and `other` for a
 * key under the model's that the kinds do not name, such as one added beside `queryKeys`. Every
 * key of `queryKeys` but the metamodel's has a kind of its own (queries.test.ts).
 */
export function readKindOf(queryKey: readonly unknown[]): ReadKind | undefined {
  if (queryKey[0] !== 'models') {
    return undefined;
  }
  if (queryKey.length === 1) {
    return 'models';
  }
  if (queryKey.length === 2) {
    return 'model';
  }
  const [, , third, , fifth] = queryKey;
  switch (third) {
    case 'tree':
      return queryKey.length === 3
        ? 'tree'
        : fifth === 'label-preview'
          ? 'folderLabelPreview'
          : 'folder';
    case 'search':
      return 'search';
    case 'property-keys':
      return 'propertyKeys';
    case 'property-key-usage':
      return 'propertyKeyUsage';
    case 'property-values':
      return 'propertyValues';
    case 'concepts':
      return fifth === 'relations' ? 'relations' : fifth === 'views' ? 'conceptViews' : 'concept';
    case 'views':
      return fifth === 'label-preview' ? 'componentLabelPreview' : 'view';
    case 'images':
      return 'images';
    case 'image-list':
      return 'imageList';
    case 'profiles':
      return 'profiles';
    case 'tree-path':
      return 'treePath';
    case 'access':
      return 'access';
    default:
      return 'other';
  }
}

/** The view that a read of a view, or of a label preview in one, belongs to. */
export function viewOfKey(queryKey: readonly unknown[]): string | undefined {
  const [, , third, fourth] = queryKey;
  return third === 'views' && typeof fourth === 'string' ? fourth : undefined;
}

/**
 * The order of the events that the editing compares: the start of a read of a view, or of one that the model
 * tree shows, and the answer of an edit (ADR-0008). A counter, not a clock: two events never share a
 * number, where a clock's resolution could give a read that began just before an answer the answer's time.
 */
let eventSequence = 0;
export const nextEventSequence = (): number => {
  eventSequence += 1;
  return eventSequence;
};

/** A completed read: its start in the order of events, and its end on the wall clock. */
interface CompletedRead {
  readonly started: number;
  readonly ended: number;
}

/** The last completed reads of each query that keeps them; more than a few never matter. */
const completedReads = new Map<string, readonly CompletedRead[]>();
const READS_KEPT = 16;
// A search has what the user typed in its key. The answers go with the session too.
forgetAtSessionEnd(() => {
  completedReads.clear();
});

/** Reads for a query, and keeps when that began, for `readStartOf`. */
async function keepingItsStart<T>(
  queryKey: QueryKey,
  read: (started: number) => Promise<T>,
): Promise<T> {
  const started = nextEventSequence();
  const answer = await read(started);
  // Kept before the query records the answer's time, which is at or after this moment.
  const key = hashKey(queryKey);
  const reads = [...(completedReads.get(key) ?? []), { started, ended: Date.now() }];
  completedReads.set(key, reads.slice(-READS_KEPT));
  return answer;
}

/**
 * When the read of a query that gave the answer updated at `updatedAt` (the query's `dataUpdatedAt`)
 * began: for the editor, which shows a read of a view only when it began after the view's last own edit
 * was answered (ADR-0008), and for a rename in the model tree (#677). Nothing before the first read, and
 * for a query that does not keep it. By the answer's time and not by its object, as an answer that equals
 * the one before keeps the earlier object; and by that time rather than the latest read, as a later read
 * may complete before the editor looks at this one.
 */
export const readStartOf = (queryKey: QueryKey, updatedAt: number): number | undefined => {
  let found: CompletedRead | undefined;
  for (const read of completedReads.get(hashKey(queryKey)) ?? []) {
    if (read.ended <= updatedAt && (found === undefined || read.ended > found.ended)) {
      found = read;
    }
  }
  return found?.started;
};

/**
 * The metamodel that the app-api installed: the relationship rules, which the view applies for the
 * immediate feedback of drawing a connection. It changes only with a new installation.
 */
export const metamodelQuery = () =>
  queryOptions({
    queryKey: queryKeys.metamodel,
    queryFn: ({ signal }) => expectData(getApiMetamodel({ client: api, signal })),
    staleTime: Infinity,
  });

export const modelQuery = (modelId: string) =>
  queryOptions({
    queryKey: queryKeys.model(modelId),
    queryFn: ({ queryKey, signal }) =>
      keepingItsStart(queryKey, () =>
        expectData(getApiModelsByModelId({ client: api, path: { modelId }, signal })),
      ),
  });

/** The top-level folders of a model. */
export const treeQuery = (modelId: string) =>
  queryOptions({
    queryKey: queryKeys.tree(modelId),
    queryFn: ({ queryKey, signal }) =>
      keepingItsStart(queryKey, () =>
        expectData(getApiModelsByModelIdTree({ client: api, path: { modelId }, signal })),
      ),
  });

/** A folder with its contents, in the order of Archi's model tree. */
export const folderQuery = (modelId: string, folderId: string) =>
  queryOptions({
    queryKey: queryKeys.folder(modelId, folderId),
    queryFn: ({ queryKey, signal }) =>
      keepingItsStart(queryKey, () =>
        expectData(
          getApiModelsByModelIdTreeByFolderId({ client: api, path: { modelId, folderId }, signal }),
        ),
      ),
  });

/**
 * A search of the model tree, by the query that `searchParams` of the tree filter builds. The
 * query passes as it is, so that it reaches the app-api exactly as the filter chose it.
 */
export const searchQuery = (modelId: string, query: string) =>
  queryOptions({
    queryKey: queryKeys.search(modelId, query),
    queryFn: ({ queryKey, signal }) =>
      keepingItsStart(queryKey, () =>
        expectData(
          getApiModelsByModelIdSearch({
            client: api,
            path: { modelId },
            // The query is already the search's own string (searchParams of @webarchi/editing); the
            // client calls a serializer only when there is a query, so an empty one is given.
            query: {},
            querySerializer: () => query,
            signal,
          }),
        ),
      ),
  });

/**
 * The pages of a search of the model tree (#183): the first answer of the query, and on request
 * the matches after those answered, as far as the search counts them. The key lies under the
 * search's own, so that what changes the search reads the pages again: as many as were read, each
 * after the matches of the page read again before it.
 */
export const searchPagesQuery = (modelId: string, query: string) =>
  infiniteQueryOptions({
    queryKey: [...queryKeys.search(modelId, query), 'pages'] as const,
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      expectData(
        getApiModelsByModelIdSearch({
          client: api,
          path: { modelId },
          query: {},
          // The first page is the search itself, so that its address is the same.
          querySerializer: () => (pageParam === 0 ? query : `${query}&offset=${String(pageParam)}`),
          signal,
        }),
      ),
    getNextPageParam: (last, _pages, offset) => {
      const next = offset + last.matches.length;
      // A page without matches ends the pages, also when the model shrank under them.
      return last.matches.length === 0 || next >= last.total ? undefined : next;
    },
  });

/** The keys of the user properties in a model, to filter the search on. */
export const propertyKeysQuery = (modelId: string) =>
  queryOptions({
    queryKey: queryKeys.propertyKeys(modelId),
    queryFn: ({ signal }) =>
      expectData(getApiModelsByModelIdPropertyKeys({ client: api, path: { modelId }, signal })),
  });

/** The values used with a property key, which the properties table offers. */
export const propertyValuesQuery = (modelId: string, key: string) =>
  queryOptions({
    queryKey: queryKeys.propertyValues(modelId, key),
    queryFn: ({ signal }) =>
      expectData(
        getApiModelsByModelIdPropertyValues({
          client: api,
          path: { modelId },
          query: { key },
          signal,
        }),
      ),
  });

/** A concept with its properties. */
export const conceptQuery = (modelId: string, conceptId: string) =>
  queryOptions({
    queryKey: queryKeys.concept(modelId, conceptId),
    queryFn: ({ signal }) =>
      expectData(
        getApiModelsByModelIdConceptsByConceptId({
          client: api,
          path: { modelId, conceptId },
          signal,
        }),
      ),
  });

/** "Model Relations" of a concept. */
export const relationsQuery = (modelId: string, conceptId: string) =>
  queryOptions({
    queryKey: queryKeys.relations(modelId, conceptId),
    queryFn: ({ signal }) =>
      expectData(
        getApiModelsByModelIdConceptsByConceptIdRelations({
          client: api,
          path: { modelId, conceptId },
          signal,
        }),
      ),
  });

/** "Used in Views" of a concept. */
export const conceptViewsQuery = (modelId: string, conceptId: string) =>
  queryOptions({
    queryKey: queryKeys.conceptViews(modelId, conceptId),
    queryFn: ({ signal }) =>
      expectData(
        getApiModelsByModelIdConceptsByConceptIdViews({
          client: api,
          path: { modelId, conceptId },
          signal,
        }),
      ),
  });

/** A whole view, ready to render; its own properties too. */
/**
 * The label that a component of a view would show with a label expression, for the preview of the
 * Label tab; nothing changes.
 */
export const componentLabelPreviewQuery = (
  modelId: string,
  viewId: string,
  componentId: string,
  expression: string,
) =>
  queryOptions({
    queryKey: queryKeys.componentLabelPreview(modelId, viewId, componentId, expression),
    queryFn: ({ signal }) =>
      expectData(
        getApiModelsByModelIdViewsByViewIdLabelPreview({
          client: api,
          path: { modelId, viewId },
          query: { component: componentId, expression },
          signal,
        }),
      ),
  });

/** The options of a find, as the find read takes them. */
export interface FindOptions {
  readonly text: string;
  readonly caseSensitive: boolean;
  readonly wholeWord: boolean;
  readonly includeFolders: boolean;
  readonly includeRelations: boolean;
  readonly forward: boolean;
}

const flag = (value: boolean) => (value ? ('true' as const) : ('false' as const));

/**
 * Archi's find in the model tree, read when the dialog asks: the matches in the order of the tree
 * and the next one from `from` (the first selected object; undefined for none, null for no next),
 * at most `limit` of them (the app-api's default of 1000 without it).
 */
export function findInModel(
  modelId: string,
  options: FindOptions,
  from: string | undefined | null,
  limit?: number,
) {
  return expectData(
    getApiModelsByModelIdFind({
      client: api,
      path: { modelId },
      query: {
        text: options.text,
        matchCase: flag(options.caseSensitive),
        wholeWord: flag(options.wholeWord),
        folders: flag(options.includeFolders),
        relations: flag(options.includeRelations),
        backward: flag(!options.forward),
        ...(from === undefined ? {} : { from: from ?? '' }),
        ...(limit === undefined ? {} : { limit }),
      },
    }),
  );
}

/**
 * The snapshot of a selection in a view, which a copy keeps (Archi: CopySnapshot). A POST, since a
 * selection can be longer than a URL holds; it changes nothing. `signal` ends the read.
 */
export function readSnapshot(
  modelId: string,
  viewId: string,
  components: readonly string[],
  signal: AbortSignal,
) {
  return expectData(
    postApiModelsByModelIdViewsByViewIdSnapshot({
      client: api,
      path: { modelId, viewId },
      body: { components: [...components] },
      signal,
    }),
  );
}

/** The label of a folder's first item with a label expression of the folder, for its preview. */
export const folderLabelPreviewQuery = (modelId: string, folderId: string, expression: string) =>
  queryOptions({
    queryKey: queryKeys.folderLabelPreview(modelId, folderId, expression),
    queryFn: ({ signal }) =>
      expectData(
        getApiModelsByModelIdTreeByFolderIdLabelPreview({
          client: api,
          path: { modelId, folderId },
          query: { expression },
          signal,
        }),
      ),
  });

/** When the read of each view that was asked for last began, in the order of events. */
const viewReadsBegan = new Map<string, number>();

/** When the read of a view that gave the answer updated at `updatedAt` began (`readStartOf`). */
export const viewReadStartOf = (
  modelId: string,
  viewId: string,
  updatedAt: number,
): number | undefined => readStartOf(queryKeys.view(modelId, viewId), updatedAt);

/** When the read of a view that is under way began, in the order of events; nothing without one. */
export const viewReadUnderWay = (
  client: QueryClient,
  modelId: string,
  viewId: string,
): number | undefined =>
  client.isFetching({ queryKey: queryKeys.view(modelId, viewId), exact: true }) > 0
    ? viewReadsBegan.get(`${modelId}\n${viewId}`)
    : undefined;

export const viewQuery = (modelId: string, viewId: string) =>
  queryOptions({
    queryKey: queryKeys.view(modelId, viewId),
    queryFn: ({ queryKey, signal }) =>
      keepingItsStart(queryKey, (started) => {
        viewReadsBegan.set(`${modelId}\n${viewId}`, started);
        return expectData(
          getApiModelsByModelIdViewsByViewId({ client: api, path: { modelId, viewId }, signal }),
        );
      }),
  });

/** The hard limit of a read of the app-api (`docs/development-agreements.md`). */
export const READ_LIMIT_MS = 10_000;

/** That of the dry run that uploads an image, of up to 8 MiB, which takes a slow connection longer (#567). */
export const UPLOAD_LIMIT_MS = 60_000;

/** A read that was not answered within its limit (`inTime`), which says so in a text of the catalogue. */
export class ReadTooLate extends Error {
  constructor() {
    super(i18next.t('editing.reasons.readTooLate'));
    this.name = 'ReadTooLate';
  }
}

/**
 * Waits for a read of the app-api for at most `limitMs`, by default the hard limit of a read, and fails with
 * `ReadTooLate` after it: for a read that an edit in the line waits for, as the edits behind it wait too
 * (#574). The limit begins with the read, so the read is started here, once what comes before it is done,
 * such as another edit or a question. For an edit that reads in its turn (`EditInTurn`, #567), `read` is all
 * that it does there, and a read that began before its turn has the limit from then on. The second try of
 * the query client is within it. `signal` aborts at the limit, for a read that nobody else waits for. One
 * that the query cache shares goes on without it: others may wait for its answer, and the gesture made again
 * takes it.
 */
export function inTime<T>(
  read: (signal: AbortSignal) => Promise<T>,
  limitMs = READ_LIMIT_MS,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const limit = AbortSignal.timeout(limitMs);
    // Before the read listens, whose own failure at the abort then comes too late.
    limit.addEventListener(
      'abort',
      () => {
        reject(new ReadTooLate());
      },
      { once: true },
    );
    read(limit).then(resolve, reject);
  });
}

/**
 * The view as it is now, past the cache: a read of it that is already under way may have begun
 * before something else that a replace reads first, such as the versions it expects. `signal` ends
 * the read, which then fails.
 */
export function readView(modelId: string, viewId: string, signal?: AbortSignal) {
  return expectData(
    getApiModelsByModelIdViewsByViewId({
      client: api,
      path: { modelId, viewId },
      ...(signal === undefined ? {} : { signal }),
    }),
  );
}

/** Where the browser finds an image of a model. */
export function imageUrl(modelId: string, path: string): string {
  return `/api/models/${pathSegment(modelId, 'modelId')}/image?path=${encodeURIComponent(path)}`;
}

/** How long an image may take to load before the view is drawn without it: a read's hard limit. */
export const IMAGE_LOAD_LIMIT_MS = READ_LIMIT_MS;

/**
 * An image loaded for its natural size, or nothing when it does not load in time: Archi draws no
 * image it cannot read either, and one slow image should not keep the whole view from drawing.
 */
async function loadImage(href: string): Promise<SceneImage | undefined> {
  const image = new Image();
  image.src = href;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      image.decode(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`The image ${href} did not load in time`));
        }, IMAGE_LOAD_LIMIT_MS);
      }),
    ]);
  } catch {
    // Stop a load that is still under way.
    image.src = '';
    return undefined;
  } finally {
    clearTimeout(timer);
  }
  const { naturalWidth: width, naturalHeight: height } = image;
  return width > 0 && height > 0 ? { href, width, height } : undefined;
}

/** The version of the images of each model in this page, by the model: none at first. */
const imageVersions = new Map<string, number>();

/**
 * A new version of a model's images: an edit or another tab's change can have put other bytes
 * under their paths (an import into a model, its inverse, a change of the images or of the profiles;
 * performance plan C1), so they are read again (`invalidateReads`). Their new addresses make the
 * objects that show them new in the view's scene, which keeps an object whose drawing did not change
 * (`views/keepScene.ts`, D1), and the browser loads the new bytes, which it would not do for an
 * address it loaded before.
 */
export function newImageVersion(modelId: string): void {
  imageVersions.set(modelId, (imageVersions.get(modelId) ?? 0) + 1);
}

/**
 * Where an image is loaded from: its address, with the version of the model's images once there
 * is one (`newImageVersion`). The same bytes keep their address in every view and at every load.
 */
function imageLoadUrl(modelId: string, path: string): string {
  const url = imageUrl(modelId, path);
  const version = imageVersions.get(modelId);
  return version === undefined ? url : `${url}&version=${String(version)}`;
}

/**
 * The images that a view shows, by their path, loaded before it is drawn: an image object takes
 * the size of its image. An ordinary edit never changes the bytes at a path; an import can, and the
 * images read again then come from the addresses of a new version (`newImageVersion`).
 */
export const viewImagesQuery = (modelId: string, paths: readonly string[]) =>
  queryOptions({
    queryKey: queryKeys.images(modelId, paths),
    queryFn: async () => {
      const loaded = await Promise.all(
        paths.map(async (path) => [path, await loadImage(imageLoadUrl(modelId, path))] as const),
      );
      return new Map(
        loaded.flatMap(([path, image]) => (image === undefined ? [] : [[path, image] as const])),
      );
    },
    staleTime: Number.POSITIVE_INFINITY,
  });

/** The images that a model holds, with their sizes, the smallest first: the image gallery. */
export const modelImagesQuery = (modelId: string) =>
  queryOptions({
    queryKey: queryKeys.imageList(modelId),
    queryFn: ({ signal }) =>
      expectData(getApiModelsByModelIdImages({ client: api, path: { modelId }, signal })),
  });

/** The keys of a model's user properties with their usage: the Properties Manager. */
export const propertyKeyUsageQuery = (modelId: string) =>
  queryOptions({
    queryKey: queryKeys.propertyKeyUsage(modelId),
    queryFn: ({ signal }) =>
      expectData(getApiModelsByModelIdPropertyKeyUsage({ client: api, path: { modelId }, signal })),
  });

/** The specializations of a model with their usage and versions: the Specializations Manager. */
export const profilesQuery = (modelId: string) =>
  queryOptions({
    queryKey: queryKeys.profiles(modelId),
    queryFn: ({ signal }) =>
      expectData(getApiModelsByModelIdProfiles({ client: api, path: { modelId }, signal })),
  });

/** Where a folder, concept, or view is in the model tree. */
export const treePathQuery = (modelId: string, objectId: string) =>
  queryOptions({
    queryKey: queryKeys.treePath(modelId, objectId),
    queryFn: ({ signal }) =>
      expectData(
        getApiModelsByModelIdTreePathByObjectId({
          client: api,
          path: { modelId, objectId },
          signal,
        }),
      ),
  });

export function useModels() {
  return useQuery({
    queryKey: queryKeys.models,
    queryFn: ({ signal }) => expectData(getApiModels({ client: api, signal })),
  });
}

export function useModel(modelId: string) {
  return useQuery(modelQuery(modelId));
}

/** The URL that downloads a model as Archi saves it. */
export function exportUrl(modelId: string): string {
  return `/api/models/${pathSegment(modelId, 'modelId')}/export`;
}

/** A refused import: the app-api's reason, and the problems of the file when there are any. */
export class ImportError extends AppApiError {
  readonly issues: ImportErrorResponse['issues'];
  /** The name of the model that Archi's model checker refused (ModelCheckFailed). */
  readonly model: string | undefined;

  constructor(status: number, body: Partial<ImportErrorResponse>) {
    super(status, body.message ?? String(status), body.code);
    this.issues = body.issues;
    this.model = body.model;
  }
}

/** Sends an .archimate file to the app-api as a file, as the import route asks. */
export async function importArchimateFile(file: File): Promise<ImportResponse> {
  const response = await changing(
    fetch(`/api/models/import?fileName=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
      body: file,
    }),
  );
  const body: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ImportError(response.status, body as Partial<ImportErrorResponse>);
  }
  // An answer without the stored model, such as a page from a proxy, is not the app-api's.
  if (
    typeof body !== 'object' ||
    body === null ||
    typeof (body as { id?: unknown }).id !== 'string'
  ) {
    throw new AppApiError(
      response.status,
      `The answer to the import has no model (status ${String(response.status)})`,
    );
  }
  return body as ImportResponse;
}

/** Creates an empty model as Archi creates one (`POST /api/models`). */
export function useCreateModel() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => expectData(postApiModels({ client: api, body: {} })),
    onSettled: () => readAgain(client, { queryKey: queryKeys.models, exact: true }),
  });
}

/** Deletes a model with everything it holds; there is no undo, as Archi closes a model. */
export function useDeleteModel() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (modelId: string) =>
      expectOk(deleteApiModelsByModelId({ client: api, path: { modelId } })),
    onSettled: (_data, _error, modelId) => {
      client.removeQueries({ queryKey: queryKeys.model(modelId) });
      return readAgain(client, { queryKey: queryKeys.models, exact: true });
    },
  });
}

export function useImportModel() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: importArchimateFile,
    // Also after an answer that is not understood: the model may have been stored.
    onSettled: () => readAgain(client, { queryKey: queryKeys.models, exact: true }),
  });
}
