/**
 * What the editor asks of an operation by itself, whatever the model holds (ADR-0014): its texts, the
 * classes of the objects that it carries, how deep they nest, how many they are, and which targets
 * it names; and that its inverse fits the operations contract.
 *
 * The size and the nesting are asked before anything is read, and the inverse before anything is
 * written. The rest is asked where the builder of the operation asks it, which can be after a read:
 * an edit of one object compares the version first, so a stale edit with a text that no file can
 * hold is a conflict.
 */

import { MAX_XML_DEPTH } from '@webarchi/archimate-io';

import { unknownClassAt } from '../model-classes.ts';
import { operationSizeProblem } from '../operation-size.ts';
import type { Operation, Target, VersionedTarget } from '../operations-contract.ts';
import { isOperation, refusedOnlyForListLength } from '../operations-contract.ts';
import { firstNonXmlCharacter } from '../xml-text.ts';
import { describe, OperationError } from './errors.ts';

/** Refuses a text that no .archimate file can hold. */
export function assertXmlText(text: string, what: string): void {
  const character = firstNonXmlCharacter(text);
  if (character !== undefined) {
    throw new OperationError(
      'InvalidText',
      `The ${what} holds the character ${character}, which an .archimate file cannot hold`,
    );
  }
}

/**
 * Checks every text of a restored object and of what it contains: a restore takes its objects from
 * the client, as every other write takes its texts.
 */
export function assertXmlTexts(value: unknown, where: string): void {
  if (typeof value === 'string') {
    assertXmlText(value, where);
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => {
      assertXmlTexts(item, `${where}[${String(index)}]`);
    });
  } else if (typeof value === 'object' && value !== null) {
    for (const [name, item] of Object.entries(value)) {
      assertXmlTexts(item, `${where}.${name}`);
    }
  }
}

/**
 * The objects that an operation holds above an object of the model: a compound, the operation in
 * it, and what holds the object there, such as a restored object or a snapshot.
 */
const OPERATION_ENVELOPE_DEPTH = 3;

/**
 * Refuses an operation whose JSON nests deeper than a model file may (issue #294): an object of
 * the model that a restore, a paste, or a replaceModel carries holds at most `MAX_XML_DEPTH`
 * objects inside one another, as the readers of a model file take, below the few objects of the
 * operation itself. The walks over those objects recurse as deep as they nest, so one nested some
 * thousands deep, a few kilobytes of JSON, overflowed the stack and answered 500. This walk does
 * not recurse; an array directly inside an array counts as a level, as an object does.
 */
export function assertNesting(operation: unknown): void {
  const limit = MAX_XML_DEPTH + OPERATION_ENVELOPE_DEPTH;
  const values: unknown[] = [operation];
  const depths: number[] = [0];
  while (values.length > 0) {
    const value = values.pop();
    const depth = depths.pop() ?? 0;
    if (typeof value !== 'object' || value === null) {
      continue;
    }
    const inArray = Array.isArray(value);
    for (const item of inArray ? value : Object.values(value)) {
      if (typeof item !== 'object' || item === null) {
        continue;
      }
      // An array is a list of its parent object, on the same level; anything else is one deeper.
      const next = Array.isArray(item) && !inArray ? depth : depth + 1;
      if (next >= limit) {
        throw new OperationError(
          'InvalidObject',
          `The operation nests its objects deeper than ${String(MAX_XML_DEPTH)} levels`,
        );
      }
      values.push(item);
      depths.push(next);
    }
  }
}

/**
 * Refuses an operation that is larger than an operation may be, before anything is read: the
 * items inside the objects of the model that it carries, which the contract does not describe
 * (issue #359). The arrays and records of the contract are refused by its schema first.
 */
export function assertSize(operation: unknown): void {
  const problem = operationSizeProblem(operation);
  if (problem !== undefined) {
    throw new OperationError('InvalidObject', problem);
  }
}

/**
 * Refuses an edit whose inverse the route could not answer, before anything is written: a stored
 * value that the contract does not take would otherwise leave the edit stored without an undo.
 * An inverse that is larger than an operation may be is refused as too large (issue #359): one
 * with more items than an operation takes, which a model can hold when its dataset has a capacity
 * budget far above the default (ADR-0010), or one with a list longer than the contract takes for
 * it, as the bendpoints of a connection that a model file brought can be, when that is all the
 * contract refuses in it; any other stored value that it refuses is 500, wherever it is. An edit of fewer objects
 * avoids it only where the inverse grows with the objects edited: not for an import, whose inverse
 * carries the whole model, nor for the undo of an import, nor for the delete or edit of one object
 * that alone holds too much.
 */
export function assertInverse(built: { readonly inverse: Operation }): void {
  const problem = operationSizeProblem(built.inverse);
  if (problem !== undefined) {
    throw new OperationError(
      'RequestTooLarge',
      `The ${built.inverse.type} that would undo this edit is larger than an operation may be: ${problem}`,
    );
  }
  const fits = isOperation(built.inverse);
  if (!fits && refusedOnlyForListLength(built.inverse)) {
    throw new OperationError(
      'RequestTooLarge',
      `The ${built.inverse.type} that would undo this edit is larger than an operation may be: ` +
        'a list of it holds more items than the operations contract takes for that list',
    );
  }
  if (!fits) {
    throw new OperationError(
      'StoredModelInvalid',
      `The ${built.inverse.type} that would undo this edit does not fit the operations contract`,
    );
  }
}

/** Refuses an object that names no class of the metamodel, or that contains such an object. */
export function assertModelClasses(value: unknown, where: string): void {
  const found = unknownClassAt(value, where);
  if (found !== undefined) {
    throw new OperationError('InvalidObject', `${found} names no class of the metamodel`);
  }
}

/**
 * Refuses diagram components among the targets of an operation of the model tree: a component is
 * added to, moved within, and removed from its view by the view operations (iteration 11).
 */
export function refuseComponents(targets: readonly Target[], what: string): void {
  const component = targets.find((target) => target.kind === 'component');
  if (component !== undefined) {
    throw new OperationError(
      'NotApplicable',
      `${describe(component)} is a diagram component, which is ${what}`,
    );
  }
}

/**
 * Refuses an operation that names a target twice, before it reads anything (issue #359): each
 * would be read again, and the inverse of an edit names each object once.
 */
export function refuseTwice(targets: readonly VersionedTarget[], what: string): void {
  const named = new Set<string>();
  for (const target of targets) {
    const key = describe(target);
    if (named.has(key)) {
      throw new OperationError('InvalidObject', `The ${what} names ${key} twice`);
    }
    named.add(key);
  }
}
