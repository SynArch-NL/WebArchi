// Which operations bring objects into a container of a view that exists (ADR-0014, #476, #506): those
// that add new objects to it, and those that nest an object of the view in another container. A shell
// shows a new object only once it has read the view again, and so it shows a nesting that the view did
// not make itself, so a gesture that depends on every child of a container (Order ▸, Delete from View
// (keep children)) has to know that one may be missing from the container as shown. A connection is no
// object here: no container has it among its children. A view that an operation makes or restores as a
// whole is not open yet, so nothing is missing from it. The app-api's tests hold this to what the
// operations and inverses that they run do to a stored model.

import type { Operation } from '@webarchi/app-api-client';

import { READS_OF } from './reads-of.ts';

type SingleOperation = Exclude<Operation, { type: 'compound' }>;
type SingleType = SingleOperation['type'];

const isConnection = (object: { readonly eClass?: unknown }): boolean =>
  object.eClass === 'DiagramModelArchimateConnection' || object.eClass === 'DiagramModelConnection';

/** The operation types that can add objects to a view that exists, and whether an operation does. */
const CAN_ADD: {
  readonly [T in SingleType]?: (operation: Extract<SingleOperation, { type: T }>) => boolean;
} = {
  addComponents: ({ components }) => components.some(({ object }) => !isConnection(object)),
  paste: () => true,
  // The inverse of a delete, as the Undo of one and the Redo of a new object send it. What it puts in
  // a folder is a concept, a folder, or a whole view.
  restore: ({ objects }) =>
    objects.some(({ container, object }) => container.kind !== 'folder' && !isConnection(object)),
  // An import that updates a view, and its inverse, whatever they change of the views.
  importModel: () => true,
  replaceModel: () => true,
};

/**
 * Whether an operation adds objects to a view that exists, not only connections. A nesting adds none:
 * a view shows those of its own edits at once, so only `bringsObjects` counts it.
 */
export function addsObjects(operation: Operation): boolean {
  if (operation.type === 'compound') {
    return operation.operations.some((each) => addsObjects(each));
  }
  const adds = CAN_ADD[operation.type] as ((operation: SingleOperation) => boolean) | undefined;
  return adds?.(operation) === true;
}

/**
 * Whether an operation brings objects into a container of a view that exists: it adds them to the view,
 * or it nests them in another container, as the Undo and the Redo of a nesting do, which a view shows
 * only after its read. So does the Redo of Delete from View (keep children), for the container above.
 */
export function bringsObjects(operation: Operation): boolean {
  if (operation.type === 'compound') {
    return operation.operations.some((each) => bringsObjects(each));
  }
  return operation.type === 'reparentComponents' || addsObjects(operation);
}

/**
 * Whether another tab's operation may have brought objects into a container of a view that exists
 * (`bringsObjects`), from the types of its parts alone, as a model's event stream names them
 * (ADR-0019): so may one without parts, and one of a type that this client does not know.
 */
export function mayBringObjects(types: readonly string[]): boolean {
  return (
    types.length === 0 ||
    types.some((type) => type === 'reparentComponents' || type in CAN_ADD || !(type in READS_OF))
  );
}
