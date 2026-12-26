/**
 * The import of an `.archimate` file (ADR-0007): load it as Archi opens it, refuse a file that
 * Archi would not save, map it to triples under a new model ID with its provenance, and write it
 * all or nothing through the model store.
 */

import { objectNestingProblem } from '@webarchi/archimate-io';
import {
  addDefaultFolders,
  checkModel,
  createObject,
  isElementType,
  isRelationshipType,
  isSubtypeOf,
  visitModel,
  type ArchimateModel,
  type ModelCheckIssue,
} from '@webarchi/core';
import {
  ModelRdfError,
  PROVENANCE,
  XSD_DATE_TIME,
  XSD_STRING,
  iri,
  literal,
  modelIri,
  modelToTriples,
  type RdfTriple,
} from '@webarchi/model-rdf';

import type { HealthyDataViolation } from '../healthydata/client.ts';
import { requestActor } from './actor.ts';
import { capacityOf, readModelFile, type ReadingLimits } from './file-reading.ts';
import type { ModelStore, ModelStoreErrorCode } from './model-store.ts';
import { ofStorageFailure } from './storage-failure.ts';
import {
  UploadRefusal,
  type ImportFormat,
  type ImportIssue,
  type UploadRefusalCode,
} from './uploads.ts';
import { firstNonXmlCharacter } from './xml-text.ts';

export { IMPORT_FORMATS, importFormatOf, type ImportFormat, type ImportIssue } from './uploads.ts';

/** The name and the view of a new model in Archi (EditorModelManager messages 0 and 1). */
export const NEW_MODEL_NAME = '(new model)';
export const DEFAULT_VIEW_NAME = 'Default View';

export type ModelImportErrorCode =
  /**
   * The file is no `.archimate` file that Archi opens; Archi's model checker finds problems in it;
   * or its reading did not finish within its limits (issue #358).
   */
  | UploadRefusalCode
  /** The model has something that the RDF mapping cannot store, such as an unknown access type. */
  | 'UnknownValue'
  | 'DuplicateIri'
  | 'UnresolvedReference'
  | 'InvalidValue'
  /**
   * A text of the model holds a character that an .archimate file cannot hold, which a file in
   * XML 1.1 can give (issue #445).
   */
  | 'InvalidText'
  /** An image of the model is larger than the largest image (`MAX_IMAGE_BYTES`, decision K). */
  | 'ImageTooLarge'
  | ModelStoreErrorCode;

export class ModelImportError extends Error {
  override readonly name = 'ModelImportError';
  readonly code: ModelImportErrorCode;
  /** The problems in the file or the model, for `InvalidFile` and `ModelCheckFailed`. */
  readonly issues: readonly ImportIssue[];
  /** The SHACL violations, for `ValidationFailed`. */
  readonly violations: readonly HealthyDataViolation[];
  /** The name of the model with the problems, for `ModelCheckFailed`. */
  readonly model: string | undefined;

  constructor(
    code: ModelImportErrorCode,
    message: string,
    details: {
      readonly issues?: readonly ImportIssue[];
      readonly violations?: readonly HealthyDataViolation[];
      readonly model?: string;
      /** The error behind this one, for the log (#308). */
      readonly cause?: unknown;
    } = {},
  ) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    this.code = code;
    this.issues = details.issues ?? [];
    this.violations = details.violations ?? [];
    this.model = details.model;
  }
}

export interface ImportCounts {
  readonly elements: number;
  readonly relationships: number;
  readonly views: number;
  readonly images: number;
  readonly triples: number;
}

export interface ImportResult {
  readonly id: string;
  readonly iri: string;
  readonly name: string;
  readonly source: string | undefined;
  readonly importedAt: string;
  readonly counts: ImportCounts;
  /** Problems that did not stop the import, such as an unknown attribute or a missing image. */
  readonly warnings: readonly ImportIssue[];
  /** The compatibility handlers that converted an older model, in the order they ran. */
  readonly compatibilityHandlers: readonly string[];
}

export interface ImportOptions {
  /** The name of the imported file, stored as `dcterms:source`. */
  readonly fileName?: string;
  /** The format of the file; recognised by its content when not given. */
  readonly format?: ImportFormat;
}

export interface CreateModelOptions {
  /** The name of the new model; Archi's "(new model)", or that of the template's model. */
  readonly name?: string;
  /** The model to store instead of an empty one: a new model from a template. */
  readonly from?: {
    readonly model: ArchimateModel;
    readonly images: ReadonlyMap<string, Uint8Array>;
  };
}

export interface ModelImporter {
  importFile(bytes: Uint8Array, options?: ImportOptions): Promise<ImportResult>;
  /**
   * Stores a new model as Archi creates one (EditorModelManager.createNewModel): the name, the
   * nine top-level folders of ArchimateModel.setDefaults, and one view, "Default View"; or the
   * model of a template (NewArchimateModelFromTemplateWizard.createNewModel).
   */
  createModel(options?: CreateModelOptions): Promise<ImportResult>;
}

export interface ModelImporterOptions {
  readonly store: ModelStore;
  /** The base of instance IRIs (`SEMANTIC_BASE_IRI`). */
  readonly baseIri: string;
  /** A new model ID for every import. */
  readonly newModelId: () => string;
  /**
   * The most bytes that an uploaded archive may unpack to: its model and its images, or the
   * entries of a template and then the model file inside it, each archive on its own. The server
   * passes its limit on the file itself (`WEBARCHI_IMPORT_MAX_BYTES`), so that no more bytes of
   * an archive are kept than the largest plain file has. The limit is on those bytes; the reader
   * of an archive bounds the work of unpacking them (ADR-0010, issues #294 and #358).
   */
  readonly maxUnpackedBytes: number;
  /** The limits of the reading of a file (`file-reading.ts`); the defaults unless a test sets others. */
  readonly readingLimits?: Partial<ReadingLimits>;
  readonly now?: () => Date;
  /**
   * Triples that join the batch of a new model (ADR-0016: the creator's owner grant), given the
   * model's IRI and the time of the import.
   */
  readonly extraTriples?: (modelIri: string, at: string) => readonly RdfTriple[];
}

function toIssue(issue: ModelCheckIssue): ImportIssue {
  return {
    code: issue.code,
    message: issue.message,
    ...(issue.objectId === undefined ? {} : { objectId: issue.objectId }),
  };
}

/** A failure of the storage as the import answers it; any other error as it is. */
function storageFailure(error: unknown): unknown {
  return ofStorageFailure(
    error,
    ({ code, message, violations, cause }) =>
      new ModelImportError(code, message, { violations, cause }),
  );
}

function countModel(model: ArchimateModel): Omit<ImportCounts, 'images' | 'triples'> {
  let elements = 0;
  let relationships = 0;
  let views = 0;
  visitModel(model, (object) => {
    if (isElementType(object.eClass)) {
      elements++;
    } else if (isRelationshipType(object.eClass)) {
      relationships++;
    } else if (isSubtypeOf(object.eClass, 'DiagramModel')) {
      views++;
    }
  });
  return { elements, relationships, views };
}

export function createModelImporter(options: ModelImporterOptions): ModelImporter {
  const now = options.now ?? (() => new Date());

  /** Maps a model to triples under a new ID with its provenance, and writes it all or nothing. */
  async function store(
    model: ArchimateModel,
    images: ReadonlyMap<string, Uint8Array>,
    fileName: string | undefined,
  ): Promise<{ id: string; iri: string; importedAt: string; triples: number }> {
    // Its objects lie no deeper than an edit may put them (issue #360), so that each still takes
    // its parts and the model's export opens again.
    const tooDeep = objectNestingProblem(model);
    if (tooDeep !== undefined) {
      throw new ModelImportError('InvalidFile', tooDeep, {
        issues: [{ code: 'NestingTooDeep', message: tooDeep }],
      });
    }
    const id = options.newModelId();
    const importedAt = now().toISOString();
    let triples: RdfTriple[];
    try {
      triples = modelToTriples(model, { baseIri: options.baseIri, modelId: id, images });
    } catch (error: unknown) {
      if (error instanceof ModelRdfError) {
        const code: ModelImportErrorCode =
          error.code === 'UnknownValue' ||
          error.code === 'DuplicateIri' ||
          error.code === 'UnresolvedReference' ||
          error.code === 'InvalidValue' ||
          error.code === 'InvalidText' ||
          error.code === 'ImageTooLarge'
            ? error.code
            : 'InvalidValue';
        throw new ModelImportError(code, error.message);
      }
      throw error;
    }
    const subject = modelIri(options.baseIri, id);
    triples.push(
      {
        subject,
        predicate: PROVENANCE.attributedTo,
        object: iri(requestActor(options.baseIri)),
      },
      {
        subject,
        predicate: PROVENANCE.generatedAt,
        object: literal(importedAt, XSD_DATE_TIME),
      },
    );
    if (fileName !== undefined) {
      triples.push({
        subject,
        predicate: PROVENANCE.source,
        object: literal(fileName, XSD_STRING),
      });
    }
    const extra = options.extraTriples?.(subject, importedAt) ?? [];
    try {
      await options.store.write([...triples, ...extra]);
    } catch (error: unknown) {
      throw storageFailure(error);
    }
    return { id, iri: subject, importedAt, triples: triples.length };
  }

  return {
    async createModel(createOptions = {}) {
      const name = createOptions.name ?? createOptions.from?.model.name ?? NEW_MODEL_NAME;
      const character = firstNonXmlCharacter(name);
      if (character !== undefined) {
        throw new ModelImportError(
          'InvalidValue',
          `The name holds the character ${character}, which an .archimate file cannot hold`,
        );
      }
      if (createOptions.from !== undefined) {
        const model = { ...createOptions.from.model, name };
        const problems = checkModel(model);
        if (problems.length > 0) {
          throw new ModelImportError(
            'ModelCheckFailed',
            "Archi's model checker finds problems in the model, so Archi would not save it",
            { issues: problems.map(toIssue), model: name },
          );
        }
        const images = createOptions.from.images;
        const stored = await store(model, images, undefined);
        return {
          id: stored.id,
          iri: stored.iri,
          name,
          source: undefined,
          importedAt: stored.importedAt,
          counts: { ...countModel(model), images: images.size, triples: stored.triples },
          warnings: [],
          compatibilityHandlers: [],
        };
      }
      const empty = addDefaultFolders(createObject('ArchimateModel', { name }));
      const model: ArchimateModel = {
        ...empty,
        folders: empty.folders.map((folder) =>
          folder.type === 'diagrams'
            ? {
                ...folder,
                elements: [
                  ...folder.elements,
                  createObject('ArchimateDiagramModel', { name: DEFAULT_VIEW_NAME }),
                ],
              }
            : folder,
        ),
      };
      const stored = await store(model, new Map(), undefined);
      return {
        id: stored.id,
        iri: stored.iri,
        name,
        source: undefined,
        importedAt: stored.importedAt,
        counts: { ...countModel(model), images: 0, triples: stored.triples },
        warnings: [],
        compatibilityHandlers: [],
      };
    },

    async importFile(bytes, importOptions = {}) {
      // Everything of the import that depends on the file alone, in the reading process (issue
      // #358): the format, the model as Archi opens or imports it, its check, and its images,
      // within the capacity that the store's write checks.
      let capacity;
      try {
        capacity = await capacityOf(options.store);
      } catch (error: unknown) {
        throw storageFailure(error);
      }
      let upload;
      try {
        upload = await readModelFile(
          bytes,
          {
            maxUnpackedBytes: options.maxUnpackedBytes,
            ...capacity,
            ...(importOptions.format === undefined ? {} : { format: importOptions.format }),
          },
          options.readingLimits,
        );
      } catch (error: unknown) {
        if (error instanceof UploadRefusal) {
          throw new ModelImportError(error.code, error.message, {
            issues: error.issues,
            ...(error.model === undefined ? {} : { model: error.model }),
          });
        }
        throw error;
      }
      const stored = await store(upload.model, upload.images, importOptions.fileName);
      return {
        id: stored.id,
        iri: stored.iri,
        name: upload.model.name,
        source: importOptions.fileName,
        importedAt: stored.importedAt,
        counts: {
          ...countModel(upload.model),
          images: upload.images.size,
          triples: stored.triples,
        },
        warnings: upload.warnings,
        compatibilityHandlers: upload.compatibilityHandlers,
      };
    },
  };
}
