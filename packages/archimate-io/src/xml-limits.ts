// The limits of an XML document that a user uploads.
//
// A model file from Archi nests a few levels: the model, its folders and their sub-folders, a
// view, its objects with the objects inside them, and their connections and bendpoints. Archi
// itself, which reads a trusted local file, sets no limit. WebArchi reads uploads, and the cost of
// reading one grows with the square of its nesting depth: the XML parser looks through every open
// element for the namespace of a name without a prefix, which every element of a model file is.
// A hundred thousand nested elements, some kilobytes as an archive, kept the reader busy for most
// of a minute, and a deeper file for longer (issue #290). So a document is refused at a fixed depth, before the walks over the model that
// follow, which recurse as deep as the model nests.

import {
  containedObjects,
  shownArchiId,
  type ArchimateModel,
  type ModelObject,
} from '@webarchi/core';

/**
 * The deepest nesting of elements that a read XML document may have, the root element being 1.
 * It is libxml2's own default limit, which already holds for an exchange file through the
 * validation against the XSDs; a model of Archi stays far below it.
 */
export const MAX_XML_DEPTH = 256;

/** The sentence with which a file that nests deeper than {@link MAX_XML_DEPTH} is refused. */
export const NESTING_TOO_DEEP_MESSAGE = `The file nests its elements deeper than ${String(MAX_XML_DEPTH)} levels.`;

/**
 * The depth at which the Open Exchange format writes every view, wherever it lies in its folders:
 * `model > views > diagrams > view` (the writer of `packages/exchange`, `#views` and `#view`).
 */
export const EXCHANGE_VIEW_DEPTH = 4;

/** The least depth of a view in a model file: `model > folder > view`, the model being 1. */
export const LEAST_VIEW_DEPTH = 3;

/**
 * The levels that the Open Exchange format writes below a diagram object, which it writes as a
 * `node` as many levels below its view as in a model file: its `style > font > color` (the
 * writer's `#nodeStyle` and `#fontElement`).
 */
export const EXCHANGE_NODE_PARTS = 3;

/**
 * The deepest place in a model file at which an object with an ID may lie, the model being 1, so
 * that a model whose objects keep to it exports to a file that opens again in both formats, also
 * after an edit that only gives an object a part (issue #360). A stored model keeps its objects
 * within it, whatever edits made it.
 *
 * - In a model file, the parts that any object may hold one level deeper (its bounds, bendpoints,
 *   properties, features, documentation, or content) lie within {@link MAX_XML_DEPTH}.
 * - In an Open Exchange file, a diagram object lies `EXCHANGE_VIEW_DEPTH - LEAST_VIEW_DEPTH`
 *   levels deeper than in a model file at most, for a view of a top-level folder, and its style
 *   {@link EXCHANGE_NODE_PARTS} levels below it; that binds. A folder lies a level deeper, as an
 *   `item` of `organizations`, with its `label` and `documentation` a level below it; the elements,
 *   relationships, and connections are written flat, a few levels below the model.
 */
export const MAX_OBJECT_DEPTH =
  MAX_XML_DEPTH - EXCHANGE_NODE_PARTS - (EXCHANGE_VIEW_DEPTH - LEAST_VIEW_DEPTH);

/** An object with an ID, and the depth at which it lies in its model file. */
export interface ObjectDepth {
  readonly id: string;
  readonly depth: number;
}

/**
 * Calls `visit` for every object with an ID of a model, with the depth at which it lies in the
 * model's file: every object that a model contains is an element of its file one level below its
 * container, as Archi writes a containment. The walk does not recurse.
 */
function visitObjectDepths(model: ArchimateModel, visit: (found: ObjectDepth) => void): void {
  const objects: unknown[] = [model];
  const depths: number[] = [1];
  while (objects.length > 0) {
    const object = objects.pop();
    const depth = depths.pop() ?? 1;
    // A value that is no object holds nothing; the model checker refuses it where it matters.
    if (typeof object !== 'object' || object === null) {
      continue;
    }
    // The model itself, 1 deep, is no object of the model.
    const { id } = object as { readonly id?: unknown };
    if (typeof id === 'string' && depth > 1) {
      visit({ id, depth });
    }
    for (const child of containedObjects(object as ModelObject)) {
      objects.push(child);
      depths.push(depth + 1);
    }
  }
}

/**
 * An object with an ID that lies deepest in the file of a model, one of those that lie equally
 * deep; none for a model without objects.
 */
export function deepestObject(model: ArchimateModel): ObjectDepth | undefined {
  let deepest: ObjectDepth | undefined;
  visitObjectDepths(model, (found) => {
    if (found.depth > (deepest?.depth ?? 0)) {
      deepest = found;
    }
  });
  return deepest;
}

/**
 * The deepest object of the next content of a stored model that lies deeper than
 * {@link MAX_OBJECT_DEPTH} and deeper than it lay in the current content, or is new there; none
 * when there is none. An import into a stored model refuses what it makes too deep, but not what
 * a model stored before the limit held too deep already and leaves where it was (issue #360).
 */
export function objectMadeTooDeep(
  next: ArchimateModel,
  current: ArchimateModel,
): ObjectDepth | undefined {
  const tooDeep: ObjectDepth[] = [];
  visitObjectDepths(next, (found) => {
    if (found.depth > MAX_OBJECT_DEPTH) {
      tooDeep.push(found);
    }
  });
  if (tooDeep.length === 0) {
    return undefined;
  }
  // The current content is walked only for a next one that holds an object too deep.
  const was = new Map<string, number>();
  visitObjectDepths(current, ({ id, depth }) => {
    was.set(id, Math.max(was.get(id) ?? 0, depth));
  });
  let deepest: ObjectDepth | undefined;
  for (const found of tooDeep) {
    if (found.depth > (was.get(found.id) ?? 0) && found.depth > (deepest?.depth ?? 0)) {
      deepest = found;
    }
  }
  return deepest;
}

/**
 * The sentence for an object that lies, or would lie, deeper than {@link MAX_OBJECT_DEPTH}: `what`
 * names it, as `Object x` or `folder x`, with an ID from a file shortened by `shownArchiId`. An
 * infinite depth is one that the check did not follow to its end.
 */
export function objectTooDeepMessage(what: string, depth: number, would: boolean): string {
  const levels = Number.isFinite(depth) ? String(depth) : `more than ${String(MAX_XML_DEPTH)}`;
  return (
    `${what} ${would ? 'would lie' : 'lies'} ${levels} levels deep in a model file, ` +
    `deeper than the ${String(MAX_OBJECT_DEPTH)} at which an object and its parts still fit within ` +
    `the ${String(MAX_XML_DEPTH)} levels that a model file or an Open Exchange file may nest.`
  );
}

/**
 * The sentence for a model whose objects lie deeper than {@link MAX_OBJECT_DEPTH}, or none: for an
 * import, which refuses such a model as it refuses a file that nests too deep.
 */
export function objectNestingProblem(model: ArchimateModel): string | undefined {
  const deepest = deepestObject(model);
  return deepest === undefined || deepest.depth <= MAX_OBJECT_DEPTH
    ? undefined
    : objectTooDeepMessage(`Object ${shownArchiId(deepest.id)}`, deepest.depth, false);
}
