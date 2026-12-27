// Which connections an operation adds to a view that exists (#603): a drawn connection, those of a
// drop from the model tree, and those that ARM adds in a nesting, each an `addComponents` that names
// them with their ends. A view shows them only after its read, so an edit that depends on the
// connections between two objects asks here what the edits before it added. A paste adds
// connections too, but only between objects that it adds itself, which no gesture can take before
// the view shows both.

import type { Operation } from '@webarchi/app-api-client';

/** The two ends of a connection that an operation adds. */
export interface AddedConnection {
  readonly sourceId: string;
  readonly targetId: string;
}

/** The connections that an operation adds between components of a view, in its order. */
export function connectionsAddedBy(operation: Operation): readonly AddedConnection[] {
  if (operation.type === 'compound') {
    return operation.operations.flatMap((each) => connectionsAddedBy(each));
  }
  if (operation.type !== 'addComponents') {
    return [];
  }
  return operation.components.flatMap(({ object: { source, target } }) =>
    typeof source === 'string' && typeof target === 'string'
      ? [{ sourceId: source, targetId: target }]
      : [],
  );
}
