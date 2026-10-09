/**
 * The stored models (ADR-0007): the list of models with their provenance, and the export of one
 * model as the `.archimate` file that Archi saves. Both only read.
 */

import { ArchimateWriteError, writeArchimateFile } from '@webarchi/archimate-io';
import { RDF_FEATURES, RDF_TERMS } from '@webarchi/core';
import {
  ModelRdfError,
  isModelId,
  literal,
  modelIdOf,
  modelIri,
  triplesToModel,
  type RdfObject,
} from '@webarchi/model-rdf';

import { HealthyDataError, type HealthyDataClient } from '../healthydata/client.ts';
import { PROVENANCE } from './import.ts';
import { ModelStoreError, type ModelStore } from './model-store.ts';

const RDFS_LABEL = 'http://www.w3.org/2000/01/rdf-schema#label';
const XSD_STRING = 'http://www.w3.org/2001/XMLSchema#string';

export type ModelCatalogErrorCode =
  /** No model with this ID is stored. */
  | 'ModelNotFound'
  /** The stored triples do not form a model that Archi would save. */
  | 'StoredModelInvalid'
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
  /** Whether the file is an archive with images rather than plain XML. */
  readonly archive: boolean;
}

export interface ModelCatalog {
  /** The stored models under the base IRI, by name and then by import time. */
  list(): Promise<ModelSummary[]>;
  /** The `.archimate` file of a stored model. */
  exportFile(id: string): Promise<ModelFile>;
}

export interface ModelCatalogOptions {
  readonly client: HealthyDataClient;
  readonly store: ModelStore;
  /** The base of instance IRIs (`SEMANTIC_BASE_IRI`). */
  readonly baseIri: string;
}

const ARCHI_ID = (() => {
  const mapping = RDF_FEATURES['Identifier.id'];
  if (mapping?.kind !== 'literal') {
    throw new Error('The RDF mapping stores no Archi ID');
  }
  return mapping.predicate;
})();

/** Reads the provenance with a model, beside the predicates of the mapping. */
function provenanceObject(predicate: string, raw: string): RdfObject | undefined {
  return predicate === PROVENANCE.source ? literal(raw, XSD_STRING) : undefined;
}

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

export function createModelCatalog(options: ModelCatalogOptions): ModelCatalog {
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
        if (id === undefined) {
          continue;
        }
        const value = (predicate: string) =>
          graph.triples.find((triple) => triple.predicate === predicate)?.object;
        summaries.push({
          id,
          iri: graph.subject,
          name: value(RDFS_LABEL) ?? '',
          source: value(PROVENANCE.source),
          importedAt: value(PROVENANCE.generatedAt),
        });
      }
      return summaries.sort(
        (a, b) =>
          a.name.localeCompare(b.name) || (a.importedAt ?? '').localeCompare(b.importedAt ?? ''),
      );
    },

    async exportFile(id) {
      if (!isModelId(id)) {
        throw new ModelCatalogError('ModelNotFound', `No model ${id} is stored`);
      }
      const iri = modelIri(options.baseIri, id);
      let triples;
      try {
        triples = await options.store.read(iri, provenanceObject);
      } catch (error: unknown) {
        if (error instanceof ModelStoreError) {
          throw unavailable(error);
        }
        throw error;
      }
      if (!triples.some((triple) => triple.subject === iri && triple.predicate === ARCHI_ID)) {
        throw new ModelCatalogError('ModelNotFound', `No model ${id} is stored`);
      }
      let stored;
      try {
        stored = triplesToModel(triples, iri);
      } catch (error: unknown) {
        if (error instanceof ModelRdfError) {
          throw new ModelCatalogError(
            'StoredModelInvalid',
            `The stored model ${id} cannot be read: ${error.message}`,
          );
        }
        throw error;
      }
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
        archive: bytes[0] === 0x50 && bytes[1] === 0x4b,
      };
    },
  };
}
