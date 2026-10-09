import type { AppInstance } from '../app-instance.ts';
import { errorBody } from '../errors.ts';
import {
  ModelImportErrorResponse,
  ModelImportQuery,
  ModelImportResponse,
} from '../models/contract.ts';
import {
  ModelImportError,
  type ImportResult,
  type ModelImportErrorCode,
  type ModelImporter,
} from '../models/import.ts';

export interface ModelRouteDependencies {
  readonly importer: ModelImporter;
  /** The largest `.archimate` file that an import accepts, in bytes. */
  readonly importMaxBytes: number;
}

/**
 * The HTTP status per reason (development agreements §7): 400 for a file or model that cannot be
 * stored as it is, 413 for one that is too large, 507 for a dataset without room for it, and 503
 * when HealthyData cannot do the write.
 */
export const IMPORT_ERROR_STATUS: Readonly<Record<ModelImportErrorCode, 400 | 413 | 503 | 507>> = {
  InvalidFile: 400,
  ModelCheckFailed: 400,
  UnknownValue: 400,
  DuplicateIri: 400,
  UnresolvedReference: 400,
  InvalidValue: 400,
  ValidationFailed: 400,
  ImageTooLarge: 413,
  ModelAboveCapacity: 413,
  RequestTooLarge: 413,
  DatasetFull: 507,
  ValidationTimeout: 503,
  StorageUnavailable: 503,
};

export function registerModelRoutes(app: AppInstance, deps: ModelRouteDependencies): void {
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
        request.log.info({ code: error.code, statusCode }, 'model import refused');
        const response: ModelImportErrorResponse = {
          ...errorBody(request, statusCode, error.message, error.code),
          ...(error.issues.length > 0 ? { issues: [...error.issues] } : {}),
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
