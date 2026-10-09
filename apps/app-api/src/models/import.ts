/**
 * The import of an `.archimate` file (ADR-0007): load it as Archi opens it, refuse a file that
 * Archi would not save, map it to triples under a new model ID with its provenance, and write it
 * all or nothing through the model store.
 */

import {
  ArchimateParseError,
  imagePathsOf,
  loadArchimateFile,
  type ArchimateIssue,
} from '@webarchi/archimate-io';
import {
  isElementType,
  isRelationshipType,
  isSubtypeOf,
  visitModel,
  type ArchimateModel,
  type ModelCheckIssue,
} from '@webarchi/core';
import {
  ModelRdfError,
  iri,
  literal,
  modelIri,
  modelToTriples,
  type RdfTriple,
} from '@webarchi/model-rdf';

import type { HealthyDataViolation } from '../healthydata/client.ts';
import { ModelStoreError, type ModelStore, type ModelStoreErrorCode } from './model-store.ts';

const PROV = 'http://www.w3.org/ns/prov#';
const XSD = 'http://www.w3.org/2001/XMLSchema#';

/** The provenance of a stored model (ADR-0007): who imported it, when, and from which file. */
export const PROVENANCE = {
  attributedTo: `${PROV}wasAttributedTo`,
  generatedAt: `${PROV}generatedAtTime`,
  source: 'http://purl.org/dc/terms/source',
} as const;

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
  /** An image of the model is larger than 2 MiB. */
  | 'ImageTooLarge'
  | ModelStoreErrorCode;

export class ModelImportError extends Error {
  override readonly name = 'ModelImportError';
  readonly code: ModelImportErrorCode;
  /** The problems in the file or the model, for `InvalidFile` and `ModelCheckFailed`. */
  readonly issues: readonly ImportIssue[];
  /** The SHACL violations, for `ValidationFailed`. */
  readonly violations: readonly HealthyDataViolation[];

  constructor(
    code: ModelImportErrorCode,
    message: string,
    details: {
      readonly issues?: readonly ImportIssue[];
      readonly violations?: readonly HealthyDataViolation[];
    } = {},
  ) {
    super(message);
    this.code = code;
    this.issues = details.issues ?? [];
    this.violations = details.violations ?? [];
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

export interface ImportOptions {
  /** The name of the imported file, stored as `dcterms:source`. */
  readonly fileName?: string;
}

export interface ModelImporter {
  importFile(bytes: Uint8Array, options?: ImportOptions): Promise<ImportResult>;
}

export interface ModelImporterOptions {
  readonly store: ModelStore;
  /** The base of instance IRIs (`SEMANTIC_BASE_IRI`). */
  readonly baseIri: string;
  /** A new model ID for every import. */
  readonly newModelId: () => string;
  readonly now?: () => Date;
}

/** The single actor of WebArchi until users are worked out (decision H). */
export function localActorIri(baseIri: string): string {
  return `${baseIri}actor/local`;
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

export function createModelImporter(options: ModelImporterOptions): ModelImporter {
  const now = options.now ?? (() => new Date());
  return {
    async importFile(bytes, importOptions = {}) {
      let file;
      try {
        file = loadArchimateFile(bytes);
      } catch (error: unknown) {
        if (error instanceof ArchimateParseError) {
          throw new ModelImportError('InvalidFile', 'The file is no model that Archi opens', {
            issues: error.issues.map(toIssue),
          });
        }
        throw error;
      }
      if (file.modelCheck.length > 0) {
        throw new ModelImportError(
          'ModelCheckFailed',
          "Archi's model checker finds problems in the model, so Archi would not save it",
          { issues: file.modelCheck.map(toIssue) },
        );
      }

      // The images that the model uses, as Archi keeps them when it saves the model.
      const images = new Map<string, Uint8Array>();
      for (const path of imagePathsOf(file.model)) {
        const image = file.images.get(path);
        if (image !== undefined) {
          images.set(path, image);
        }
      }

      const id = options.newModelId();
      const importedAt = now().toISOString();
      let triples: RdfTriple[];
      try {
        triples = modelToTriples(file.model, { baseIri: options.baseIri, modelId: id, images });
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
      const model = modelIri(options.baseIri, id);
      triples.push(
        {
          subject: model,
          predicate: PROVENANCE.attributedTo,
          object: iri(localActorIri(options.baseIri)),
        },
        {
          subject: model,
          predicate: PROVENANCE.generatedAt,
          object: literal(importedAt, `${XSD}dateTime`),
        },
      );
      if (importOptions.fileName !== undefined) {
        triples.push({
          subject: model,
          predicate: PROVENANCE.source,
          object: literal(importOptions.fileName, `${XSD}string`),
        });
      }

      try {
        await options.store.write(triples);
      } catch (error: unknown) {
        if (error instanceof ModelStoreError) {
          throw new ModelImportError(error.code, error.message, { violations: error.violations });
        }
        throw error;
      }

      return {
        id,
        iri: model,
        name: file.model.name,
        source: importOptions.fileName,
        importedAt,
        counts: { ...countModel(file.model), images: images.size, triples: triples.length },
        warnings: file.warnings.map(toIssue),
        compatibilityHandlers: file.compatibilityHandlers,
      };
    },
  };
}
