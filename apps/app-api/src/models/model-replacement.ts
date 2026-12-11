/**
 * The work of a change of the whole content of a model that depends on the models alone, with no
 * read or write of the store: the check of the next model, its mapping to triples, and their
 * comparison with the stored ones (`model-import.ts`, ADR-0014). The imports run it on the thread
 * of the requests after their merge; `replaceModel`, whose next model comes whole in the body of
 * the request, runs it in the reading process (`file-reading.ts`, issue #470), within the limits
 * of a reading, as its cost grows with that body. A refusal is a {@link ReplacementRefusal}, which
 * crosses to the thread of the requests with its code, as the editor answers it.
 */

import { createHash } from 'node:crypto';

import { objectMadeTooDeep, objectTooDeepMessage } from '@webarchi/archimate-io';
import { checkModel, shownArchiId, type ArchimateModel } from '@webarchi/core';
import {
  ModelRdfError,
  modelTripleCount,
  modelToTriples,
  ownersOf,
  refOf,
  tripleChange,
  type RdfTriple,
  type StoredModel,
  type StoredRdfTriple,
  type TripleChangeSet,
} from '@webarchi/model-rdf';

import { base64Bytes, base64Text } from './base64.ts';
import { unknownClassAt } from './model-classes.ts';
import type {
  OperationResult,
  ReplaceModelOperation,
  TargetVersion,
  VersionedTarget,
} from './operations-contract.ts';
import { objectVersions } from './versions.ts';
import { firstNonXmlCharacter } from './xml-text.ts';

/** The codes of the refusals of the check of a next model and of a `replaceModel`'s content. */
export type ReplacementRefusalCode =
  | 'ConflictingChange'
  | 'InvalidObject'
  | 'UnsupportedImage'
  | 'NestingTooDeep'
  | 'ModelCheckFailed'
  | 'InvalidText'
  | 'ImageTooLarge'
  | 'ModelAboveCapacity';

/** A problem that Archi's model checker finds in the next model. */
export interface ReplacementIssue {
  readonly code: string;
  readonly message: string;
  readonly objectId?: string;
}

/** A next model that is refused, with the editor's code and the checker's problems. */
export class ReplacementRefusal extends Error {
  override readonly name = 'ReplacementRefusal';
  readonly code: ReplacementRefusalCode;
  readonly issues: readonly ReplacementIssue[];

  constructor(
    code: ReplacementRefusalCode,
    message: string,
    issues: readonly ReplacementIssue[] = [],
  ) {
    super(message);
    this.code = code;
    this.issues = issues;
  }
}

/** The version of the whole content of a model: a hash of all triples of its mapping. */
export function contentVersion(triples: Iterable<RdfTriple>): string {
  const keys: string[] = [];
  for (const triple of triples) {
    const { object } = triple;
    keys.push(
      JSON.stringify([
        triple.subject,
        triple.predicate,
        object.termType,
        object.value,
        object.termType === 'literal' ? object.datatype : null,
      ]),
    );
  }
  keys.sort();
  return createHash('sha256').update(keys.join('\n')).digest('hex').slice(0, 32);
}

/**
 * The objects that a change of the whole content changed, with their versions after and before
 * it: those that the model holds before and after it, whose version differs (ADR-0014, issue
 * #365). An import and its inverse expect no version of an object, so the answer gives the one
 * that each had: a client follows its own change from it, and forgets it after an undo or a redo.
 * An object that the change adds or takes away is not named, so the answer follows what the model
 * held, not what the file brings.
 *
 * An object's version covers the triples that belong to it (`ownersOf`), so only an object that a
 * triple of the difference belongs to, deleted or inserted, can have another version after it:
 * the versions are computed for those alone, from their triples, which are found by the owners of
 * each subject once, so that the cost follows the change and the subjects rather than every
 * triple's owners (`changed-objects.test.ts` holds the answer to the versions of every object).
 */
export function changedObjects(
  model: string,
  stored: readonly StoredRdfTriple[],
  next: readonly RdfTriple[],
  difference: TripleChangeSet,
): TargetVersion[] {
  const deleted = new Set(difference.deleteIds);
  const touched = new Set<string>();
  const held = new Set<string>();
  for (const { id, triple } of stored) {
    held.add(triple.subject);
    if (deleted.has(id)) {
      ownersOf(triple.subject).forEach((owner) => touched.add(owner));
    }
  }
  for (const { subject } of difference.insert) {
    ownersOf(subject).forEach((owner) => touched.add(owner));
  }
  const holds = new Set(next.map(({ subject }) => subject));
  const targets = new Map<string, VersionedTarget>();
  for (const owner of touched) {
    const target =
      owner === model
        ? { kind: 'model' as const }
        : held.has(owner)
          ? refOf(model, owner)
          : undefined;
    if (target !== undefined && holds.has(owner)) {
      targets.set(owner, target);
    }
  }
  const belongs = new Map<string, boolean>();
  const theirs = (triples: Iterable<RdfTriple>): RdfTriple[] => {
    const found: RdfTriple[] = [];
    for (const triple of triples) {
      let theirsToo = belongs.get(triple.subject);
      if (theirsToo === undefined) {
        theirsToo = ownersOf(triple.subject).some((owner) => targets.has(owner));
        belongs.set(triple.subject, theirsToo);
      }
      if (theirsToo) {
        found.push(triple);
      }
    }
    return found;
  };
  const was = objectVersions(targets.keys(), theirs(stored.map(({ triple }) => triple)));
  const is = objectVersions(targets.keys(), theirs(next));
  return [...targets].flatMap(([subject, target]) => {
    const previous = was.get(subject);
    const version = is.get(subject);
    return previous === undefined || version === undefined || previous === version
      ? []
      : [{ target, version, previous }];
  });
}

/**
 * The triples of the next model with the images it keeps, refused when Archi would not save it.
 *
 * The two rules of an ID that only an address asks are asked of what comes in, not of what is
 * stored (ADR-0007, issue #326): `isStoredId` says of which objects they are not asked. An
 * import names the objects that the stored model held already, so that a model stored with such
 * an ID still takes an import; `replaceModel`, an inverse, names every object, as it puts back
 * what was stored (ADR-0014).
 *
 * The next model keeps its objects within the depth that an edit leaves them (issue #360): an
 * import adds to folders that may lie deep already, and moves stored folders. An object that
 * `current`, a model stored before that limit, held deeper already, and that lies no deeper in
 * the next model, is left to it, as the edits leave it.
 */
export function nextTriples(
  baseIri: string,
  modelId: string,
  next: ArchimateModel,
  current: ArchimateModel,
  images: ReadonlyMap<string, Uint8Array>,
  isStoredId: (id: string) => boolean,
): RdfTriple[] {
  const tooDeep = objectMadeTooDeep(next, current);
  if (tooDeep !== undefined) {
    throw new ReplacementRefusal(
      'NestingTooDeep',
      objectTooDeepMessage(`Object ${shownArchiId(tooDeep.id)}`, tooDeep.depth, true),
    );
  }
  const problems = checkModel(next, { isStoredId });
  if (problems.length > 0) {
    throw new ReplacementRefusal(
      'ModelCheckFailed',
      "Archi's model checker finds problems in the model, so Archi would not save it",
      problems.map((problem) => ({
        code: problem.code,
        message: problem.message,
        ...(problem.objectId === undefined ? {} : { objectId: problem.objectId }),
      })),
    );
  }
  try {
    return modelToTriples(next, { baseIri, modelId, images, isStoredId });
  } catch (error: unknown) {
    if (error instanceof ModelRdfError) {
      // A text of the next model that a model file cannot hold is InvalidText, as in every other
      // operation (ADR-0007, issue #445), also one that the stored model holds already.
      throw new ReplacementRefusal(
        error.code === 'ImageTooLarge' || error.code === 'InvalidText'
          ? error.code
          : 'InvalidObject',
        error.message,
      );
    }
    throw error;
  }
}

function sameBytes(a: Uint8Array | undefined, b: Uint8Array): boolean {
  if (a === undefined) {
    return false;
  }
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

/**
 * The inverse of a change of the whole content but its model, which is the current one: the
 * version of the content after the change, the images that it added taken away, and the version
 * of the content that it restores, for its proof (issue #488).
 */
export interface InverseParts {
  readonly expected: string;
  readonly images: ReplaceModelOperation['images'];
  /**
   * The version of the content that the inverse writes, as `replaceContent` computes it from the
   * content that the inverse carries (`restoredVersion`); none when that content cannot be mapped.
   */
  readonly restores: string | undefined;
}

/**
 * The version of the content that a `replaceModel` with the stored model `current` writes: that
 * of the mapping of its model whole, with its images, as `replaceContent` maps the content of the
 * operation (review of #488). It is not the version of the stored triples: a list of the stored
 * model keeps the gaps and the order of places that deletes and moves leave (`positions` of
 * `objectsToTriples`), while the mapping of a whole model numbers each list from 0, so a stored
 * model that any delete or move touched has another version than the content that restores it.
 * Undefined when the stored model cannot be mapped, so that no proof is given for it.
 */
export function restoredVersion(
  baseIri: string,
  modelId: string,
  current: StoredModel,
): string | undefined {
  try {
    return contentVersion(
      modelToTriples(current.model, {
        baseIri,
        modelId,
        images: current.images,
        isStoredId: () => true,
      }),
    );
  } catch (error: unknown) {
    if (error instanceof ModelRdfError) {
      return undefined;
    }
    throw error;
  }
}

/**
 * The parts of the inverse: the current content back, with the images that the change added taken
 * away, and the version of that content.
 */
export function inversePartsOf(
  baseIri: string,
  modelId: string,
  current: StoredModel,
  next: readonly RdfTriple[],
  nextImages: ReadonlyMap<string, Uint8Array>,
): InverseParts {
  return {
    expected: contentVersion(next),
    restores: restoredVersion(baseIri, modelId, current),
    images: {
      // An image that the change takes away or gives other bytes comes back as it was.
      add: [...current.images]
        .filter(([path, bytes]) => !sameBytes(nextImages.get(path), bytes))
        .map(([path, bytes]) => ({ path, data: base64Text(bytes) })),
      remove: [...nextImages.keys()].filter((path) => !current.images.has(path)),
    },
  };
}

/** What the work of a `replaceModel` is given: the stored model and the operation. */
export interface ReplaceTask {
  readonly baseIri: string;
  /** The IRI of the model. */
  readonly model: string;
  readonly modelId: string;
  /** The stored triples of the mapping, with their IDs, and the model that they map. */
  readonly stored: readonly StoredRdfTriple[];
  readonly current: StoredModel;
  /** The version of the stored content that the operation expects. */
  readonly expected: string;
  /**
   * The content of the operation, typed as the model that the client says it is; it is checked
   * here before anything reads it as one.
   */
  readonly next: ArchimateModel;
  readonly images: ReplaceModelOperation['images'];
  /**
   * The capacity of the store (`ModelStore.capacity`): a content with more triples is refused
   * (`ModelAboveCapacity`, issue #488), unless it is the content of {@link restores}. Without it,
   * no capacity is checked.
   */
  readonly tripleBudget?: number | undefined;
  /**
   * The version of a content that the model held, from a proof whose MAC the thread of the
   * requests has checked (`restore-proof.ts`): a content of this version is written above the
   * capacity budget.
   */
  readonly restores?: string | undefined;
}

/**
 * What it gives: the difference of the triples, the changed objects, and the parts of the
 * inverse, whose model is the current one, which the thread of the requests holds.
 */
export interface ReplacedContent {
  readonly difference: TripleChangeSet;
  readonly versions: OperationResult['versions'];
  readonly inverse: InverseParts;
}

/**
 * Refuses a content above the capacity budget that does not restore a content of the model (issue
 * #488, ADR-0010), counted as the imports count the model of a file (`modelTripleCount`). A
 * content without a proven version is refused by the count, before Archi's model checker and the
 * mapping; one with a proven version is refused after the mapping when its triples have another
 * version.
 */
function aboveCapacity(count: number, tripleBudget: number): ReplacementRefusal {
  return new ReplacementRefusal(
    'ModelAboveCapacity',
    `The content has ${String(count)} triples; a dataset holds at most ${String(tripleBudget)} ` +
      'in all, and the content is not one that the model held',
  );
}

/**
 * The work of a `replaceModel` (ADR-0014): the version of the stored content against the one the
 * operation expects, the content's check (the model of this ID, every object a class of the
 * metamodel, the images), its capacity unless it restores a content of the model (issue #488),
 * its check by Archi's model checker and its mapping (`nextTriples`), and the difference from the
 * stored triples, with the changed objects and the inverse. It runs in the reading process (issue
 * #470). Throws {@link ReplacementRefusal}.
 */
export function replaceContent(task: ReplaceTask): ReplacedContent {
  const { baseIri, model, modelId, stored, current, next } = task;
  const version = contentVersion(stored.map(({ triple }) => triple));
  if (version !== task.expected) {
    throw new ReplacementRefusal('ConflictingChange', 'The model has changed since it was read');
  }
  const { eClass } = next as { readonly eClass?: unknown };
  if (eClass !== 'ArchimateModel' || next.id !== current.model.id) {
    throw new ReplacementRefusal(
      'InvalidObject',
      'The content is not a model with the ID of this model',
    );
  }
  // The content comes whole from the client: every object names a class of the metamodel, as
  // a restore checks, and the model has its folders.
  const unknown = unknownClassAt(next, 'the model');
  if (unknown !== undefined) {
    throw new ReplacementRefusal('InvalidObject', `${unknown} names no class of the metamodel`);
  }
  if (!Array.isArray(next.folders)) {
    throw new ReplacementRefusal('InvalidObject', 'The model has no folders');
  }
  const images = new Map(current.images);
  for (const path of task.images.remove) {
    images.delete(path);
  }
  for (const image of task.images.add) {
    // An image back under its path as it was, as the restore of addImage puts it back: its
    // bytes need no known format, as an imported model may hold any, but its path is text.
    const character = firstNonXmlCharacter(image.path);
    if (image.path === '' || character !== undefined) {
      throw new ReplacementRefusal(
        'UnsupportedImage',
        `The image path ${JSON.stringify(image.path)} is not valid`,
      );
    }
    const bytes = base64Bytes(image.data);
    if (bytes === undefined) {
      throw new ReplacementRefusal('UnsupportedImage', `The image ${image.path} is not base64`);
    }
    images.set(image.path, bytes);
  }
  const { tripleBudget, restores } = task;
  let triples: RdfTriple[];
  try {
    const count = tripleBudget === undefined ? 0 : modelTripleCount(next, images);
    if (tripleBudget !== undefined && count > tripleBudget && restores === undefined) {
      throw aboveCapacity(count, tripleBudget);
    }
    triples = nextTriples(baseIri, modelId, next, current.model, images, () => true);
    if (
      tripleBudget !== undefined &&
      count > tripleBudget &&
      contentVersion(triples) !== restores
    ) {
      throw aboveCapacity(count, tripleBudget);
    }
  } catch (error: unknown) {
    // A model whose objects lack the lists of their class cannot be visited by the checker.
    if (error instanceof TypeError) {
      throw new ReplacementRefusal(
        'InvalidObject',
        `The content is not a model that Archi opens: ${error.message}`,
      );
    }
    throw error;
  }
  const difference = tripleChange(stored, triples);
  return {
    difference,
    versions: changedObjects(model, stored, triples, difference),
    inverse: inversePartsOf(baseIri, modelId, current, triples, images),
  };
}
