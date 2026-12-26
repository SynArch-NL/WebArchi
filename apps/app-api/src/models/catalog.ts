/**
 * The stored models (ADR-0007): the list of models with their provenance, the summary of one
 * model, the export of one model as the `.archimate` file that Archi saves, and the validation of
 * one model with the checks of Archi's Validator (iteration 16). All only read.
 */

import { ArchimateWriteError, isZip, writeArchimateFile } from '@webarchi/archimate-io';
import {
  validateExchangeXml,
  writeCsv,
  writeExchangeXml,
  zipCsv,
  type CsvDelimiter,
  type CsvEncoding,
  type DublinCoreTerm,
  type ExchangeValidationIssue,
} from '@webarchi/exchange';
import {
  ARCHI_ID_PROBLEM_TEXT,
  RDF_FEATURES,
  RDF_TERMS,
  VALIDATION_CHECKS,
  archiIdProblem,
  relationshipsMatrix,
  shownArchiId,
  validateModel,
  visitModel,
  type ArchimateModel,
  type RelationshipsMatrix,
  type ValidationCheck,
  type ValidationIssue,
  safeFileName,
} from '@webarchi/core';
import {
  ModelRdfError,
  PROVENANCE,
  classMapping,
  XSD_STRING,
  iri,
  isModelId,
  isTemplate,
  literal,
  modelIdOf,
  modelIri,
  provenanceObject,
  resourceIri,
  templateObject,
  triplesToModel,
  type RdfObject,
  type RdfTriple,
  type StoredModel,
} from '@webarchi/model-rdf';

import type { HealthyDataClient, StoredTriple } from '../healthydata/client.ts';
import { valueOf } from '../healthydata/stored-triples.ts';
import { METAMODEL_UNAVAILABLE_MESSAGE } from '../errors.ts';
import { lastChangeFrom } from './last-change.ts';
import type { ModelStore } from './model-store.ts';
import type { InvalidIdObject, LastChange } from './read-contract.ts';
import { ofStorageFailure } from './storage-failure.ts';
import { objectVersions } from './versions.ts';

const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';

export type ModelCatalogErrorCode =
  /** No model with this ID is stored. */
  | 'ModelNotFound'
  /** The stored triples do not form a model that Archi would save. */
  | 'StoredModelInvalid'
  /** The relationship rules installed in OneDB are not loaded. */
  | 'MetamodelUnavailable'
  /** HealthyData could not be read. */
  | 'StorageUnavailable'
  /** The exchange file of the model is not valid against the XSDs of the format. */
  | 'ExportInvalid';

export class ModelCatalogError extends Error {
  override readonly name = 'ModelCatalogError';
  readonly code: ModelCatalogErrorCode;
  /** The problems of the XSD validation, for `ExportInvalid`. */
  readonly issues: readonly ExchangeValidationIssue[];

  constructor(
    code: ModelCatalogErrorCode,
    message: string,
    issues: readonly ExchangeValidationIssue[] = [],
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.code = code;
    this.issues = issues;
  }
}

/** The formats of an export. */
export type ExportFormat = 'archimate' | 'exchange' | 'csv';

export interface ExportOptions {
  readonly format?: ExportFormat;
  /** Exchange: the folders as organizations; on by default, as in Archi's dialog. */
  readonly organizations?: boolean;
  /** Exchange: the language of every text. */
  readonly language?: string;
  /** Exchange: the Dublin Core metadata. */
  readonly metadata?: Partial<Readonly<Record<DublinCoreTerm, string>>>;
  /** Exchange: validate the file against the XSDs before answering it; on by default. */
  readonly validate?: boolean;
  /** CSV: the options of Archi's dialog. */
  readonly csv?: {
    readonly delimiter?: CsvDelimiter;
    readonly prefix?: string;
    readonly encoding?: CsvEncoding;
    readonly stripNewlines?: boolean;
    readonly excelCompatible?: boolean;
  };
}

export interface ModelSummary {
  readonly id: string;
  readonly iri: string;
  readonly name: string;
  /** The name of the imported file. */
  readonly source: string | undefined;
  /** When the model was imported, as HealthyData returns the date and time. */
  readonly importedAt: string | undefined;
}

export interface ModelFile {
  /** The file name for the download: the imported file, or the model name. */
  readonly fileName: string;
  readonly bytes: Uint8Array;
  /** The media type of the file. */
  readonly contentType: string;
  /** Whether the bytes are compressed already: the CSV zip, and an .archimate file with images. */
  readonly compressed: boolean;
}

export interface ModelValidation {
  /** The checks that ran, in their order. */
  readonly checks: readonly ValidationCheck[];
  /** When the model was validated. */
  readonly validatedAt: string;
  /** The last change of the model that was validated, when it has one. */
  readonly lastChange?: LastChange;
  readonly issues: readonly ValidationIssue[];
  /** The objects whose ID no new object may have, with their versions (issue #372). */
  readonly invalidIds: readonly InvalidIdObject[];
}

export interface ModelCatalog {
  /** The stored models under the base IRI but the templates, by name and then by import time. */
  list(): Promise<ModelSummary[]>;
  /** The `.archimate` file of a stored model, or its file of another format. */
  exportFile(id: string, options?: ExportOptions): Promise<ModelFile>;
  /** The issues of Archi's Validator in a stored model, of the given checks or all of them. */
  validate(id: string, checks?: readonly ValidationCheck[]): Promise<ModelValidation>;
  /** A stored model with all its images, read as the export reads it. */
  readModel(id: string): Promise<StoredModel>;
}

export interface ModelCatalogOptions {
  readonly client: HealthyDataClient;
  readonly store: ModelStore;
  /** The base of instance IRIs (`SEMANTIC_BASE_IRI`). */
  readonly baseIri: string;
  /** The relationship rules installed in OneDB (ADR-0003); core's generated matrix by default. */
  readonly rules?: () => Promise<RelationshipsMatrix>;
  readonly now?: () => Date;
}

/** The predicates of a model's last change, which the mapping of a model does not read. */
const LAST_CHANGE: ReadonlySet<string> = new Set([
  RDF_TERMS.lastChangedBy,
  RDF_TERMS.lastChangedAt,
  RDF_TERMS.lastOperation,
]);

/**
 * The provenance, the last change, and the mark of a template of a model, its class included, as
 * triples of their raw stored values.
 */
export function storedExtra(predicate: string, raw: string): RdfObject | undefined {
  return (
    provenanceObject(predicate, raw) ??
    templateObject(predicate, raw) ??
    (predicate === RDF_TERMS.type && raw === RDF_TERMS.templateClass ? iri(raw) : undefined) ??
    (LAST_CHANGE.has(predicate) ? literal(raw, XSD_STRING) : undefined)
  );
}

/** The last change of the model from its triples, when it has one. */
function lastChangeOf(iri: string, triples: readonly RdfTriple[]): { lastChange?: LastChange } {
  return lastChangeFrom(
    (predicate) =>
      triples.find((triple) => triple.subject === iri && triple.predicate === predicate)?.object
        .value,
  );
}

const ARCHI_ID = (() => {
  const mapping = RDF_FEATURES['Identifier.id'];
  if (mapping?.kind !== 'literal') {
    throw new Error('The RDF mapping stores no Archi ID');
  }
  return mapping.predicate;
})();

/** The fields of an object that name it: its own name, or the concept whose name it shows. */
interface Named {
  readonly id?: unknown;
  readonly name?: unknown;
  readonly archimateElement?: unknown;
  readonly archimateRelationship?: unknown;
}

/**
 * The objects of a model whose ID no new object may have (ADR-0007, issue #372), in the order of
 * the model, each with the kind and version by which the operation `changeId` gives it a new ID.
 * The model's own Archi ID is in no IRI and no address, so it is no such object. A diagram object
 * or connection that shows a concept has the concept's name, as it stores none of its own.
 */
function invalidIdsOf(
  iri: string,
  model: ArchimateModel,
  triples: readonly RdfTriple[],
): InvalidIdObject[] {
  const found: (Omit<InvalidIdObject, 'version' | 'name'> & { readonly named: Named })[] = [];
  const names = new Map<string, string>();
  visitModel(model, (object) => {
    const named = object as Named;
    const { id, name } = named;
    if (typeof id === 'string' && typeof name === 'string') {
      names.set(id, name);
    }
    const problem = typeof id === 'string' ? archiIdProblem(id) : undefined;
    if (problem === undefined || typeof id !== 'string') {
      return;
    }
    const { iriKind } = classMapping(object.eClass);
    if (iriKind !== undefined && iriKind !== 'model') {
      found.push({ kind: iriKind, id, type: object.eClass, problem, named });
    }
  });
  if (found.length === 0) {
    return [];
  }
  const nameOf = ({ name, archimateElement, archimateRelationship }: Named): string => {
    const concept = archimateElement ?? archimateRelationship;
    if (typeof concept === 'string') {
      return names.get(concept) ?? '';
    }
    return typeof name === 'string' ? name : '';
  };
  const subjects = found.map(({ kind, id }) => resourceIri(iri, kind, id));
  const versions = objectVersions(subjects, triples);
  return found.map(({ named, ...object }, index) => ({
    ...object,
    name: nameOf(named),
    version: versions.get(subjects[index] ?? '') ?? '',
  }));
}

/** A sentence that names the objects whose ID no file holds, and their repair (issue #372). */
function invalidIdsSentence(model: ArchimateModel): string {
  const named: string[] = [];
  visitModel(model, (object) => {
    const { id } = object as { readonly id?: unknown };
    const problem = typeof id === 'string' ? archiIdProblem(id) : undefined;
    if (typeof id === 'string' && (problem === 'WhiteSpace' || problem === 'UnpairedSurrogate')) {
      named.push(`'${shownArchiId(id)}' ${ARCHI_ID_PROBLEM_TEXT[problem]}`);
    }
  });
  if (named.length === 0) {
    return '';
  }
  const shown = named.slice(0, SHOWN_INVALID_IDS);
  const more =
    named.length > shown.length ? `, and ${String(named.length - shown.length)} more` : '';
  return (
    `: the ID ${shown.join(', the ID ')}${more}. The validation of the model names such objects, ` +
    'and the operation changeId gives each a new ID'
  );
}

/** The most IDs that the message of a refused export names. */
const SHOWN_INVALID_IDS = 5;

/** A failure of the storage as the catalog answers it; any other error as it is. */
function storageFailure(error: unknown): unknown {
  return ofStorageFailure(
    error,
    ({ message }) => new ModelCatalogError('StorageUnavailable', message),
  );
}

/** The summary of a model from the triples of its model resource. */
export function summaryOf(id: string, iri: string, triples: readonly StoredTriple[]): ModelSummary {
  return {
    id,
    iri,
    name: valueOf(triples, RDFS_LABEL) ?? '',
    source: valueOf(triples, PROVENANCE.source),
    importedAt: valueOf(triples, PROVENANCE.generatedAt),
  };
}

export function createModelCatalog(options: ModelCatalogOptions): ModelCatalog {
  /** The stored triples of a model and the model they form, as the export and validation read it. */
  async function readStored(
    id: string,
  ): Promise<{ iri: string; triples: RdfTriple[]; stored: StoredModel }> {
    if (!isModelId(id)) {
      throw new ModelCatalogError('ModelNotFound', `No model ${id} is stored`);
    }
    const iri = modelIri(options.baseIri, id);
    let triples;
    try {
      triples = await options.store.read(iri, storedExtra);
    } catch (error: unknown) {
      throw storageFailure(error);
    }
    if (!triples.some((triple) => triple.subject === iri && triple.predicate === ARCHI_ID)) {
      throw new ModelCatalogError('ModelNotFound', `No model ${id} is stored`);
    }
    try {
      return { iri, triples, stored: triplesToModel(triples, iri) };
    } catch (error: unknown) {
      if (error instanceof ModelRdfError) {
        throw new ModelCatalogError(
          'StoredModelInvalid',
          `The stored model ${id} cannot be read: ${error.message}`,
        );
      }
      throw error;
    }
  }

  /** The relationship rules installed in OneDB. */
  async function rules(): Promise<RelationshipsMatrix> {
    if (options.rules === undefined) {
      return relationshipsMatrix;
    }
    try {
      return await options.rules();
    } catch (error: unknown) {
      // The failed load's own text is internal (#308): it is the cause, for the log.
      throw new ModelCatalogError('MetamodelUnavailable', METAMODEL_UNAVAILABLE_MESSAGE, [], {
        cause: error,
      });
    }
  }

  return {
    async list() {
      let graphs;
      try {
        graphs = await options.client.subjectGraphsOfType(RDF_TERMS.modelClass);
      } catch (error: unknown) {
        throw storageFailure(error);
      }
      const summaries: ModelSummary[] = [];
      for (const graph of graphs) {
        const id = modelIdOf(options.baseIri, graph.subject);
        // A template is a model too, listed with the templates instead (iteration 17).
        if (id !== undefined && !isTemplate(graph.triples)) {
          summaries.push(summaryOf(id, graph.subject, graph.triples));
        }
      }
      return summaries.sort(
        (a, b) =>
          a.name.localeCompare(b.name) || (a.importedAt ?? '').localeCompare(b.importedAt ?? ''),
      );
    },

    async exportFile(id, exportOptions = {}) {
      const { iri, triples, stored } = await readStored(id);
      if (exportOptions.format === 'csv') {
        const files = writeCsv(stored.model, exportOptions.csv ?? {});
        return {
          fileName: `${safeFileName(stored.model.name, 'model')}.zip`,
          bytes: zipCsv(files),
          contentType: 'application/zip',
          compressed: true,
        };
      }
      if (exportOptions.format === 'exchange') {
        const xml = writeExchangeXml(stored.model, {
          organizations: exportOptions.organizations ?? true,
          ...(exportOptions.language === undefined ? {} : { language: exportOptions.language }),
          ...(exportOptions.metadata === undefined ? {} : { metadata: exportOptions.metadata }),
        });
        if (exportOptions.validate ?? true) {
          const validation = validateExchangeXml(xml);
          if (!validation.valid) {
            throw new ModelCatalogError(
              'ExportInvalid',
              `The exchange file of the model ${id} is not valid against the XSDs of the format`,
              validation.issues.slice(0, 100),
            );
          }
        }
        // Archi's export dialog proposes the model's name, or "exported" for a model without one.
        return {
          fileName: `${safeFileName(stored.model.name, 'exported')}.xml`,
          bytes: new TextEncoder().encode(xml),
          contentType: 'application/xml',
          compressed: false,
        };
      }
      let bytes: Uint8Array;
      try {
        bytes = writeArchimateFile(stored.model, stored.images);
      } catch (error: unknown) {
        if (error instanceof ArchimateWriteError) {
          throw new ModelCatalogError(
            'StoredModelInvalid',
            `The stored model ${id} has problems of Archi's model checker${invalidIdsSentence(stored.model)}`,
          );
        }
        throw error;
      }
      const source = triples.find(
        (triple) => triple.subject === iri && triple.predicate === PROVENANCE.source,
      )?.object.value;
      // A model imported from another format is saved under its file's name as .archimate.
      const fileName = safeFileName(
        source?.replace(/\.(xml|architemplate)$/i, '') ??
          `${stored.model.name || 'model'}.archimate`,
        'model',
      );
      return {
        fileName: /\.archimate$/i.test(fileName) ? fileName : `${fileName}.archimate`,
        bytes,
        // A stream of bytes, as Archi's file has no media type of its own, also when it is plain
        // XML because the model uses no images: a browser could give a file of an XML type the
        // extension `.xml`.
        contentType: 'application/octet-stream',
        compressed: isZip(bytes),
      };
    },

    async readModel(id) {
      return (await readStored(id)).stored;
    },

    async validate(id, checks) {
      // The model first: an unknown model is not found, whether the rules are loaded or not.
      const { iri, triples, stored } = await readStored(id);
      const matrix = await rules();
      const asked = VALIDATION_CHECKS.filter(
        (check) => checks === undefined || checks.includes(check),
      );
      const issues = validateModel(stored.model, { checks: asked, matrix });
      return {
        checks: asked,
        validatedAt: (options.now?.() ?? new Date()).toISOString(),
        ...lastChangeOf(iri, triples),
        issues,
        invalidIds: invalidIdsOf(iri, stored.model, triples),
      };
    },
  };
}
