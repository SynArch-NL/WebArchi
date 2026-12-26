/**
 * The templates (iteration 17): models kept as templates for new models, as Archi keeps
 * `.architemplate` files in its template collection. A template is a stored model whose model
 * resource is also an `mdl:Template`, with its name, description, key thumbnail, and thumbnails
 * (ADR-0007). Save As Template stores a copy of a model with new IDs; a template is added from an
 * `.architemplate` file and downloaded as one; a new model from a template gets new IDs and the
 * name "(new) <name>".
 *
 * Based on Archi (MIT, see THIRD_PARTY_NOTICES.md), in archi-master/com.archimatetool.templates/
 * src/com/archimatetool/templates/: impl/wizard/SaveArchimateModelAsTemplateWizard.java
 * (saveModelToTempFile: new IDs and the model checker; createManifest: the key thumbnail),
 * dialog/TemplateManagerDialog.java (the name and description of a template, its removal), and
 * impl/wizard/NewArchimateModelFromTemplateWizard.java (createNewModel).
 */

import { ArchimateWriteError, imagePathsOf, writeArchimateFile } from '@webarchi/archimate-io';
import {
  RDF_TERMS,
  checkModel,
  safeFileName,
  withNewIds,
  type ArchimateModel,
} from '@webarchi/core';
import {
  KEY_THUMBNAIL_NUMBER,
  MAX_TEMPLATE_THUMBNAILS,
  TEMPLATE_FILE_EXTENSION,
  keyThumbnailNumber,
  modelFromTemplate,
  thumbnailNumberOf,
  thumbnailPath,
  writeTemplate,
} from '@webarchi/exchange';
import {
  ModelRdfError,
  PROVENANCE,
  TEMPLATE_TERMS,
  XSD_DATE_TIME,
  XSD_STRING,
  firstNonXmlText,
  fromHex,
  imageIri,
  iri,
  isModelId,
  literal,
  modelIdOf,
  modelIri,
  modelOfImage,
  nonXmlTextMessage,
  templateMarkOf,
  templateToTriples,
  triplesToModel,
  type RdfTriple,
  type StoredModel,
  type TemplateMark,
} from '@webarchi/model-rdf';

import type {
  HealthyDataClient,
  HealthyDataViolation,
  StoredTriple,
} from '../healthydata/client.ts';
import { valueOf } from '../healthydata/stored-triples.ts';
import { ModelCatalogError, storedExtra, type ModelCatalog } from './catalog.ts';
import { requestActor } from './actor.ts';
import type { ModelChanges } from './changes.ts';
import { toTripleInput, type ModelStore, type ModelStoreErrorCode } from './model-store.ts';
import { capacityOf, readTemplateFile, type ReadingLimits } from './file-reading.ts';
import { ofStorageFailure } from './storage-failure.ts';
import { TEMPLATE_MODEL_CHECK_MESSAGE, UploadRefusal, type UploadRefusalCode } from './uploads.ts';
import { firstNonXmlCharacter } from './xml-text.ts';

const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';

export { TEMPLATE_MODEL_CHECK_MESSAGE } from './uploads.ts';

/** The first bytes of every PNG file. */
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export type TemplateErrorCode =
  /** No template with this ID is stored. */
  | 'TemplateNotFound'
  /** No model with this ID is stored, to save as a template. */
  | 'ModelNotFound'
  /** The file is no template that Archi opens. */
  | 'InvalidFile'
  /** The name of the template is empty, or holds a character that a file cannot hold. */
  | 'InvalidName'
  /** A thumbnail is no PNG, has a number outside 1 to 50, or comes twice. */
  | 'InvalidThumbnail'
  /** Archi's model checker finds problems in the model. */
  | 'ModelCheckFailed'
  /** The stored triples do not form a model that Archi would save. */
  | 'StoredModelInvalid'
  /** The model has something that the RDF mapping cannot store. */
  | 'InvalidValue'
  /** A text of the model holds a character that a file cannot hold (issue #445). */
  | 'InvalidText'
  /** An image or thumbnail is larger than the largest image (`MAX_IMAGE_BYTES`, decision K). */
  | 'ImageTooLarge'
  /** The refusals of the reading of an uploaded file, its limits included (issue #358). */
  | UploadRefusalCode
  | ModelStoreErrorCode;

export class TemplateError extends Error {
  override readonly name = 'TemplateError';
  readonly code: TemplateErrorCode;
  readonly issues: readonly { readonly code: string; readonly message: string }[];
  readonly violations: readonly HealthyDataViolation[];

  constructor(
    code: TemplateErrorCode,
    message: string,
    details: {
      readonly issues?: readonly { readonly code: string; readonly message: string }[];
      readonly violations?: readonly HealthyDataViolation[];
      /** The error behind this one, for the log (#308). */
      readonly cause?: unknown;
    } = {},
  ) {
    super(message, details.cause === undefined ? undefined : { cause: details.cause });
    this.code = code;
    this.issues = details.issues ?? [];
    this.violations = details.violations ?? [];
  }
}

export interface TemplateSummary {
  readonly id: string;
  readonly iri: string;
  /** The name of the template, which may differ from the name of its model. */
  readonly name: string;
  readonly description: string;
  /** The name of the template's model, which a new model takes after "(new) ". */
  readonly modelName: string;
  /** The numbers of the thumbnails, from 1, in their order. */
  readonly thumbnails: readonly number[];
  /** The number of the key thumbnail, when the template names one. */
  readonly keyThumbnail?: number;
  /** The name of the file that the template came from. */
  readonly source?: string;
  /** When the template was stored. */
  readonly createdAt?: string;
}

export interface SaveAsTemplateRequest {
  readonly modelId: string;
  readonly name: string;
  readonly description: string;
  /** The thumbnails as PNG files by their numbers (1 for the key view). */
  readonly thumbnails: readonly { readonly number: number; readonly bytes: Uint8Array }[];
}

export interface TemplateFile {
  readonly fileName: string;
  readonly bytes: Uint8Array;
}

export interface NewModel {
  readonly model: ArchimateModel;
  /** The images that the model uses. */
  readonly images: ReadonlyMap<string, Uint8Array>;
}

export interface TemplateService {
  /** The stored templates, by name and then by the time they were stored. */
  list(): Promise<TemplateSummary[]>;
  get(id: string): Promise<TemplateSummary>;
  /** A thumbnail of a template, as PNG. */
  thumbnail(id: string, number: number): Promise<Uint8Array>;
  /** Save As Template: a copy of a stored model with new IDs and the given thumbnails. */
  saveModel(request: SaveAsTemplateRequest): Promise<TemplateSummary>;
  /** Adds a template from an `.architemplate` file, as Archi's template manager adds a file. */
  importFile(bytes: Uint8Array, options?: { readonly fileName?: string }): Promise<TemplateSummary>;
  /** The `.architemplate` file of a template. */
  exportFile(id: string): Promise<TemplateFile>;
  /** Changes the name or the description of a template, as Archi's template manager does. */
  update(
    id: string,
    changes: { readonly name?: string; readonly description?: string },
  ): Promise<TemplateSummary>;
  delete(id: string): Promise<void>;
  /** The model that New Model From Template creates: new IDs and the name "(new) <name>". */
  newModel(id: string): Promise<NewModel>;
}

export interface TemplateServiceOptions {
  readonly client: HealthyDataClient;
  readonly store: ModelStore;
  readonly catalog: Pick<ModelCatalog, 'readModel'>;
  /** The base of instance IRIs (`SEMANTIC_BASE_IRI`). */
  readonly baseIri: string;
  /** A new ID for every template stored. */
  readonly newTemplateId: () => string;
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
  /** New Archi IDs for the copy of a model. */
  readonly newArchiId?: () => string;
  readonly now?: () => Date;
  /**
   * Triples that join the batch of a new template (ADR-0016: the creator's owner grant), given the
   * template's IRI and the time it was stored.
   */
  readonly extraTriples?: (templateIri: string, at: string) => readonly RdfTriple[];
  /** The IDs of the triples outside the template's scope that go with it when it is deleted (its grants). */
  readonly relatedTripleIds?: (templateIri: string) => Promise<readonly string[]>;
  /**
   * Runs the template's deletion, which takes those triples along (#245: the kept roles hold while
   * it runs, and after it fails).
   */
  readonly whileDeleting?: <T>(work: () => Promise<T>) => Promise<T>;
  /** Hears the deletion of a template's model (ADR-0019), for its open streams. */
  readonly changes?: Pick<ModelChanges, 'publish'>;
}

/** A failure of the storage as the templates answer it; any other error as it is. */
function storageFailure(error: unknown): unknown {
  return ofStorageFailure(
    error,
    ({ code, message, violations, cause }) =>
      new TemplateError(code, message, { violations, cause }),
  );
}

function isPng(bytes: Uint8Array): boolean {
  return PNG_SIGNATURE.every((byte, index) => bytes[index] === byte);
}

/** The images of a model that it uses, as Archi keeps them when it saves the model. */
function usedImages(
  model: ArchimateModel,
  images: ReadonlyMap<string, Uint8Array>,
): Map<string, Uint8Array> {
  const used = new Map<string, Uint8Array>();
  for (const path of imagePathsOf(model)) {
    const bytes = images.get(path);
    if (bytes !== undefined) {
      used.set(path, bytes);
    }
  }
  return used;
}

function checkText(code: 'InvalidName', label: string, text: string): void {
  const character = firstNonXmlCharacter(text);
  if (character !== undefined) {
    throw new TemplateError(
      code,
      `The ${label} holds the character ${character}, which a template file cannot hold`,
    );
  }
}

/**
 * Refuses a stored model or template with a text that a model file cannot hold (issue #445) before
 * it is copied with new IDs, so that the refusal names the object by the ID that it is stored
 * under, which an edit of it can find; the mapping of the copy would name an ID of the copy.
 */
function checkStoredText(model: ArchimateModel): void {
  const text = firstNonXmlText(model);
  if (text !== undefined) {
    throw new TemplateError('InvalidText', nonXmlTextMessage(text));
  }
}

/** The error of a template for an error of the catalog that reads the model to save. */
function catalogFailure(error: unknown): unknown {
  if (error instanceof ModelCatalogError) {
    switch (error.code) {
      case 'ModelNotFound':
        return new TemplateError('ModelNotFound', error.message);
      case 'StorageUnavailable':
      case 'MetamodelUnavailable':
        // The catalog's error is the cause: the failed load behind it is for the log (#308).
        return new TemplateError('StorageUnavailable', error.message, { cause: error });
      default:
        return new TemplateError('StoredModelInvalid', error.message);
    }
  }
  return storageFailure(error);
}

export function createTemplateService(options: TemplateServiceOptions): TemplateService {
  const now = options.now ?? (() => new Date());

  function templateIri(id: string): string {
    if (!isModelId(id)) {
      throw new TemplateError('TemplateNotFound', `No template ${id} is stored`);
    }
    return modelIri(options.baseIri, id);
  }

  async function guarded<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error: unknown) {
      throw storageFailure(error);
    }
  }

  /** The numbers of every template's thumbnails, by the template's IRI. */
  async function thumbnailsByTemplate(): Promise<Map<string, number[]>> {
    const paths = await options.client.triplesWithPredicate(RDF_TERMS.imagePath);
    const found = new Map<string, number[]>();
    for (const triple of paths) {
      const number = thumbnailNumberOf(triple.object);
      const owner = modelOfImage(triple.subject);
      if (number === undefined || owner === undefined) {
        continue;
      }
      found.set(owner, [...(found.get(owner) ?? []), number]);
    }
    for (const numbers of found.values()) {
      numbers.sort((a, b) => a - b);
    }
    return found;
  }

  function summaryOf(
    id: string,
    subject: string,
    own: readonly StoredTriple[],
    thumbnails: readonly number[],
  ): TemplateSummary | undefined {
    const mark = templateMarkOf(own);
    if (mark === undefined) {
      return undefined;
    }
    const key = keyThumbnailNumber(mark);
    const source = valueOf(own, PROVENANCE.source);
    const createdAt = valueOf(own, PROVENANCE.generatedAt);
    return {
      id,
      iri: subject,
      name: mark.name,
      description: mark.description,
      modelName: valueOf(own, RDFS_LABEL) ?? '',
      thumbnails,
      ...(key === undefined ? {} : { keyThumbnail: key }),
      ...(source === undefined ? {} : { source }),
      ...(createdAt === undefined ? {} : { createdAt }),
    };
  }

  async function get(id: string): Promise<TemplateSummary> {
    const subject = templateIri(id);
    const [own, thumbnails] = await guarded(() =>
      Promise.all([options.client.triplesOfSubject(subject), thumbnailsByTemplate()]),
    );
    const summary = summaryOf(id, subject, own, thumbnails.get(subject) ?? []);
    if (summary === undefined) {
      throw new TemplateError('TemplateNotFound', `No template ${id} is stored`);
    }
    return summary;
  }

  /**
   * The stored template: its mark and its model with every image, thumbnails included. The mark is
   * read before the model, with the own triples of the template, so an ID that is no template is
   * refused after that one call (ADR-0011). The read of the model is checked against the same
   * triples, and the mark that counts is that of the state that was read.
   */
  async function readStored(id: string): Promise<{ mark: TemplateMark; stored: StoredModel }> {
    const subject = templateIri(id);
    const markIn = (triples: Parameters<typeof templateMarkOf>[0]): TemplateMark => {
      const mark = templateMarkOf(triples);
      if (mark === undefined) {
        throw new TemplateError('TemplateNotFound', `No template ${id} is stored`);
      }
      return mark;
    };
    const own = await guarded(() => options.client.triplesOfSubject(subject));
    markIn(own);
    const triples = await guarded(() => options.store.read(subject, storedExtra, own));
    const mark = markIn(triples.filter((triple) => triple.subject === subject));
    try {
      return { mark, stored: triplesToModel(triples, subject) };
    } catch (error: unknown) {
      if (error instanceof ModelRdfError) {
        throw new TemplateError(
          'StoredModelInvalid',
          `The stored template ${id} cannot be read: ${error.message}`,
        );
      }
      throw error;
    }
  }

  /** Stores a template under a new ID with its provenance, all or nothing. */
  async function store(
    model: ArchimateModel,
    images: ReadonlyMap<string, Uint8Array>,
    mark: TemplateMark,
    fileName: string | undefined,
  ): Promise<TemplateSummary> {
    const id = options.newTemplateId();
    const subject = modelIri(options.baseIri, id);
    const createdAt = now().toISOString();
    let triples: RdfTriple[];
    try {
      triples = templateToTriples(model, { baseIri: options.baseIri, modelId: id, images }, mark);
    } catch (error: unknown) {
      if (error instanceof ModelRdfError) {
        throw new TemplateError(
          error.code === 'ImageTooLarge' || error.code === 'InvalidText'
            ? error.code
            : 'InvalidValue',
          error.message,
        );
      }
      throw error;
    }
    triples.push(
      { subject, predicate: PROVENANCE.attributedTo, object: iri(requestActor(options.baseIri)) },
      { subject, predicate: PROVENANCE.generatedAt, object: literal(createdAt, XSD_DATE_TIME) },
    );
    if (fileName !== undefined) {
      triples.push({
        subject,
        predicate: PROVENANCE.source,
        object: literal(fileName, XSD_STRING),
      });
    }
    const extra = options.extraTriples?.(subject, createdAt) ?? [];
    await guarded(() => options.store.write([...triples, ...extra]));
    const thumbnails = [...images.keys()]
      .flatMap((path) => {
        const number = thumbnailNumberOf(path);
        return number === undefined ? [] : [number];
      })
      .sort((a, b) => a - b);
    const key = keyThumbnailNumber(mark);
    return {
      id,
      iri: subject,
      name: mark.name,
      description: mark.description,
      modelName: model.name,
      thumbnails,
      ...(key === undefined ? {} : { keyThumbnail: key }),
      ...(fileName === undefined ? {} : { source: fileName }),
      createdAt,
    };
  }

  return {
    async list() {
      const [graphs, thumbnails] = await guarded(() =>
        Promise.all([
          options.client.subjectGraphsOfType(TEMPLATE_TERMS.templateClass),
          thumbnailsByTemplate(),
        ]),
      );
      const summaries: TemplateSummary[] = [];
      for (const graph of graphs) {
        const id = modelIdOf(options.baseIri, graph.subject);
        const summary =
          id === undefined
            ? undefined
            : summaryOf(id, graph.subject, graph.triples, thumbnails.get(graph.subject) ?? []);
        if (summary !== undefined) {
          summaries.push(summary);
        }
      }
      return summaries.sort(
        (a, b) =>
          a.name.localeCompare(b.name) || (a.createdAt ?? '').localeCompare(b.createdAt ?? ''),
      );
    },

    get,

    async thumbnail(id, number) {
      const subject = templateIri(id);
      const [own, image] = await guarded(() =>
        Promise.all([
          options.client.triplesOfSubject(subject),
          options.client.triplesOfSubject(imageIri(subject, thumbnailPath(number))),
        ]),
      );
      if (templateMarkOf(own) === undefined) {
        throw new TemplateError('TemplateNotFound', `No template ${id} is stored`);
      }
      const data = valueOf(image, RDF_TERMS.imageData);
      const bytes = data === undefined ? undefined : fromHex(data);
      if (bytes === undefined) {
        throw new TemplateError(
          'TemplateNotFound',
          `The template ${id} has no thumbnail ${String(number)}`,
        );
      }
      return bytes;
    },

    async saveModel(request) {
      if (request.name.trim() === '') {
        // Archi's page: "Provide a template name".
        throw new TemplateError('InvalidName', 'Provide a template name');
      }
      checkText('InvalidName', 'name', request.name);
      checkText('InvalidName', 'description', request.description);
      const thumbnails = new Map<string, Uint8Array>();
      for (const { number, bytes } of request.thumbnails) {
        const path = thumbnailPath(number);
        if (!Number.isInteger(number) || number < 1 || number > MAX_TEMPLATE_THUMBNAILS) {
          throw new TemplateError(
            'InvalidThumbnail',
            `A thumbnail's number is from 1 to ${String(MAX_TEMPLATE_THUMBNAILS)}`,
          );
        }
        if (thumbnails.has(path)) {
          throw new TemplateError(
            'InvalidThumbnail',
            `The thumbnail ${String(number)} comes twice`,
          );
        }
        if (!isPng(bytes)) {
          throw new TemplateError('InvalidThumbnail', `The thumbnail ${String(number)} is no PNG`);
        }
        thumbnails.set(path, bytes);
      }
      let stored: StoredModel;
      try {
        stored = await options.catalog.readModel(request.modelId);
      } catch (error: unknown) {
        throw catalogFailure(error);
      }
      checkStoredText(stored.model);
      // A copy with new IDs that passes the model checker (saveModelToTempFile).
      const copy = withNewIds(stored.model, options.newArchiId);
      const problems = checkModel(copy);
      if (problems.length > 0) {
        throw new TemplateError('ModelCheckFailed', TEMPLATE_MODEL_CHECK_MESSAGE, {
          issues: problems.map((problem) => ({ code: problem.code, message: problem.message })),
        });
      }
      const images = new Map([...usedImages(copy, stored.images), ...thumbnails]);
      // Archi names the key thumbnail whenever the thumbnails are included (createManifest).
      const mark: TemplateMark = {
        name: request.name,
        description: request.description,
        ...(thumbnails.size === 0 ? {} : { keyThumbnail: thumbnailPath(KEY_THUMBNAIL_NUMBER) }),
      };
      return store(copy, images, mark, undefined);
    },

    async importFile(bytes, importOptions = {}) {
      // The template as its file gives it, read in the reading process (issue #358), within the
      // capacity that the store's write checks.
      let capacity;
      try {
        capacity = await capacityOf(options.store);
      } catch (error: unknown) {
        throw storageFailure(error);
      }
      let upload;
      try {
        upload = await readTemplateFile(
          bytes,
          {
            maxUnpackedBytes: options.maxUnpackedBytes,
            ...capacity,
          },
          options.readingLimits,
        );
      } catch (error: unknown) {
        if (error instanceof UploadRefusal) {
          throw new TemplateError(error.code, error.message, {
            issues: error.issues.map(({ code, message }) => ({ code, message })),
          });
        }
        throw error;
      }
      checkText('InvalidName', 'name', upload.manifest.name);
      checkText('InvalidName', 'description', upload.manifest.description);
      const images = new Map(upload.images);
      for (const [number, png] of upload.thumbnails) {
        images.set(thumbnailPath(number), png);
      }
      return store(upload.model, images, upload.manifest, importOptions.fileName);
    },

    async exportFile(id) {
      const { mark, stored } = await readStored(id);
      let modelFile: Uint8Array;
      try {
        // Only the images in use: the thumbnails are no images of the model.
        modelFile = writeArchimateFile(stored.model, stored.images);
      } catch (error: unknown) {
        if (error instanceof ArchimateWriteError) {
          throw new TemplateError(
            'StoredModelInvalid',
            `The stored template ${id} has problems of Archi's model checker`,
          );
        }
        throw error;
      }
      const thumbnails = new Map<number, Uint8Array>();
      for (const [path, png] of stored.images) {
        const number = thumbnailNumberOf(path);
        if (number !== undefined) {
          thumbnails.set(number, png);
        }
      }
      const ordered = new Map([...thumbnails].sort(([a], [b]) => a - b));
      return {
        fileName: `${safeFileName(mark.name, 'template')}${TEMPLATE_FILE_EXTENSION}`,
        bytes: writeTemplate(
          { manifest: mark, modelFile, thumbnails: ordered },
          { timestamp: now().getTime() },
        ),
      };
    },

    async update(id, changes) {
      if (changes.name !== undefined) {
        if (changes.name.trim() === '') {
          throw new TemplateError('InvalidName', 'Provide a template name');
        }
        checkText('InvalidName', 'name', changes.name);
      }
      if (changes.description !== undefined) {
        checkText('InvalidName', 'description', changes.description);
      }
      const subject = templateIri(id);
      await guarded(() =>
        options.store.change(async () => {
          const own = await options.client.triplesOfSubject(subject);
          if (templateMarkOf(own) === undefined) {
            throw new TemplateError('TemplateNotFound', `No template ${id} is stored`);
          }
          const replaced = [
            [TEMPLATE_TERMS.name, changes.name],
            [TEMPLATE_TERMS.description, changes.description],
          ] as const;
          const deleteTripleIds: string[] = [];
          const insert = [];
          for (const [predicate, value] of replaced) {
            if (value === undefined) {
              continue;
            }
            const current = own.filter((triple) => triple.predicate === predicate);
            if (current.length === 1 && current[0]?.object === value) {
              continue;
            }
            deleteTripleIds.push(...current.map((triple) => triple.id));
            if (value !== '') {
              insert.push(
                toTripleInput({ subject, predicate, object: literal(value, XSD_STRING) }),
              );
            }
          }
          return deleteTripleIds.length === 0 && insert.length === 0
            ? undefined
            : { deleteTripleIds, insert };
        }),
      );
      return get(id);
    },

    async delete(id) {
      const subject = templateIri(id);
      const deleting = options.whileDeleting ?? ((work) => work());
      await guarded(() =>
        deleting(() =>
          options.store.change(async () => {
            const [own, graphs, related] = await Promise.all([
              options.client.triplesOfSubject(subject),
              options.client.subjectGraphsWith(RDF_TERMS.model, subject),
              options.relatedTripleIds?.(subject) ?? Promise.resolve([]),
            ]);
            if (templateMarkOf(own) === undefined) {
              throw new TemplateError('TemplateNotFound', `No template ${id} is stored`);
            }
            return {
              deleteTripleIds: [
                ...[...own, ...graphs.flatMap((graph) => graph.triples)].map((triple) => triple.id),
                ...related,
              ],
              insert: [],
            };
          }),
        ),
      );
      options.changes?.publish({ kind: 'deleted', model: subject });
    },

    async newModel(id) {
      const { stored } = await readStored(id);
      checkStoredText(stored.model);
      const model = modelFromTemplate(stored.model, options.newArchiId);
      return { model, images: usedImages(model, stored.images) };
    },
  };
}
