/**
 * The import of an `.archimate` file (ADR-0007): load it as Archi opens it, refuse a file that
 * Archi would not save, map it to triples under a new model ID with its provenance, and write it
 * all or nothing through the model store.
 */

import {
  ArchimateParseError,
  decodeXml,
  imagePathsOf,
  isZip,
  loadArchimateFile,
  NESTING_TOO_DEEP_MESSAGE,
  objectNestingProblem,
  type ArchimateIssue,
} from '@webarchi/archimate-io';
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

import {
  ExchangeImportError,
  isExchangeXml,
  isTemplateFile,
  modelFromTemplate,
  nestsTooDeep,
  parseExchangeXml,
  readTemplate,
  TemplateReadError,
  validateExchangeXml,
  XmlReadError,
} from '@webarchi/exchange';
import type { HealthyDataViolation } from '../healthydata/client.ts';
import { requestActor } from './actor.ts';
import { ModelStoreError, type ModelStore, type ModelStoreErrorCode } from './model-store.ts';
import { firstNonXmlCharacter } from './xml-text.ts';

/** The name and the view of a new model in Archi (EditorModelManager messages 0 and 1). */
export const NEW_MODEL_NAME = '(new model)';
export const DEFAULT_VIEW_NAME = 'Default View';

export type ModelImportErrorCode =
  /** The file is no `.archimate` file that Archi opens. */
  | 'InvalidFile'
  /** Archi's model checker finds problems; Archi would not save the model. */
  | 'ModelCheckFailed'
  /** The model has something that the RDF mapping cannot store, such as an unknown access type. */
  | 'UnknownValue'
  | 'DuplicateIri'
  | 'UnresolvedReference'
  | 'InvalidValue'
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

/** A problem or warning about the file or the model. */
export interface ImportIssue {
  readonly code: string;
  readonly message: string;
  readonly objectId?: string;
  readonly line?: number;
  readonly column?: number;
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

/** The formats of a file that an import reads. */
export const IMPORT_FORMATS = ['archimate', 'exchange', 'template'] as const;
export type ImportFormat = (typeof IMPORT_FORMATS)[number];

export interface ImportOptions {
  /** The name of the imported file, stored as `dcterms:source`. */
  readonly fileName?: string;
  /** The format of the file; recognised by its content when not given. */
  readonly format?: ImportFormat;
}

/**
 * The format of a file by its content: an archive with a manifest and no model.xml is a template,
 * any other archive an `.archimate` file with images, XML whose root is the exchange format's
 * `model` an exchange file, anything else is read as `.archimate`.
 */
export function importFormatOf(bytes: Uint8Array): ImportFormat {
  if (isZip(bytes)) {
    return isTemplateFile(bytes) ? 'template' : 'archimate';
  }
  try {
    return isExchangeXml(decodeXml(bytes)) ? 'exchange' : 'archimate';
  } catch {
    // Not text at all: the .archimate reader refuses it with its reason.
    return 'archimate';
  }
}

/** The language whose texts an exchange import takes, where Archi takes its locale's. */
const EXCHANGE_IMPORT_LANGUAGE = 'en';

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
   * an archive are kept than the largest plain file has. The limit is on those bytes, not on the
   * time of the unpacking (ADR-0010, issue #294).
   */
  readonly maxUnpackedBytes: number;
  readonly now?: () => Date;
  /**
   * Triples that join the batch of a new model (ADR-0016: the creator's owner grant), given the
   * model's IRI and the time of the import.
   */
  readonly extraTriples?: (modelIri: string, at: string) => readonly RdfTriple[];
}

function toIssue(issue: ArchimateIssue | ModelCheckIssue): ImportIssue {
  return {
    code: issue.code,
    message: issue.message,
    ...('objectId' in issue ? { objectId: issue.objectId } : {}),
    ...('line' in issue ? { line: issue.line } : {}),
    ...('column' in issue ? { column: issue.column } : {}),
  };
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

/**
 * The model of an exchange file, as Archi imports one (XMLExchangeImportHandler): validated
 * against the XSDs of the format first, then read.
 */
function readExchangeFile(bytes: Uint8Array): ArchimateModel {
  let text: string;
  try {
    text = decodeXml(bytes);
  } catch (error: unknown) {
    throw new ModelImportError('InvalidFile', 'The file is no Open Exchange file', {
      issues: [
        { code: 'XmlError', message: error instanceof Error ? error.message : String(error) },
      ],
    });
  }
  // A file that nests too deep is refused for it in the words of a model file, before the
  // validation, whose library refuses the same depth in its own words (issue #360).
  if (nestsTooDeep(text)) {
    throw new ModelImportError('InvalidFile', NESTING_TOO_DEEP_MESSAGE, {
      issues: [{ code: 'NestingTooDeep', message: NESTING_TOO_DEEP_MESSAGE }],
    });
  }
  const validation = validateExchangeXml(text);
  if (!validation.valid) {
    throw new ModelImportError(
      'InvalidFile',
      'The file is not valid against the XSDs of the Open Exchange format',
      {
        issues: validation.issues.slice(0, MAX_ISSUES).map((issue) => ({
          code: 'SchemaViolation',
          message: issue.message,
          ...(issue.line === undefined ? {} : { line: issue.line }),
        })),
      },
    );
  }
  try {
    return parseExchangeXml(text, { language: EXCHANGE_IMPORT_LANGUAGE });
  } catch (error: unknown) {
    if (error instanceof ExchangeImportError) {
      throw new ModelImportError('InvalidFile', 'The file is no model that Archi imports', {
        issues: [
          {
            code: 'ExchangeError',
            message: error.message,
            ...(error.line === undefined ? {} : { line: error.line }),
          },
        ],
      });
    }
    // What the reader itself refuses and the validation let through, such as a DOCTYPE, which
    // the XSDs do not see: a refusal of the file, never a failure of the app-api. (A file that
    // nests too deep does not get here: it is refused before the validation.)
    if (error instanceof XmlReadError) {
      throw new ModelImportError('InvalidFile', 'The file is no Open Exchange file', {
        issues: [
          {
            code: 'XmlError',
            message: error.message,
            ...(error.line === undefined ? {} : { line: error.line }),
          },
        ],
      });
    }
    throw error;
  }
}

/** The most problems of a file that an answer lists. */
const MAX_ISSUES = 100;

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
      if (error instanceof ModelStoreError) {
        throw new ModelImportError(error.code, error.message, {
          violations: error.violations,
          cause: error.cause,
        });
      }
      throw error;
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
      const format = importOptions.format ?? importFormatOf(bytes);
      if (format === 'exchange') {
        const model = readExchangeFile(bytes);
        const problems = checkModel(model);
        if (problems.length > 0) {
          throw new ModelImportError(
            'ModelCheckFailed',
            "Archi's model checker finds problems in the model, so Archi would not save it",
            { issues: problems.map(toIssue), model: model.name },
          );
        }
        const stored = await store(model, new Map(), importOptions.fileName);
        return {
          id: stored.id,
          iri: stored.iri,
          name: model.name,
          source: importOptions.fileName,
          importedAt: stored.importedAt,
          counts: { ...countModel(model), images: 0, triples: stored.triples },
          warnings: [],
          compatibilityHandlers: [],
        };
      }
      let modelBytes = bytes;
      if (format === 'template') {
        // Archi's Open... of New Model From Template: the template's model with new IDs and the
        // name "(new) <name>", without keeping the template.
        try {
          modelBytes = readTemplate(bytes, {
            maxUnpackedBytes: options.maxUnpackedBytes,
          }).modelFile;
        } catch (error: unknown) {
          if (error instanceof TemplateReadError) {
            throw new ModelImportError('InvalidFile', error.message, {
              issues: [{ code: error.code, message: error.message }],
            });
          }
          throw error;
        }
      }
      let file;
      try {
        file = loadArchimateFile(modelBytes, { maxUnpackedBytes: options.maxUnpackedBytes });
      } catch (error: unknown) {
        if (error instanceof ArchimateParseError) {
          throw new ModelImportError(
            'InvalidFile',
            error.ownLimitMessage ?? 'The file is no model that Archi opens',
            { issues: error.issues.map(toIssue) },
          );
        }
        throw error;
      }
      if (file.modelCheck.length > 0) {
        throw new ModelImportError(
          'ModelCheckFailed',
          "Archi's model checker finds problems in the model, so Archi would not save it",
          { issues: file.modelCheck.map(toIssue), model: file.model.name },
        );
      }
      if (format === 'template') {
        file = { ...file, model: modelFromTemplate(file.model) };
      }
      // The images that the model uses, as Archi keeps them when it saves the model.
      const images = new Map<string, Uint8Array>();
      for (const path of imagePathsOf(file.model)) {
        const image = file.images.get(path);
        if (image !== undefined) {
          images.set(path, image);
        }
      }

      const stored = await store(file.model, images, importOptions.fileName);

      return {
        id: stored.id,
        iri: stored.iri,
        name: file.model.name,
        source: importOptions.fileName,
        importedAt: stored.importedAt,
        counts: { ...countModel(file.model), images: images.size, triples: stored.triples },
        warnings: file.warnings.map(toIssue),
        compatibilityHandlers: file.compatibilityHandlers,
      };
    },
  };
}
