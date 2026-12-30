// The last change of a model (ADR-0009, ADR-0014): who changed it, when, and with which operation,
// from the values of the model resource's triples. The read of a model and its validation answer
// it the same way, so that a client can compare the two. The conditional reads of a model name the one
// that their answer holds in a header (ADR-0019), the read of the model among them.

import { RDF_TERMS } from '@webarchi/core';

import type { LastChange } from './read-contract.ts';

/**
 * The header of a read of a model's content with the last change that its answer holds: that change and
 * every change before it are in the answer, and a later one may be missing. As JSON, `null` for a model
 * that was never changed.
 */
export const LAST_CHANGE_HEADER = 'x-webarchi-last-change';

/** The value of that header, in ASCII, as a header can hold no other text as it is. */
export function lastChangeHeader(lastChange: LastChange | undefined): string {
  return JSON.stringify(lastChange ?? null).replace(
    /[^ -~]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

/** The last change from the value of each predicate of the model resource, when it has one. */
export function lastChangeFrom(value: (predicate: string) => string | undefined): {
  lastChange?: LastChange;
} {
  const by = value(RDF_TERMS.lastChangedBy);
  const at = value(RDF_TERMS.lastChangedAt);
  const operation = value(RDF_TERMS.lastOperation);
  return by === undefined || at === undefined || operation === undefined
    ? {}
    : { lastChange: { by, at: new Date(at).toISOString(), operation } };
}
