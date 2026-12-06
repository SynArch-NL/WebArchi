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

import { containedObjects, type ArchimateModel, type ModelObject } from '@webarchi/core';

/**
 * The deepest nesting of elements that a read XML document may have, the root element being 1.
 * It is libxml2's own default limit, which already holds for an exchange file through the
 * validation against the XSDs; a model of Archi stays far below it.
 */
export const MAX_XML_DEPTH = 256;

/** The sentence with which a file that nests deeper than {@link MAX_XML_DEPTH} is refused. */
export const NESTING_TOO_DEEP_MESSAGE = `The file nests its elements deeper than ${String(MAX_XML_DEPTH)} levels.`;

/**
 * The deepest place in a model file at which an object with an ID may lie, the model being 1: one
 * level above {@link MAX_XML_DEPTH}, so that the parts that any object may hold one level deeper
 * (its bounds, bendpoints, properties, features, documentation, or content) always fit in the file
 * (issue #360). A stored model keeps its objects within it, whatever edits made it, so that its
 * export opens again, also after an edit that only gives an object a part.
 */
export const MAX_OBJECT_DEPTH = MAX_XML_DEPTH - 1;

/** An object with an ID, and the depth at which it lies in its model file. */
export interface ObjectDepth {
  readonly id: string;
  readonly depth: number;
}

/**
 * An object with an ID that lies deepest in the file of a model, one of those that lie equally
 * deep; none for a model without objects. Every object that a model contains is an
 * element of its file one level below its container, as Archi writes a containment. The walk does
 * not recurse.
 */
export function deepestObject(model: ArchimateModel): ObjectDepth | undefined {
  let deepest: ObjectDepth | undefined;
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
    if (typeof id === 'string' && depth > Math.max(deepest?.depth ?? 0, 1)) {
      deepest = { id, depth };
    }
    for (const child of containedObjects(object as ModelObject)) {
      objects.push(child);
      depths.push(depth + 1);
    }
  }
  return deepest;
}

/**
 * The sentence for an object that lies, or would lie, deeper than {@link MAX_OBJECT_DEPTH}: `what`
 * names it, as `Object x` or `folder x`. An infinite depth is one that the check did not follow
 * to its end.
 */
export function objectTooDeepMessage(what: string, depth: number, would: boolean): string {
  const levels = Number.isFinite(depth) ? String(depth) : `more than ${String(MAX_XML_DEPTH)}`;
  return (
    `${what} ${would ? 'would lie' : 'lies'} ${levels} levels deep in a model file, ` +
    `deeper than the ${String(MAX_OBJECT_DEPTH)} at which an object still holds its parts within ` +
    `the ${String(MAX_XML_DEPTH)} levels that a model file may nest.`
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
    : objectTooDeepMessage(`Object ${deepest.id}`, deepest.depth, false);
}
