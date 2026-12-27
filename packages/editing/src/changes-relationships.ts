// Which operations change the relationships of a model: which there are, or their ends (ADR-0014, #609).
// A gesture that goes by the relationships of its elements, such as a nesting for which ARM may ask, waits
// for the edits before it that can change one, and for no other. A name, a specialization, and the
// attributes of a relationship do not count, as no such gesture goes by them. The app-api's tests hold this
// to what the operations and their inverses do to a stored model.

import type { Operation } from '@webarchi/app-api-client';
import { isRelationshipType } from '@webarchi/core';

type SingleOperation = Exclude<Operation, { type: 'compound' }>;
type SingleType = SingleOperation['type'];

/** The concepts whose relationships an edit can change, none for an empty list; `any` when not known. */
export type RelatedConcepts = 'any' | readonly string[];

const NONE: RelatedConcepts = [];

/** The operation types that can change one, and of which concepts, as far as they tell. */
const CAN_CHANGE: {
  readonly [T in SingleType]?: (
    operation: Extract<SingleOperation, { type: T }>,
  ) => RelatedConcepts;
} = {
  createRelationship: ({ source, target }) => [source, target],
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

/** The concepts whose relationships an operation can change: which there are, or their ends. */
export function relationshipsChangedBy(operation: Operation): RelatedConcepts {
  if (operation.type === 'compound') {
    const parts = operation.operations.map((each) => relationshipsChangedBy(each));
    return parts.includes('any') ? 'any' : [...new Set(parts.flat())];
  }
  const changes = CAN_CHANGE[operation.type] as
    ((operation: SingleOperation) => RelatedConcepts) | undefined;
  return changes?.(operation) ?? NONE;
}

/** Whether what is changed so can be a relationship of one of the concepts. */
export const changesOneOf = (
  changed: RelatedConcepts,
  conceptIds: readonly (string | undefined)[],
): boolean => changed === 'any' || changed.some((id) => conceptIds.includes(id));
