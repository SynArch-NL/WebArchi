// What says that an object of the model is gone: the refusal of an edit or a read of it, and the
// reads that the web holds.

import type { QueryClient } from '@tanstack/react-query';
import { AppApiError, type Operation, type ViewContent } from '@webarchi/app-api-client';
import { componentIn } from '@webarchi/editing';

import { queryKeys, readKindOf } from '../api/queries.ts';
import { OperationFailure } from './operations.ts';

/**
 * The codes with which the app-api answers 404 for a model, or an object of it, that it does not
 * have: a read of what an edit changes answers them as an operation does (#455).
 */
const MISSING_CODES: ReadonlySet<string> = new Set([
  'ModelNotFound',
  'FolderNotFound',
  'ConceptNotFound',
  'ViewNotFound',
  'ImageNotFound',
  'ObjectNotFound',
]);

/**
 * Whether a refusal says that what an edit changes no longer exists: an operation's 404, or a 404
 * of the app-api with one of its codes for a missing object, such as a read of a concept before
 * its rename (#455). A 404 without such a code, such as a route that does not exist, is not one.
 */
export function isMissing(error: unknown): boolean {
  return (
    error instanceof AppApiError &&
    error.status === 404 &&
    (error instanceof OperationFailure ||
      (error.code !== undefined && MISSING_CODES.has(error.code)))
  );
}

/**
 * Whether the reads that the web holds say that the target of an operation left the model: a read of
 * a concept, a folder, or a view did not find it, also one that is tried again, or no view as read
 * holds the component. Not for any edit: an object that was just added, or brought back by Undo, is
 * not read yet.
 */
function isGone(client: QueryClient, modelId: string, operation: Operation): boolean {
  const target = 'target' in operation ? operation.target : undefined;
  if (typeof target !== 'object' || !('id' in target)) {
    return false;
  }
  const { id, kind } = target;
  const notFound = (queryKey: readonly unknown[], exact: boolean) =>
    client
      .getQueryCache()
      .findAll({ queryKey, exact })
      .some(({ state }) => isMissing(state.error) || isMissing(state.fetchFailureReason));
  switch (kind) {
    case 'concept':
      // Its own read, or that of its relations or its views.
      return notFound(queryKeys.concept(modelId, id), false);
    case 'folder':
    case 'view':
      return notFound(queryKeys[kind](modelId, id), true);
    case 'component': {
      const views = client
        .getQueriesData<ViewContent>({
          queryKey: queryKeys.model(modelId),
          predicate: ({ queryKey }) => readKindOf(queryKey) === 'view',
        })
        .flatMap(([, content]) => (content === undefined ? [] : [content.view]));
      return views.length > 0 && views.every((view) => componentIn(view, id) === undefined);
    }
    default:
      return false;
  }
}

/**
 * The edit of a field that goes (#571), without the objects that are gone as read: a field goes
 * also because its object was deleted. Nothing when none is left.
 */
export function withoutGone(
  client: QueryClient,
  modelId: string,
  operation: Operation,
): Operation | undefined {
  if (operation.type !== 'compound') {
    return isGone(client, modelId, operation) ? undefined : operation;
  }
  const operations = operation.operations.filter((each) => !isGone(client, modelId, each));
  return operations.length === 0 ? undefined : { ...operation, operations };
}
