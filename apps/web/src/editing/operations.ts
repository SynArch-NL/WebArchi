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

import type { QueryClient } from '@tanstack/react-query';

import { api, modelQuery, uncancelled } from '../api/queries.ts';
import { targetOf, type Addressable, type Target } from './targets.ts';

/** An operation that the app-api refused, with its reason and, for a conflict, the objects. */
export class OperationFailure extends AppApiError {
  /** The objects that changed since they were read (409 ConflictingChange). */
  readonly conflicts: readonly OperationConflict[];
  /** The problems of an imported file or of the model it gives (InvalidFile, ModelCheckFailed). */
  readonly issues: NonNullable<OperationErrorResponse['issues']>;

  constructor(status: number, body: Partial<OperationErrorResponse>) {
    super(
      status,
      typeof body.message === 'string' ? body.message : `The app-api answered ${String(status)}`,
      typeof body.code === 'string' ? body.code : undefined,
    );
    this.name = 'OperationFailure';
    this.conflicts = Array.isArray(body.conflicts) ? body.conflicts : [];
    this.issues = Array.isArray(body.issues) ? body.issues : [];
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

/** A target of an edit with the version that the edit expects. */
export interface Expected {
  readonly target: Target;
  readonly expected: string;
}

/**
 * The targets of selected objects with their versions as they are now, for an edit that starts
 * from a selection rather than from a read that shows the object: the model's from its details,
 * the others' from the versions route. An object that the model no longer has fails the read as
 * ObjectNotFound, as the operation would.
 */
export async function readExpected(
  modelId: string,
  client: QueryClient,
  objects: readonly Addressable[],
): Promise<Expected[]> {
  const targets = objects.flatMap((object) => {
    const target = targetOf(object);
    return target === undefined ? [] : [target];
  });
  const ids = targets.flatMap((target) => (target.kind === 'model' ? [] : [target.id]));
  const [versions, model] = await Promise.all([
    ids.length === 0 ? new Map<string, ObjectVersion>() : readVersions(modelId, ids),
    targets.some((target) => target.kind === 'model')
      ? uncancelled(() => client.query({ ...modelQuery(modelId), staleTime: 0 }))
      : undefined,
  ]);
  return targets.map((target) => {
    const expected = target.kind === 'model' ? model?.version : versions.get(target.id)?.version;
    if (expected === undefined) {
      throw new OperationFailure(404, {
        code: 'ObjectNotFound',
        message: `The model has no ${target.kind} ${target.kind === 'model' ? '' : target.id}`,
      });
    }
    return { target, expected };
  });
}

/** A target with the version that an edit expects and the name read with that version. */
export interface Current extends Expected {
  readonly name: string;
}

/**
 * The targets of objects with their versions and names as they are now, each pair from one read,
 * by the ID of the object (the model's ID for the model): for an edit that derives a new name from
 * the stored one, as a replace does, so that a name read apart from its version can never be
 * older than it. An object that the model no longer has is left out.
 */
export async function readCurrent(
  modelId: string,
  client: QueryClient,
  objects: readonly Addressable[],
): Promise<Map<string, Current>> {
  const wanted = objects.flatMap((object) => {
    const target = targetOf(object);
    return target === undefined ? [] : [{ id: object.id, target }];
  });
  const ids = wanted.flatMap(({ target }) => (target.kind === 'model' ? [] : [target.id]));
  const [versions, model] = await Promise.all([
    ids.length === 0 ? new Map<string, ObjectVersion>() : readVersions(modelId, ids),
    wanted.some(({ target }) => target.kind === 'model')
      ? uncancelled(() => client.query({ ...modelQuery(modelId), staleTime: 0 }))
      : undefined,
  ]);
  const current = new Map<string, Current>();
  for (const { id, target } of wanted) {
    const read =
      target.kind === 'model'
        ? model === undefined
          ? undefined
          : { version: model.version, name: model.name }
        : versions.get(target.id);
    if (read !== undefined) {
      current.set(id, { target, expected: read.version, name: read.name });
    }
  }
  return current;
}
