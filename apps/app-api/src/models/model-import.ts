/**
 * The import of a model into a stored model (iteration 17) and its inverse, which sets the whole
 * content of a model: the operations `importModel` and `replaceModel` (ADR-0014). Both read the
 * stored model whole, as the export does, compute the next model in memory, check it with Archi's
 * model checker, and write the difference of the triples of the mapping in one transaction. The
 * version of the whole content, a hash of those triples, is what `replaceModel` expects, so that
 * an undo meets every change that another session made in between.
 *
 * The provenance and the last change of the model are no triples of the mapping, so the
 * difference keeps them; the last change is replaced as by every operation.
 */

import { createHash } from 'node:crypto';

import { objectMadeTooDeep, objectTooDeepMessage } from '@webarchi/archimate-io';
import {
  ModelImportConflict,
  RDF_TERMS,
  checkModel,
  imagePathsOf,
  importModel,
  shownArchiId,
  visitModel,
  type ArchimateModel,
  type ImportModelResult,
  type RelationshipsMatrix,
} from '@webarchi/core';
import {
  ModelRdfError,
  modelToTriples,
  ownersOf,
  refOf,
  tripleChange,
  triplesToModel,
  type RdfTriple,
  type StoredModel,
  type StoredRdfTriple,
  type TripleChangeSet,
} from '@webarchi/model-rdf';

import type { HealthyDataClient, StoredTriple } from '../healthydata/client.ts';
import type { TripleChange } from '../healthydata/client.ts';
import { base64Bytes, base64Text } from './base64.ts';
import { readCsvFiles, readSourceFile, type ReadingLimits } from './file-reading.ts';
import { unknownClassAt } from './model-classes.ts';
import { toTripleInput } from './model-store.ts';
import { firstNonXmlCharacter } from './xml-text.ts';
import type {
  ImportCsvOperation,
  ImportModelOperation,
  Operation,
  OperationResult,
  ReplaceModelOperation,
  TargetVersion,
  VersionedTarget,
} from './operations-contract.ts';
import type { LastChange } from './read-contract.ts';
import { csvRulesOf, UploadRefusal, type UploadRefusalCode } from './uploads.ts';
import { objectVersions, storedRdf } from './versions.ts';

/** What the two operations need of the editor: its reads, its errors, and the last change. */
export interface ModelReplacementDeps {
  readonly client: HealthyDataClient;
  readonly baseIri: string;
  /** The most bytes that an imported archive may unpack to (ADR-0010, issue #294). */
  readonly maxUnpackedBytes: number;
  /** The limits of the reading of a file (`file-reading.ts`); the defaults unless a test sets others. */
  readonly readingLimits?: Partial<ReadingLimits> | undefined;
  /**
   * The capacity of the store (`ModelStore.capacity`), above which the model of an imported file
   * is refused where it is read (`uploads.ts`, issue #358): the importer's work follows the file's
   * objects, also where the model that it gives keeps the target's. So is the model that CSV
   * files give (issue #446). Without it, nothing here checks a capacity.
   */
  readonly capacity?: (() => Promise<number>) | undefined;
  /** The actor of the request that runs, asked when the change is built (ADR-0016). */
  readonly actor: () => string;
  read<T>(task: () => Promise<T>): Promise<T>;
  /** Whether the model's own triples are those of a stored model. */
  isModel(own: readonly StoredTriple[]): boolean;
  lastChange(
    model: string,
    modelOwn: readonly StoredTriple[],
    change: LastChange,
  ): { readonly deleteIds: string[]; readonly insert: RdfTriple[] };
  /** The relationship rules installed in OneDB, which the CSV import checks relationships with. */
  rules(): Promise<RelationshipsMatrix>;
  /** Makes the editor's error with a code and a message. */
  error(code: ReplacementErrorCode, message: string, issues?: readonly ImportProblem[]): Error;
}

export type ReplacementErrorCode =
  | 'ModelNotFound'
  | 'StoredModelInvalid'
  /** The refusals of the reading of an uploaded file, its limits included (issue #358). */
  | UploadRefusalCode
  | 'ImportConflict'
  | 'ConflictingChange'
  | 'InvalidObject'
  | 'InvalidText'
  | 'NestingTooDeep'
  | 'UnsupportedImage'
  | 'ImageTooLarge';

/** A problem of an imported file or of the model it gives, as the import of a file names them. */
export interface ImportProblem {
  readonly code: string;
  readonly message: string;
  readonly objectId?: string;
  readonly line?: number;
  readonly column?: number;
}

export interface ReplacementBuilt {
  readonly change: TripleChange | undefined;
  readonly versions: OperationResult['versions'];
  readonly inverse: Operation;
  readonly importLog?: OperationResult['importLog'];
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

export function modelReplacement(deps: ModelReplacementDeps) {
  const { client, baseIri, actor } = deps;

  function sameBytes(a: Uint8Array | undefined, b: Uint8Array): boolean {
    if (a === undefined) {
      return false;
    }
    return a.length === b.length && a.every((byte, index) => byte === b[index]);
  }

  /** The stored model whole: its triples of the mapping with their IDs, and the model they map. */
  async function readWhole(
    model: string,
    modelId: string,
  ): Promise<{
    readonly modelOwn: StoredTriple[];
    readonly stored: StoredRdfTriple[];
    readonly current: StoredModel;
  }> {
    const [modelOwn, graphs] = await Promise.all([
      deps.read(() => client.triplesOfSubject(model)),
      deps.read(() => client.subjectGraphsWith(RDF_TERMS.model, model)),
    ]);
    if (!deps.isModel(modelOwn)) {
      throw deps.error('ModelNotFound', `No model ${modelId} is stored`);
    }
    // storedRdf leaves out the class that marks a template, which a replacement keeps (ADR-0007).
    const stored = storedRdf([...modelOwn, ...graphs.flatMap((graph) => graph.triples)]);
    let current: StoredModel;
    try {
      current = triplesToModel(
        stored.map(({ triple }) => triple),
        model,
      );
    } catch (error: unknown) {
      if (error instanceof ModelRdfError) {
        throw deps.error('StoredModelInvalid', error.message);
      }
      throw error;
    }
    return { modelOwn, stored, current };
  }

  /** Whether an object with the ID is one of the model, for every ID that the model holds. */
  function idsOf(model: ArchimateModel): (id: string) => boolean {
    const ids = new Set<string>();
    visitModel(model, (object) => {
      const { id } = object as { readonly id?: unknown };
      if (typeof id === 'string') {
        ids.add(id);
      }
    });
    return (id) => ids.has(id);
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
  function nextTriples(
    modelId: string,
    next: ArchimateModel,
    current: ArchimateModel,
    images: ReadonlyMap<string, Uint8Array>,
    isStoredId: (id: string) => boolean,
  ): RdfTriple[] {
    const tooDeep = objectMadeTooDeep(next, current);
    if (tooDeep !== undefined) {
      throw deps.error(
        'NestingTooDeep',
        objectTooDeepMessage(`Object ${shownArchiId(tooDeep.id)}`, tooDeep.depth, true),
      );
    }
    const problems = checkModel(next, { isStoredId });
    if (problems.length > 0) {
      throw deps.error(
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
        throw deps.error(
          error.code === 'ImageTooLarge' || error.code === 'InvalidText'
            ? error.code
            : 'InvalidObject',
          error.message,
        );
      }
      throw error;
    }
  }

  /** The change from the stored triples to the next ones, with the last change of the model. */
  function change(
    model: string,
    modelOwn: readonly StoredTriple[],
    difference: TripleChangeSet,
    at: string,
    operation: string,
  ): TripleChange | undefined {
    if (difference.deleteIds.length === 0 && difference.insert.length === 0) {
      return undefined;
    }
    const last = deps.lastChange(model, modelOwn, { by: actor(), at, operation });
    return {
      deleteTripleIds: [...difference.deleteIds, ...last.deleteIds],
      insert: [...difference.insert, ...last.insert].map(toTripleInput),
    };
  }

  /** The inverse: the current content back, with the images that the change added taken away. */
  function inverseOf(
    current: StoredModel,
    next: readonly RdfTriple[],
    nextImages: ReadonlyMap<string, Uint8Array>,
  ): Operation {
    return {
      type: 'replaceModel',
      expected: contentVersion(next),
      model: current.model as unknown as Record<string, unknown>,
      images: {
        // An image that the change takes away or gives other bytes comes back as it was.
        add: [...current.images]
          .filter(([path, bytes]) => !sameBytes(nextImages.get(path), bytes))
          .map(([path, bytes]) => ({ path, data: base64Text(bytes) })),
        remove: [...nextImages.keys()].filter((path) => !current.images.has(path)),
      },
    };
  }

  async function buildImportModel(
    model: string,
    modelId: string,
    operation: ImportModelOperation,
    at: string,
  ): Promise<ReplacementBuilt> {
    const bytes = base64Bytes(operation.file);
    if (bytes === undefined) {
      throw deps.error('InvalidFile', 'The file is not base64');
    }
    // The file is read in the reading process (issue #358), at every attempt of the change as
    // before: an attempt after a collision builds the import again from the start.
    const { capacity } = deps;
    const tripleBudget = capacity === undefined ? undefined : await deps.read(capacity);
    let source;
    try {
      source = await readSourceFile(
        bytes,
        {
          maxUnpackedBytes: deps.maxUnpackedBytes,
          ...(tripleBudget === undefined ? {} : { tripleBudget }),
        },
        deps.readingLimits,
      );
    } catch (error: unknown) {
      if (error instanceof UploadRefusal) {
        throw deps.error(error.code, error.message, error.issues);
      }
      throw error;
    }
    const whole = await readWhole(model, modelId);
    let result: ImportModelResult;
    try {
      result = importModel(whole.current, source, {
        update: operation.update || operation.updateAll,
        updateAll: operation.updateAll,
      });
    } catch (error: unknown) {
      if (error instanceof ModelImportConflict) {
        throw deps.error('ImportConflict', error.message, [
          {
            code: error.code,
            message: error.message,
            ...(error.objectId === undefined ? {} : { objectId: error.objectId }),
          },
        ]);
      }
      throw error;
    }
    return replacementOf(model, modelId, whole, result, at, operation.type);
  }

  /** The change and inverse of an import's result, with its status log. */
  function replacementOf(
    model: string,
    modelId: string,
    whole: Awaited<ReturnType<typeof readWhole>>,
    result: ImportModelResult,
    at: string,
    operation: string,
  ): ReplacementBuilt {
    const { modelOwn, stored, current } = whole;
    // The images that the model had, used or not, and the new ones that it uses.
    const used = new Set(imagePathsOf(result.model));
    const images = new Map(
      [...result.images].filter(([path]) => current.images.has(path) || used.has(path)),
    );
    const next = nextTriples(modelId, result.model, current.model, images, idsOf(current.model));
    const difference = tripleChange(stored, next);
    return {
      change: change(model, modelOwn, difference, at, operation),
      versions: changedObjects(model, stored, next, difference),
      inverse: inverseOf(current, next, images),
      importLog: result.messages.map((message) => ({
        ...message,
        labels: [...message.labels],
        objectIds: [...message.objectIds],
      })),
    };
  }

  async function buildImportCsv(
    model: string,
    modelId: string,
    operation: ImportCsvOperation,
    at: string,
  ): Promise<ReplacementBuilt> {
    if (
      operation.elements === undefined &&
      operation.relations === undefined &&
      operation.properties === undefined
    ) {
      throw deps.error(
        'InvalidFile',
        'File should contain element, relations, or properties information',
      );
    }
    const whole = await readWhole(model, modelId);
    const matrix = await deps.rules();
    // The files are parsed and applied to a copy of the target in the reading process (issue
    // #446), within the limits of a reading and the capacity of the store, at every attempt of
    // the change as for an import of a file; the merge into the target stays here, as for the
    // import of a model file.
    const { capacity } = deps;
    const tripleBudget = capacity === undefined ? undefined : await deps.read(capacity);
    let source;
    try {
      source = await readCsvFiles(
        whole.current.model,
        {
          ...(operation.elements === undefined ? {} : { elements: operation.elements }),
          ...(operation.relations === undefined ? {} : { relations: operation.relations }),
          ...(operation.properties === undefined ? {} : { properties: operation.properties }),
        },
        { rules: csvRulesOf(matrix), ...(tripleBudget === undefined ? {} : { tripleBudget }) },
        deps.readingLimits,
      );
    } catch (error: unknown) {
      if (error instanceof UploadRefusal) {
        throw deps.error(error.code, error.message, error.issues);
      }
      throw error;
    }
    let result: ImportModelResult;
    try {
      // As `importCsv` of the exchange package, as Archi's importer does (`doImport`).
      result = importModel(
        whole.current,
        { model: source.model, images: whole.current.images },
        { update: true, updateAll: true },
      );
    } catch (error: unknown) {
      if (error instanceof ModelImportConflict) {
        throw deps.error('ImportConflict', error.message, [
          { code: error.code, message: error.message },
        ]);
      }
      throw error;
    }
    return replacementOf(model, modelId, whole, result, at, operation.type);
  }

  async function buildReplaceModel(
    model: string,
    modelId: string,
    operation: ReplaceModelOperation,
    at: string,
  ): Promise<ReplacementBuilt> {
    const { modelOwn, stored, current } = await readWhole(model, modelId);
    const version = contentVersion(stored.map(({ triple }) => triple));
    if (version !== operation.expected) {
      throw deps.error('ConflictingChange', 'The model has changed since it was read');
    }
    const next = operation.model as unknown as ArchimateModel;
    if (operation.model.eClass !== 'ArchimateModel' || next.id !== current.model.id) {
      throw deps.error('InvalidObject', 'The content is not a model with the ID of this model');
    }
    // The content comes whole from the client: every object names a class of the metamodel, as
    // a restore checks, and the model has its folders.
    const unknown = unknownClassAt(operation.model, 'the model');
    if (unknown !== undefined) {
      throw deps.error('InvalidObject', `${unknown} names no class of the metamodel`);
    }
    if (!Array.isArray(next.folders)) {
      throw deps.error('InvalidObject', 'The model has no folders');
    }
    const images = new Map(current.images);
    for (const path of operation.images.remove) {
      images.delete(path);
    }
    for (const image of operation.images.add) {
      // An image back under its path as it was, as the restore of addImage puts it back: its
      // bytes need no known format, as an imported model may hold any, but its path is text.
      const character = firstNonXmlCharacter(image.path);
      if (image.path === '' || character !== undefined) {
        throw deps.error(
          'UnsupportedImage',
          `The image path ${JSON.stringify(image.path)} is not valid`,
        );
      }
      const bytes = base64Bytes(image.data);
      if (bytes === undefined) {
        throw deps.error('UnsupportedImage', `The image ${image.path} is not base64`);
      }
      images.set(image.path, bytes);
    }
    let triples: RdfTriple[];
    try {
      triples = nextTriples(modelId, next, current.model, images, () => true);
    } catch (error: unknown) {
      // A model whose objects lack the lists of their class cannot be visited by the checker.
      if (error instanceof TypeError) {
        throw deps.error(
          'InvalidObject',
          `The content is not a model that Archi opens: ${error.message}`,
        );
      }
      throw error;
    }
    const difference = tripleChange(stored, triples);
    return {
      change: change(model, modelOwn, difference, at, operation.type),
      versions: changedObjects(model, stored, triples, difference),
      inverse: inverseOf(current, triples, images),
    };
  }

  return { buildImportModel, buildImportCsv, buildReplaceModel };
}
