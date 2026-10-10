// The read models of the app-api as TanStack queries, and the import as a mutation. The web app
// holds no truth of its own: everything it shows comes from these calls (AGENTS.md).

import {
  AppApiError,
  createAppApi,
  expectData,
  type ImportErrorResponse,
  type ImportResponse,
} from '@webarchi/app-api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export const api = createAppApi();

export const queryKeys = {
  models: ['models'] as const,
  model: (modelId: string) => ['models', modelId] as const,
};

export function useModels() {
  return useQuery({
    queryKey: queryKeys.models,
    queryFn: ({ signal }) => expectData(api.GET('/api/models', { signal })),
  });
}

export function useModel(modelId: string) {
  return useQuery({
    queryKey: queryKeys.model(modelId),
    queryFn: ({ signal }) =>
      expectData(api.GET('/api/models/{modelId}', { params: { path: { modelId } }, signal })),
  });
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
