// The operations of the app-api as the web app sends them (`@webarchi/editing`, ADR-0014): the
// app-api client of the web is bound, and the model's details are read through the query client,
// so that an edit of the model itself expects the version that the cache then shows. The web app
// sends operations, never triples (AGENTS.md).

import type { QueryClient } from '@tanstack/react-query';
import type { ObjectVersion, Operation, OperationResult } from '@webarchi/app-api-client';
import {
  applyOperation as apply,
  OperationFailure,
  readCurrent as currentOf,
  readExpected as expectedOf,
  readVersions as versionsOf,
  type Addressable,
  type Current,
  type EditingReads,
  type Expected,
} from '@webarchi/editing';

import { api, modelQuery, readQuery } from '../api/queries.ts';

export { OperationFailure, type Current, type Expected } from '@webarchi/editing';

/** Applies an operation to a model, or only checks it with `dryRun`, which `signal` may end. */
export function applyOperation(
  modelId: string,
  operation: Operation,
  options: { readonly dryRun?: boolean; readonly signal?: AbortSignal } = {},
): Promise<OperationResult> {
  return apply(api, modelId, operation, options);
}

/** The versions of folders, concepts, and views, read when an edit of a selection starts. */
export function readVersions(
  modelId: string,
  ids: readonly string[],
): Promise<Map<string, ObjectVersion>> {
  return versionsOf(api, modelId, ids);
}

/**
 * The reads of an edit: the web's app-api, and the model's details read now through the query
 * client, whose cache keeps the answer for what shows the model.
 */
const readsOf = (modelId: string, client: QueryClient): EditingReads => ({
  api,
  modelId,
  model: () => readQuery(client, { ...modelQuery(modelId), staleTime: 0 }),
});

/**
 * The targets of selected objects with their versions as they are now; one that the model no longer
 * has fails the read, or is left out.
 */
export function readExpected(
  modelId: string,
  client: QueryClient,
  objects: readonly Addressable[],
  options?: { readonly leaveOutGone: boolean },
): Promise<Expected[]> {
  return expectedOf(readsOf(modelId, client), objects, options);
}

/** The targets of objects with their versions and names as they are now, by the object's ID. */
export function readCurrent(
  modelId: string,
  client: QueryClient,
  objects: readonly Addressable[],
): Promise<Map<string, Current>> {
  return currentOf(readsOf(modelId, client), objects);
}

/** An object has another name than the user saw as the rename of it began: a conflict, as with a version. */
export const renamedSince = (id: string): OperationFailure =>
  new OperationFailure(409, {
    code: 'ConflictingChange',
    message: `${id} no longer has the name that was shown`,
  });
