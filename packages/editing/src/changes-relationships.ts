// Which operations change the relationships of a model: which there are, or their ends (ADR-0014, #609).
// A gesture that goes by the relationships of its elements, such as a nesting for which ARM may ask, waits
// for the edits before it that can change one, and for no other. A name, a specialization, and the
// attributes of a relationship do not count, as no such gesture goes by them. The app-api's tests hold this
// to what the operations and their inverses do to a stored model.

import type { Operation } from '@webarchi/app-api-client';
import { isRelationshipType } from '@webarchi/core';

type SingleOperation = Exclude<Operation, { type: 'compound' }>;
type SingleType = SingleOperation['type'];

/**
 * The relationships that an edit can change, each by the concepts at its two ends, none for an empty list;
 * `any` when it does not tell which.
 */
export type ChangedRelationships = 'any' | readonly (readonly [source: string, target: string])[];

const NONE: ChangedRelationships = [];

/** The operation types that can change one, and which, as far as they tell. */
const CAN_CHANGE: {
  readonly [T in SingleType]?: (
    operation: Extract<SingleOperation, { type: T }>,
  ) => ChangedRelationships;
} = {
  createRelationship: ({ source, target }) => [[source, target]],
  // Whether the connection shows a relationship is not told.
  reconnect: () => 'any',
  invertRelationships: () => 'any',
  setConnectionEnds: ({ relationships }) => (relationships.length > 0 ? 'any' : NONE),
  // An element takes its relationships along, and a folder what it holds; whether a concept is an
  // element or a relationship is not told. A component leaves only its view.
  delete: ({ targets }) =>
    targets.some(({ target }) => target.kind === 'concept' || target.kind === 'folder')
      ? 'any'
      : NONE,
  restore: ({ objects }) =>
    objects.some(({ object }) => object.eClass === 'Folder' || isRelationshipType(object.eClass))
      ? 'any'
      : NONE,
  paste: () => 'any',
  // Another ID of a concept is another end of its relationships.
  changeId: () => 'any',
  importModel: () => 'any',
  importCsv: () => 'any',
  replaceModel: () => 'any',
};

/** The relationships that an operation can change: which there are, or their ends. */
export function relationshipsChangedBy(operation: Operation): ChangedRelationships {
  if (operation.type === 'compound') {
    const parts = operation.operations.map((each) => relationshipsChangedBy(each));
    return parts.includes('any') ? 'any' : parts.flatMap((part) => (part === 'any' ? [] : part));
  }
  const changes = CAN_CHANGE[operation.type] as
    ((operation: SingleOperation) => ChangedRelationships) | undefined;
  return changes?.(operation) ?? NONE;
}

/**
 * Whether one of them can be a relationship of these concepts: to one another or to `others`, or to any
 * concept without `others`.
 */
export const changesOneOf = (
  changed: ChangedRelationships,
  conceptIds: readonly string[],
  others?: readonly string[],
): boolean =>
  changed === 'any' ||
  changed.some(
    (ends) =>
      ends.some((id) => conceptIds.includes(id)) &&
      (others === undefined || ends.every((id) => conceptIds.includes(id) || others.includes(id))),
  );
