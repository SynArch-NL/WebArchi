/**
 * The stored models (ADR-0007): the list of models with their provenance, the summary of one
 * model, the export of one model as the `.archimate` file that Archi saves, and the validation of
 * one model with the checks of Archi's Validator (iteration 16). All only read.
 */

import { ArchimateWriteError, writeArchimateFile } from '@webarchi/archimate-io';
import {
  RDF_FEATURES,
  RDF_TERMS,
  VALIDATION_CHECKS,
  relationshipsMatrix,
  validateModel,
  type RelationshipsMatrix,
  type ValidationCheck,
  type ValidationIssue,
} from '@webarchi/core';
import {
  ModelRdfError,
  PROVENANCE,
  XSD_STRING,
  isModelId,
  literal,
  modelIdOf,
  modelIri,
  provenanceObject,
  triplesToModel,
  type RdfObject,
  type RdfTriple,
  type StoredModel,
} from '@webarchi/model-rdf';

import {
  HealthyDataError,
  type HealthyDataClient,
  type StoredTriple,
} from '../healthydata/client.ts';
import { ModelStoreError, type ModelStore } from './model-store.ts';

const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';

export type ModelCatalogErrorCode =
  /** No model with this ID is stored. */
  | 'ModelNotFound'
  /** The stored triples do not form a model that Archi would save. */
  | 'StoredModelInvalid'
  /** The relationship rules installed in OneDB are not loaded. */
  | 'MetamodelUnavailable'
  /** HealthyData could not be read. */
  | 'StorageUnavailable';

export class ModelCatalogError extends Error {
  override readonly name = 'ModelCatalogError';
  readonly code: ModelCatalogErrorCode;

  constructor(code: ModelCatalogErrorCode, message: string) {
    super(message);
    this.code = code;
  }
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
}

/** Who changed a model last, when, and with which operation (ADR-0009, ADR-0014). */
export interface ModelLastChange {
  readonly by: string;
  readonly at: string;
  readonly operation: string;
}

export interface ModelValidation {
  /** The checks that ran, in their order. */
  readonly checks: readonly ValidationCheck[];
  /** When the model was validated. */
  readonly validatedAt: string;
  /** The last change of the model that was validated, when it has one. */
  readonly lastChange?: ModelLastChange;
  readonly issues: readonly ValidationIssue[];
}

export interface ModelCatalog {
  /** The stored models under the base IRI, by name and then by import time. */
  list(): Promise<ModelSummary[]>;
  /** The `.archimate` file of a stored model. */
  exportFile(id: string): Promise<ModelFile>;
  /** The issues of Archi's Validator in a stored model, of the given checks or all of them. */
  validate(id: string, checks?: readonly ValidationCheck[]): Promise<ModelValidation>;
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

/** The provenance and the last change of a model as triples of its raw stored values. */
function storedExtra(predicate: string, raw: string): RdfObject | undefined {
  return (
    provenanceObject(predicate, raw) ??
    (LAST_CHANGE.has(predicate) ? literal(raw, XSD_STRING) : undefined)
  );
}

/** The last change of the model from its triples, when it has one. */
function lastChangeOf(
  iri: string,
  triples: readonly RdfTriple[],
): { lastChange?: ModelLastChange } {
  const value = (predicate: string) =>
    triples.find((triple) => triple.subject === iri && triple.predicate === predicate)?.object
      .value;
  const by = value(RDF_TERMS.lastChangedBy);
  const at = value(RDF_TERMS.lastChangedAt);
  const operation = value(RDF_TERMS.lastOperation);
  return by === undefined || at === undefined || operation === undefined
    ? {}
    : { lastChange: { by, at: new Date(at).toISOString(), operation } };
}

const ARCHI_ID = (() => {
  const mapping = RDF_FEATURES['Identifier.id'];
  if (mapping?.kind !== 'literal') {
    throw new Error('The RDF mapping stores no Archi ID');
  }
  return mapping.predicate;
})();

/** A file name without the characters that file systems or headers do not take. */
function safeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex -- control characters are what it removes
  const cleaned = name.replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '_').trim();
  return cleaned === '' ? 'model' : cleaned;
}

function unavailable(error: unknown): ModelCatalogError {
  const message = error instanceof Error ? error.message : String(error);
  return new ModelCatalogError('StorageUnavailable', message);
}

/** The summary of a model from the triples of its model resource. */
export function summaryOf(id: string, iri: string, triples: readonly StoredTriple[]): ModelSummary {
  const value = (predicate: string) =>
    triples.find((triple) => triple.predicate === predicate)?.object;
  return {
    id,
    iri,
    name: value(RDFS_LABEL) ?? '',
    source: value(PROVENANCE.source),
    importedAt: value(PROVENANCE.generatedAt),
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
      if (error instanceof ModelStoreError) {
        throw unavailable(error);
      }
      throw error;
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
      throw new ModelCatalogError(
        'MetamodelUnavailable',
        `The relationship rules are not loaded: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  return {
    async list() {
      let graphs;
      try {
        graphs = await options.client.subjectGraphsOfType(RDF_TERMS.modelClass);
      } catch (error: unknown) {
        if (error instanceof HealthyDataError) {
          throw unavailable(error);
        }
        throw error;
      }
      const summaries: ModelSummary[] = [];
      for (const graph of graphs) {
        const id = modelIdOf(options.baseIri, graph.subject);
        if (id !== undefined) {
          summaries.push(summaryOf(id, graph.subject, graph.triples));
        }
      }
      return summaries.sort(
        (a, b) =>
          a.name.localeCompare(b.name) || (a.importedAt ?? '').localeCompare(b.importedAt ?? ''),
      );
    },

    async exportFile(id) {
      const { iri, triples, stored } = await readStored(id);
      let bytes: Uint8Array;
      try {
        bytes = writeArchimateFile(stored.model, stored.images);
      } catch (error: unknown) {
        if (error instanceof ArchimateWriteError) {
          throw new ModelCatalogError(
            'StoredModelInvalid',
            `The stored model ${id} has problems of Archi's model checker`,
          );
        }
        throw error;
      }
      const source = triples.find(
        (triple) => triple.subject === iri && triple.predicate === PROVENANCE.source,
      )?.object.value;
      const fileName = safeFileName(source ?? `${stored.model.name || 'model'}.archimate`);
      return {
        fileName: /\.archimate$/i.test(fileName) ? fileName : `${fileName}.archimate`,
        bytes,
      };
    },

    async validate(id, checks) {
      const [{ iri, triples, stored }, matrix] = await Promise.all([readStored(id), rules()]);
      const asked = VALIDATION_CHECKS.filter(
        (check) => checks === undefined || checks.includes(check),
      );
      const issues = validateModel(stored.model, { checks: asked, matrix });
      return {
        checks: asked,
        validatedAt: (options.now?.() ?? new Date()).toISOString(),
        ...lastChangeOf(iri, triples),
        issues,
      };
    },
  };
}
