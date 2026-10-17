// The last change of a model (ADR-0009, ADR-0014): who changed it, when, and with which operation,
// from the values of the model resource's triples. The read of a model and its validation answer
// it the same way, so that a client can compare the two.

import { RDF_TERMS } from '@webarchi/core';

import type { LastChange } from './read-contract.ts';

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
