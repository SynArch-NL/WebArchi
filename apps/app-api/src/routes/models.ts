import { encodeIriSegment } from '@webarchi/model-rdf';

import type { AppInstance } from '../app-instance.ts';
import { ErrorResponse, errorBody } from '../errors.ts';
import {
  ModelCatalogError,
  type ModelCatalog,
  type ModelCatalogErrorCode,
  type ModelSummary as StoredModelSummary,
} from '../models/catalog.ts';
import type { ModelSummary } from '../models/contract.ts';
import {
  ModelCreateRequest,
  ModelFileResponse,
  ModelImportErrorResponse,
  ModelImportQuery,
  ModelImportResponse,
  ModelListResponse,
} from '../models/contract.ts';
import {
  ModelImportError,
  type ImportResult,
  type ModelImportErrorCode,
  type ModelImporter,
} from '../models/import.ts';
import { ModelParams, ValidationQuery, ValidationResponse } from '../models/read-contract.ts';

export interface ModelRouteDependencies {
  readonly importer: ModelImporter;
  readonly catalog: ModelCatalog;
  /** The largest `.archimate` file that an import accepts, in bytes. */
  readonly importMaxBytes: number;
}

/**
 * The HTTP status per reason (development agreements §7): 400 for a file or model that cannot be
 * stored as it is, 413 for one that is too large, 507 for a dataset without room for it, 503
 * when HealthyData cannot do the write, and 500 when HealthyData refuses what the app-api sent.
 */
export const IMPORT_ERROR_STATUS: Readonly<
  Record<ModelImportErrorCode, 400 | 413 | 500 | 503 | 507>
> = {
  InvalidFile: 400,
  ModelCheckFailed: 400,
  UnknownValue: 400,
  DuplicateIri: 400,
  UnresolvedReference: 400,
  InvalidValue: 400,
  ValidationFailed: 400,
  StorageRejected: 500,
  ImageTooLarge: 413,
  ModelAboveCapacity: 413,
  RequestTooLarge: 413,
  DatasetFull: 507,
  ValidationTimeout: 503,
  StorageUnavailable: 503,
  // An import writes in one batch, which needs no mutation token and touches no stored triples, so
  // neither occurs; should one, HealthyData cannot do the write.
  ConflictingChange: 503,
  WritesDisabled: 503,
};

const CATALOG_ERROR_STATUS: Readonly<Record<ModelCatalogErrorCode, 404 | 500 | 503>> = {
  ModelNotFound: 404,
  StoredModelInvalid: 500,
  MetamodelUnavailable: 503,
  StorageUnavailable: 503,
};

/**
 * A Content-Disposition for a download, with an ASCII fallback and the UTF-8 name (RFC 6266).
 * The UTF-8 name keeps only the unreserved characters of RFC 3986, which RFC 8187 allows; `'`
 * separates the parts of that value, so it must be encoded.
 */
export function attachment(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeIriSegment(fileName)}`;
}

/** A summary in the contract's form: absent provenance is left out. */
function toSummaryResponse({ source, importedAt, ...rest }: StoredModelSummary): ModelSummary {
  return {
    ...rest,
    ...(source === undefined ? {} : { source }),
    ...(importedAt === undefined ? {} : { importedAt }),
  };
}

export function registerModelRoutes(app: AppInstance, deps: ModelRouteDependencies): void {
  app.get(
    '/api/models',
    {
      schema: {
        summary: 'The stored models',
        description: 'The models under the base IRI of this installation, with their provenance.',
        tags: ['models'],
        response: { 200: ModelListResponse, 503: ErrorResponse },
      },
    },
    async (request, reply) => {
      try {
        const items = await deps.catalog.list();
        const response: ModelListResponse = { items: items.map(toSummaryResponse) };
        return response;
      } catch (error: unknown) {
        if (error instanceof ModelCatalogError) {
          return reply.code(503).send(errorBody(request, 503, error.message, error.code));
        }
        throw error;
      }
    },
  );

  app.get(
    '/api/models/:modelId/export',
    {
      schema: {
        summary: 'Export a stored model as an .archimate file',
        description:
          'Reads the model from HealthyData and writes it as Archi saves it. The file name is the ' +
          'imported file, or the model name.',
        tags: ['models'],
        params: ModelParams,
        produces: ['application/octet-stream'],
        response: {
          200: ModelFileResponse,
          404: ErrorResponse,
          500: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      let file;
      try {
        file = await deps.catalog.exportFile(request.params.modelId);
      } catch (error: unknown) {
        if (!(error instanceof ModelCatalogError)) {
          throw error;
        }
        const statusCode = CATALOG_ERROR_STATUS[error.code];
        if (statusCode === 500) {
          request.log.error(
            { err: error, modelId: request.params.modelId },
            'stored model not readable',
          );
        }
        return reply
          .code(statusCode)
          .send(errorBody(request, statusCode, error.message, error.code));
      }
      return reply
        .code(200)
        .header('content-type', 'application/octet-stream')
        .header('content-disposition', attachment(file.fileName))
        .send(file.bytes);
    },
  );

  app.get(
    '/api/models/:modelId/validation',
    {
      schema: {
        summary: "Validate a stored model with the checks of Archi's Validator",
        description:
          'Reads the whole model, as the export does, and answers the issues of the asked ' +
          'checks (all of them by default) with the levels error, warning, and advice, as ' +
          "Archi's Validator finds them, with the relationship rules installed in OneDB. Only " +
          'reads, and answers the last change of the model it validated, so a client can tell ' +
          'when the model changed since.',
        tags: ['models'],
        params: ModelParams,
        querystring: ValidationQuery,
        response: {
          200: ValidationResponse,
          404: ErrorResponse,
          500: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      try {
        const { checks, issues, ...validation } = await deps.catalog.validate(
          request.params.modelId,
          request.query.checks,
        );
        const response: ValidationResponse = {
          ...validation,
          checks: [...checks],
          issues: [...issues],
        };
        return response;
      } catch (error: unknown) {
        if (!(error instanceof ModelCatalogError)) {
          throw error;
        }
        const statusCode = CATALOG_ERROR_STATUS[error.code];
        if (statusCode === 500) {
          request.log.error(
            { err: error, modelId: request.params.modelId },
            'stored model not readable',
          );
        }
        return reply
          .code(statusCode)
          .send(errorBody(request, statusCode, error.message, error.code));
      }
    },
  );

  app.post(
    '/api/models',
    {
      schema: {
        summary: 'Create a new, empty model',
        description:
          'Stores a new model as Archi creates one (EditorModelManager.createNewModel): the given ' +
          'name or "(new model)", the nine top-level folders, and one view, "Default View", with ' +
          'its provenance. There is no file, so the answer has no source.',
        tags: ['models'],
        body: ModelCreateRequest,
        response: {
          201: ModelImportResponse,
          400: ModelImportErrorResponse,
          413: ModelImportErrorResponse,
          500: ModelImportErrorResponse,
          503: ModelImportErrorResponse,
          507: ModelImportErrorResponse,
        },
      },
    },
    async (request, reply) => {
      let result: ImportResult;
      try {
        result = await deps.importer.createModel(
          request.body.name === undefined ? {} : { name: request.body.name },
        );
      } catch (error: unknown) {
        if (!(error instanceof ModelImportError)) {
          throw error;
        }
        const statusCode = IMPORT_ERROR_STATUS[error.code];
        if (statusCode === 500) {
          request.log.error({ err: error }, 'HealthyData refused the new model');
        }
        const response: ModelImportErrorResponse = {
          ...errorBody(request, statusCode, error.message, error.code),
          ...(error.violations.length > 0 ? { violations: [...error.violations] } : {}),
        };
        return reply.code(statusCode).send(response);
      }
      request.log.info({ modelId: result.id }, 'model created');
      const response: ModelImportResponse = {
        id: result.id,
        iri: result.iri,
        name: result.name,
        importedAt: result.importedAt,
        counts: result.counts,
        warnings: [],
        compatibilityHandlers: [],
      };
      return reply.code(201).header('location', `/api/models/${result.id}`).send(response);
    },
  );

  // The body of an import is the file itself.
  app.addContentTypeParser(
    'application/octet-stream',
    { parseAs: 'buffer', bodyLimit: deps.importMaxBytes },
    (_request, body, done) => {
      done(null, body);
    },
  );

  app.post(
    '/api/models/import',
    {
      bodyLimit: deps.importMaxBytes,
      schema: {
        summary: 'Import an .archimate file as a new model',
        description:
          'The body is the file (`application/octet-stream`), as Archi saves it: XML or an ' +
          'archive with images. The file is opened as Archi opens it; a file with problems of ' +
          "Archi's model checker is refused, because Archi would not save it. The model is " +
          'stored under a new ID, all or nothing, with its provenance.',
        tags: ['models'],
        consumes: ['application/octet-stream'],
        querystring: ModelImportQuery,
        response: {
          201: ModelImportResponse,
          400: ModelImportErrorResponse,
          413: ModelImportErrorResponse,
          415: ModelImportErrorResponse,
          500: ModelImportErrorResponse,
          503: ModelImportErrorResponse,
          507: ModelImportErrorResponse,
        },
      },
    },
    async (request, reply) => {
      // Fastify parses JSON and text itself; the file is accepted only as a file.
      if (!request.headers['content-type']?.startsWith('application/octet-stream')) {
        return reply
          .code(415)
          .send(
            errorBody(
              request,
              415,
              'Send the file as application/octet-stream',
              'UnsupportedMediaType',
            ),
          );
      }
      const body: unknown = request.body;
      if (!(body instanceof Uint8Array) || body.length === 0) {
        return reply
          .code(400)
          .send(errorBody(request, 400, 'The request holds no file', 'InvalidFile'));
      }
      const started = performance.now();
      let result: ImportResult;
      try {
        result = await deps.importer.importFile(
          body,
          request.query.fileName === undefined ? {} : { fileName: request.query.fileName },
        );
      } catch (error: unknown) {
        if (!(error instanceof ModelImportError)) {
          throw error;
        }
        const statusCode = IMPORT_ERROR_STATUS[error.code];
        if (statusCode === 500) {
          request.log.error({ err: error }, 'HealthyData refused the model import request');
        } else {
          request.log.info({ code: error.code, statusCode }, 'model import refused');
        }
        const response: ModelImportErrorResponse = {
          ...errorBody(request, statusCode, error.message, error.code),
          ...(error.issues.length > 0 ? { issues: [...error.issues] } : {}),
          ...(error.model === undefined ? {} : { model: error.model }),
          ...(error.violations.length > 0 ? { violations: [...error.violations] } : {}),
        };
        return reply.code(statusCode).send(response);
      }
      request.log.info(
        {
          modelId: result.id,
          triples: result.counts.triples,
          durationMs: Math.round(performance.now() - started),
        },
        'model imported',
      );
      const response: ModelImportResponse = {
        id: result.id,
        iri: result.iri,
        name: result.name,
        ...(result.source === undefined ? {} : { source: result.source }),
        importedAt: result.importedAt,
        counts: result.counts,
        warnings: [...result.warnings],
        compatibilityHandlers: [...result.compatibilityHandlers],
      };
      return reply.code(201).header('location', `/api/models/${result.id}`).send(response);
    },
  );
}
