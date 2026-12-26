/**
 * The edit of one object (ADR-0014): the object is read with what it owns, its version is checked,
 * a part changes it, and it is written back with the partial mapping of `model-rdf`, in one change
 * with the last change of the model. An unchanged object is no change (Archi:
 * `EObjectFeatureCommand`).
 */

import { RDF_TERMS, isSubtypeOf, type ModelObject } from '@webarchi/core';
import { objectsToTriples, tripleChange, triplesToObjects } from '@webarchi/model-rdf';

import { valueOf } from '../../healthydata/stored-triples.ts';
import { toTripleInput } from '../model-store.ts';
import type { Operation, Target } from '../operations-contract.ts';
import { objectVersion } from '../versions.ts';
import type { Built, EditorContext } from './context.ts';
import { describe, OperationError } from './errors.ts';

/** The stored object that an operation changes, with what a change asks of it. */
export interface EditedObject {
  readonly target: Target;
  readonly object: ModelObject;
  /** Its attributes and lists by their names. */
  readonly values: Readonly<Record<string, unknown>>;
  /** A text of it; empty when it has none. */
  readonly old: (name: string) => string;
  /** Refuses an object of another class than the one that has the attribute. */
  readonly requireClass: (eClass: string, attribute: string) => void;
  /** Refuses an object without the interface of Archi's metamodel that has the attribute. */
  readonly requireInterface: (name: string, attribute: string) => void;
}

/** The object with a change, with the inverse that sets it back. */
export interface ObjectChange {
  readonly changed: ModelObject;
  /** The inverse, which expects the version that the change gives the object. */
  readonly inverse: (version: string) => Operation;
}

/** The object of an operation, as its change takes it. */
function editedObject(target: Target, object: ModelObject): EditedObject {
  const values: EditedObject['values'] = { ...object };

  const old = (name: string) => {
    const value = values[name];
    return typeof value === 'string' ? value : '';
  };
  const requireClass = (eClass: string, attribute: string) => {
    if (object.eClass !== eClass) {
      throw new OperationError(
        'NotApplicable',
        `${describe(target)} is a ${object.eClass}, which has no ${attribute}`,
      );
    }
  };
  // Archi's interfaces decide which objects have the attribute of their own: a diagram
  // component that shows a concept (DiagramModelArchimateComponent) or a view
  // (DiagramModelReference) takes its name from it, and only Documentable, TextContent, and
  // Properties objects have documentation, text, and properties.
  const requireInterface = (name: string, attribute: string) => {
    if (!isSubtypeOf(object.eClass, name)) {
      throw new OperationError(
        'NotApplicable',
        `${describe(target)} is a ${object.eClass}, which has no ${attribute} of its own`,
      );
    }
  };
  return { target, object, values, old, requireClass, requireInterface };
}

/** Builds the edit of one object; `change` refuses it or answers the object as it becomes. */
export async function buildObjectEdit(
  context: EditorContext,
  edit: {
    readonly model: string;
    readonly modelId: string;
    readonly target: Target;
    readonly operation: { readonly type: Operation['type']; readonly expected: string };
    readonly at: string;
  },
  change: (edited: EditedObject) => ObjectChange | Promise<ObjectChange>,
): Promise<Built> {
  const { model, modelId, target, operation, at } = edit;

  const read = await context.snapshot(model, modelId, target);
  if (read.version !== operation.expected) {
    throw new OperationError(
      'ConflictingChange',
      `${describe(target)} has changed since it was read`,
      { conflicts: [{ target, expected: operation.expected, version: read.version }] },
    );
  }
  const object = triplesToObjects(
    read.stored.map(({ triple }) => triple),
    model,
    [read.subject],
  ).get(read.subject);
  if (object === undefined) {
    throw new OperationError('ObjectNotFound', `The model has no ${describe(target)}`);
  }
  const { changed, inverse } = await change(editedObject(target, object));
  const container = valueOf(read.own, RDF_TERMS.container);
  const position = valueOf(read.own, RDF_TERMS.position);
  // A connection keeps its place among the connections that end at its target, which the part
  // written here (the connection alone) cannot tell.
  const targetPosition = valueOf(read.own, RDF_TERMS.targetPosition);
  const next = objectsToTriples(
    [
      {
        object: changed,
        ...(container === undefined ? {} : { container }),
        ...(position === undefined ? {} : { position: Number(position) }),
      },
    ],
    {
      baseIri: context.baseIri,
      modelId,
      ...(targetPosition === undefined || target.kind === 'model'
        ? {}
        : { targetPositions: new Map([[target.id, Number(targetPosition)]]) }),
    },
  );
  const version = objectVersion(read.subject, next);
  const set = tripleChange(read.stored, next);
  const versions = [{ target, version }];
  if (set.deleteIds.length === 0 && set.insert.length === 0) {
    return { change: undefined, versions, inverse: inverse(version) };
  }
  const last = context.lastChange(model, read.modelOwn, {
    by: context.actor(),
    at,
    operation: operation.type,
  });
  return {
    change: {
      deleteTripleIds: [...set.deleteIds, ...last.deleteIds],
      insert: [...set.insert, ...last.insert].map(toTripleInput),
    },
    versions,
    inverse: inverse(version),
  };
}
