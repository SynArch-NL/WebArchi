/**
 * The import of a model into a stored model (iteration 17) and its inverse, which sets the whole
 * content of a model: the operations `importModel` and `replaceModel` (ADR-0014). Both read the
 * stored model whole, as the export does, compute the next model in memory, check it with Archi's
 * model checker, and write the difference of the triples of the mapping in one transaction; the
 * work that depends on the models alone is in `model-replacement.ts`, and `replaceModel`, whose
 * next model comes whole in the body, runs it in the reading process (issue #470). The
 * version of the whole content, a hash of those triples, is what `replaceModel` expects, so that
 * an undo meets every change that another session made in between.
 *
 * The provenance and the last change of the model are no triples of the mapping, so the
 * difference keeps them; the last change is replaced as by every operation.
 */

import {
  ModelImportConflict,
  RDF_TERMS,
  imagePathsOf,
  importModel,
  visitModel,
  type ArchimateModel,
  type ImportModelResult,
  type RelationshipsMatrix,
} from '@webarchi/core';
import {
  ModelRdfError,
  tripleChange,
  triplesToModel,
  type RdfTriple,
  type StoredModel,
  type StoredRdfTriple,
  type TripleChangeSet,
} from '@webarchi/model-rdf';

import type { HealthyDataClient, StoredTriple } from '../healthydata/client.ts';
import type { TripleChange } from '../healthydata/client.ts';
import { base64Bytes } from './base64.ts';
import {
  readCsvFiles,
  readSourceFile,
  replaceModelContent,
  type ReadingLimits,
} from './file-reading.ts';
import {
  changedObjects,
  contentVersion,
  inversePartsOf,
  nextTriples as checkedTriples,
  ReplacementRefusal,
  type InverseParts,
} from './model-replacement.ts';
import { toTripleInput } from './model-store.ts';
import type {
  ImportCsvOperation,
  ImportModelOperation,
  Operation,
  OperationResult,
  ReplaceModelOperation,
} from './operations-contract.ts';
import type { LastChange } from './read-contract.ts';
import type { RestoreProofs } from './restore-proof.ts';
import { csvRulesOf, UploadRefusal, type UploadRefusalCode } from './uploads.ts';
import { storedRdf } from './versions.ts';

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
   * files give (issue #446). It sizes the limits of the work of a `replaceModel` in the reading
   * process too, and refuses its content above it unless the content restores one that the model
   * held (issue #488). Without it, nothing here checks a capacity, and the limits are those of the
   * default budget.
   */
  readonly capacity?: (() => Promise<number>) | undefined;
  /**
   * The proofs that the inverses carry of the content that they restore, and their check (issue
   * #488, `restore-proof.ts`).
   */
  readonly proofs: RestoreProofs;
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

export function modelReplacement(deps: ModelReplacementDeps) {
  const { client, baseIri, actor } = deps;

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
   * The triples of the next model of an import (`nextTriples` of `model-replacement.ts`), on the
   * thread of the requests after the merge, with the refusal as the editor's error.
   */
  function nextTriples(
    modelId: string,
    next: ArchimateModel,
    current: ArchimateModel,
    images: ReadonlyMap<string, Uint8Array>,
    isStoredId: (id: string) => boolean,
  ): RdfTriple[] {
    try {
      return checkedTriples(baseIri, modelId, next, current, images, isStoredId);
    } catch (error: unknown) {
      throw asEditorError(error);
    }
  }

  /** A refusal of the reading process or of the check of a model as the editor's error. */
  function asEditorError(error: unknown): unknown {
    if (error instanceof UploadRefusal || error instanceof ReplacementRefusal) {
      return deps.error(error.code, error.message, error.issues);
    }
    return error;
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

  /**
   * The inverse: the current content back, with the images that the change added taken away, and
   * the proof that the model held it, by `version`, the version of the stored content (issue #488).
   */
  function inverseOf(
    model: string,
    current: StoredModel,
    version: string,
    parts: InverseParts,
  ): Operation {
    return {
      type: 'replaceModel',
      expected: parts.expected,
      model: current.model as unknown as Record<string, unknown>,
      images: parts.images,
      restores: deps.proofs.sign(model, version),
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
      throw asEditorError(error);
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
      inverse: inverseOf(
        model,
        current,
        contentVersion(stored.map(({ triple }) => triple)),
        inversePartsOf(current, next, images),
      ),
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
      throw asEditorError(error);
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
    // The content comes whole in the body, and its check, its mapping, and the comparison with
    // the stored triples grow with it, so they run in the reading process, within the limits of
    // a reading (issue #470). The capacity sizes those limits, as for the imports, and the
    // content is refused above it unless the operation proves that the model held it, as the
    // inverse of an import does, so that its undo and redo stay possible (issue #488, ADR-0010).
    const { capacity } = deps;
    const restores = deps.proofs.verify(model, operation.restores);
    const tripleBudget = capacity === undefined ? undefined : await deps.read(capacity);
    let replaced;
    try {
      replaced = await replaceModelContent(
        {
          baseIri,
          model,
          modelId,
          stored,
          current,
          expected: operation.expected,
          next: operation.model as unknown as ArchimateModel,
          images: operation.images,
          restores,
        },
        tripleBudget === undefined ? {} : { tripleBudget },
        deps.readingLimits,
      );
    } catch (error: unknown) {
      throw asEditorError(error);
    }
    const { difference, versions, inverse } = replaced;
    return {
      change: change(model, modelOwn, difference, at, operation.type),
      versions,
      // The stored content has the version that the operation expected, which the reading
      // process checked before anything else.
      inverse: inverseOf(model, current, operation.expected, inverse),
    };
  }

  return { buildImportModel, buildImportCsv, buildReplaceModel };
}
