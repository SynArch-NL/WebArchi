// The operations route of the app-api (ADR-0014) for the web app: an edit of a model, or its dry
// run, and the versions of a selection that an edit names as expected. The web app sends
// operations, never triples (AGENTS.md), and holds no rules of its own: the app-api refuses what
// a model does not allow, with its reason.

import {
  AppApiError,
  type ObjectVersion,
  type Operation,
  type OperationConflict,
  type OperationErrorResponse,
  type OperationResult,
} from '@webarchi/app-api-client';

import { api } from '../api/queries.ts';

/** An operation that the app-api refused, with its reason and, for a conflict, the objects. */
export class OperationFailure extends AppApiError {
  /** The objects that changed since they were read (409 ConflictingChange). */
  readonly conflicts: readonly OperationConflict[];

  constructor(status: number, body: Partial<OperationErrorResponse>) {
    super(
      status,
      typeof body.message === 'string' ? body.message : `The app-api answered ${String(status)}`,
      typeof body.code === 'string' ? body.code : undefined,
    );
    this.name = 'OperationFailure';
    this.conflicts = Array.isArray(body.conflicts) ? body.conflicts : [];
  }
}

/** The app-api's error body, or nothing for an answer that is not one, such as a proxy's page. */
function errorBody(body: unknown): Partial<OperationErrorResponse> {
  return typeof body === 'object' && body !== null ? body : {};
}

/** Applies an operation to a model, or only checks it with `dryRun`. */
export async function applyOperation(
  modelId: string,
  operation: Operation,
  options: { readonly dryRun?: boolean } = {},
): Promise<OperationResult> {
  const { data, error, response } = await api.POST('/api/models/{modelId}/operations', {
    params: { path: { modelId } },
    body: { operation, ...(options.dryRun === true ? { dryRun: true } : {}) },
  });
  if (data !== undefined && response.ok) {
    return data;
  }
  const body: unknown = error;
  throw new OperationFailure(response.status, errorBody(body));
}

/** The app-api answers the versions of at most this many objects per read. */
const VERSIONS_PER_READ = 100;
/** Proxies limit the length of a URL; a read of versions stays well below 8 KiB. */
const MAX_QUERY_LENGTH = 6000;

/**
 * The versions of folders, concepts, and views, read when an edit of a selection starts, such as
 * a move or delete from the model tree, whose nodes carry no version. IDs that the model no longer
 * has are left out.
 */
export async function readVersions(
  modelId: string,
  ids: readonly string[],
): Promise<Map<string, ObjectVersion>> {
  const batches: string[][] = [];
  let batch: string[] = [];
  let length = 0;
  for (const id of new Set(ids)) {
    const part = `ids=${encodeURIComponent(id)}&`.length;
    if (
      batch.length === VERSIONS_PER_READ ||
      (batch.length > 0 && length + part > MAX_QUERY_LENGTH)
    ) {
      batches.push(batch);
      batch = [];
      length = 0;
    }
    batch.push(id);
    length += part;
  }
  if (batch.length > 0) {
    batches.push(batch);
  }
  const answers = await Promise.all(
    batches.map(async (each) => {
      const { data, error, response } = await api.GET('/api/models/{modelId}/versions', {
        params: { path: { modelId }, query: { ids: each } },
      });
      if (data === undefined || !response.ok) {
        const body: unknown = error;
        throw new OperationFailure(response.status, errorBody(body));
      }
      return data.items;
    }),
  );
  return new Map(answers.flat().map((item) => [item.target.id, item]));
}
