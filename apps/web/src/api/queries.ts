// The read models of the app-api as TanStack queries, and the import as a mutation. The web app
// holds no truth of its own: everything it shows comes from these calls (AGENTS.md).

import {
  AppApiError,
  createAppApi,
  expectData,
  type ImportErrorResponse,
  type ImportResponse,
} from '@webarchi/app-api-client';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export const api = createAppApi();

export const queryKeys = {
  models: ['models'] as const,
  model: (modelId: string) => ['models', modelId] as const,
  tree: (modelId: string) => ['models', modelId, 'tree'] as const,
  folder: (modelId: string, folderId: string) => ['models', modelId, 'tree', folderId] as const,
  search: (modelId: string, query: string) => ['models', modelId, 'search', query] as const,
  propertyKeys: (modelId: string) => ['models', modelId, 'property-keys'] as const,
};

export const modelQuery = (modelId: string) =>
  queryOptions({
    queryKey: queryKeys.model(modelId),
    queryFn: ({ signal }) =>
      expectData(api.GET('/api/models/{modelId}', { params: { path: { modelId } }, signal })),
  });

/** The top-level folders of a model. */
export const treeQuery = (modelId: string) =>
  queryOptions({
    queryKey: queryKeys.tree(modelId),
    queryFn: ({ signal }) =>
      expectData(api.GET('/api/models/{modelId}/tree', { params: { path: { modelId } }, signal })),
  });

/** A folder with its contents, in the order of Archi's model tree. */
export const folderQuery = (modelId: string, folderId: string) =>
  queryOptions({
    queryKey: queryKeys.folder(modelId, folderId),
    queryFn: ({ signal }) =>
      expectData(
        api.GET('/api/models/{modelId}/tree/{folderId}', {
          params: { path: { modelId, folderId } },
          signal,
        }),
      ),
  });

/**
 * A search of the model tree, by the query that `searchParams` of the tree filter builds. The
 * query passes as it is, so that it reaches the app-api exactly as the filter chose it.
 */
export const searchQuery = (modelId: string, query: string) =>
  queryOptions({
    queryKey: queryKeys.search(modelId, query),
    queryFn: ({ signal }) =>
      expectData(
        api.GET('/api/models/{modelId}/search', {
          params: { path: { modelId } },
          querySerializer: () => query,
          signal,
        }),
      ),
  });

/** The keys of the user properties in a model, to filter the search on. */
export const propertyKeysQuery = (modelId: string) =>
  queryOptions({
    queryKey: queryKeys.propertyKeys(modelId),
    queryFn: ({ signal }) =>
      expectData(
        api.GET('/api/models/{modelId}/property-keys', { params: { path: { modelId } }, signal }),
      ),
  });

export function useModels() {
  return useQuery({
    queryKey: queryKeys.models,
    queryFn: ({ signal }) => expectData(api.GET('/api/models', { signal })),
  });
}

export function useModel(modelId: string) {
  return useQuery(modelQuery(modelId));
}

/** The URL that downloads a model as Archi saves it. */
export function exportUrl(modelId: string): string {
  return `/api/models/${encodeURIComponent(modelId)}/export`;
}

/** A refused import: the app-api's reason, and the problems of the file when there are any. */
export class ImportError extends AppApiError {
  readonly issues: ImportErrorResponse['issues'];

  constructor(status: number, body: Partial<ImportErrorResponse>) {
    super(status, body.message ?? String(status), body.code);
    this.issues = body.issues;
  }
}

/** Sends an .archimate file to the app-api as a file, as the import route asks. */
export async function importArchimateFile(file: File): Promise<ImportResponse> {
  const response = await fetch(`/api/models/import?fileName=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
    body: file,
  });
  const body: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new ImportError(response.status, body as Partial<ImportErrorResponse>);
  }
  return body as ImportResponse;
}

export function useImportModel() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: importArchimateFile,
    onSuccess: () => client.invalidateQueries({ queryKey: queryKeys.models }),
  });
}
