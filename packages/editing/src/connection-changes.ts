// Which connections an operation adds to a view that exists, or moves (#603): a drawn connection, those
// of a drop from the model tree, and those that ARM adds in a nesting, each an `addComponents` that names
// them with their ends; and a reconnect and a turn of relationships, which do not tell them. An edit
// that depends on the connections between two objects asks here what the edits before it changed that
// its scene does not have. A paste adds connections too, but only between objects that it adds itself,
// which no gesture can take before the view shows both.

import type { Operation } from '@webarchi/app-api-client';

/** The ends of a connection that an operation adds; none for one that it moves, which may have any. */
export interface ChangedConnection {
  readonly sourceId?: string;
  readonly targetId?: string;
}

/** The connections that an operation adds between components of a view, or moves, in its order. */
export function connectionsChangedBy(operation: Operation): readonly ChangedConnection[] {
  switch (operation.type) {
    case 'compound':
      return operation.operations.flatMap((each) => connectionsChangedBy(each));
    case 'addComponents':
      return operation.components.flatMap(({ object: { source, target } }) =>
        typeof source === 'string' && typeof target === 'string'
          ? [{ sourceId: source, targetId: target }]
          : [],
      );
    // Which ends the connections had is not told, and neither is which connections move along, as those
    // of the same relationship do.
    case 'reconnect':
    case 'invertRelationships':
      return [{}];
    default:
      return [];
  }
}
