import { DUBLIN_CORE_TERMS, type DublinCoreTerm } from '@webarchi/exchange';

import { FULL_ACCESS, accessResponse, isGrantAdministrator } from '../access/authorization.ts';
import type { GrantStore } from '../access/grants.ts';
import type { AppInstance } from '../app-instance.ts';
import { ErrorResponse, errorBody } from '../errors.ts';
import {
  ModelCatalogError,
  type ModelCatalog,
  type ModelCatalogErrorCode,
  type ModelSummary as StoredModelSummary,
} from '../models/catalog.ts';
import type { ModelAccess, ModelSummary } from '../models/contract.ts';
import {
  ModelCreateRequest,
  ModelExportErrorResponse,
  ModelExportQuery,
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
import { TemplateError, type TemplateService } from '../models/templates.ts';
import { alreadyCompressed, asItIs } from './as-it-is.ts';
import { attachment } from './attachment.ts';
import { TEMPLATE_ERROR_STATUS } from './templates.ts';

export { attachment } from './attachment.ts';

export interface ModelRouteDependencies {
  readonly importer: ModelImporter;
  readonly catalog: ModelCatalog;
  /** The templates, for a new model from one. */
  readonly templates: Pick<TemplateService, 'newModel'>;
  /** The largest `.archimate` file that an import accepts, in bytes. */
  readonly importMaxBytes: number;
  /** The grants, for the list per caller (ADR-0016); without them every model is listed as owned. */
  readonly access?: { readonly grants: Pick<GrantStore, 'grantsOfUser'> };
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
  // An import writes in one batch, which touches no stored triples, so a conflict does not occur;
  // should one, HealthyData cannot do the write.
  ConflictingChange: 503,
  WritesDisabled: 503,
};

const CATALOG_ERROR_STATUS: Readonly<Record<ModelCatalogErrorCode, 404 | 422 | 500 | 503>> = {
  ModelNotFound: 404,
  // The model is stored and readable, but its exchange file fails the format's XSDs, as an
  // export from Archi then fails ("Error Exporting").
  ExportInvalid: 422,
  StoredModelInvalid: 500,
  MetamodelUnavailable: 503,
  StorageUnavailable: 503,
};

/** The delimiters of a CSV export by their names in the query. */
const CSV_DELIMITERS = { comma: ',', semicolon: ';', tab: '\t' } as const;

/** The Dublin Core metadata of an export's query. */
function exportMetadata(query: ModelExportQuery): Partial<Record<DublinCoreTerm, string>> {
  const metadata: Partial<Record<DublinCoreTerm, string>> = {};
  for (const term of DUBLIN_CORE_TERMS) {
    const value = (query as Readonly<Record<string, string | undefined>>)[`dc.${term}`];
    if (value !== undefined && value !== '') {
      metadata[term] = value;
    }
  }
  return metadata;
}

/** A summary in the contract's form: absent provenance is left out. */
function toSummaryResponse(
  { source, importedAt, ...rest }: StoredModelSummary,
  access: ModelAccess,
): ModelSummary {
  return {
    ...rest,
    ...(source === undefined ? {} : { source }),
    ...(importedAt === undefined ? {} : { importedAt }),
    access,
  };
}

export function registerModelRoutes(app: AppInstance, deps: ModelRouteDependencies): void {
  app.get(
    '/api/models',
    {
      schema: {
        'x-access': { signedIn: true },
        summary: 'The stored models',
        description:
          "The models the caller may read, with their provenance and the caller's role; a grant " +
          'administrator sees every model, with role null where they hold no grant (ADR-0016).',
        tags: ['models'],
        response: { 200: ModelListResponse, 503: ErrorResponse },
      },
    },
    async (request, reply) => {
      try {
        const session = request.session;
        const access = deps.access;
        // The models and the caller's grants at once (performance plan F8, #248). The models are
        // awaited first: their failure is reported at once, as when they were read one after the
        // other, without waiting for the grants.
        const granted =
          access === undefined || session === undefined
            ? undefined
            : access.grants.grantsOfUser(session.user.iri);
        // Handled here as well: a failure of the models leaves the grants unawaited.
        granted?.catch(() => undefined);
        const items = await deps.catalog.list();
        if (granted === undefined || session === undefined) {
          const response: ModelListResponse = {
            items: items.map((item) => toSummaryResponse(item, accessResponse(FULL_ACCESS))),
          };
          return response;
        }
        const roles = new Map((await granted).map((grant) => [grant.model, grant.role]));
        const administrator = isGrantAdministrator(session.user.level);
        const response: ModelListResponse = {
          items: items.flatMap((item) => {
            const role = roles.get(item.iri);
            if (role === undefined && !administrator) {
              return [];
            }
            return [
              toSummaryResponse(item, {
                role: role ?? null,
                manage: role === 'owner' || administrator,
              }),
            ];
          }),
        };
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
        'x-access': { model: 'reader' },
        summary: 'Export a stored model as an .archimate file, an Open Exchange file, or CSV',
        description:
          'Reads the model from HealthyData and writes it as Archi saves it; with ' +
          "format=exchange, as Archi's Export Model To Open Exchange File writes it, validated " +
          "against the XSDs of the format unless validate=false; with format=csv, as Archi's " +
          'Export Model to CSV writes its three files, in one zip. The file name is the imported ' +
          'file or the model name; an exchange file and the zip are named after the model.',
        tags: ['models'],
        params: ModelParams,
        querystring: ModelExportQuery,
        produces: ['application/octet-stream', 'application/xml', 'application/zip'],
        response: {
          200: ModelFileResponse,
          404: ErrorResponse,
          422: ModelExportErrorResponse,
          500: ErrorResponse,
          503: ErrorResponse,
        },
      },
    },
    async (request, reply) => {
      let file;
      const query = request.query;
      try {
        file = await deps.catalog.exportFile(
          request.params.modelId,
          query.format === 'csv'
            ? {
                format: 'csv',
                csv: {
                  delimiter: CSV_DELIMITERS[query.delimiter ?? 'comma'],
                  prefix: (query.prefix ?? '').trim(),
                  encoding: query.encoding ?? 'UTF-8',
                  stripNewlines: query.stripNewlines ?? false,
                  excelCompatible: query.excel ?? false,
                },
              }
            : query.format === 'exchange'
              ? {
                  format: 'exchange',
                  organizations: query.organizations ?? true,
                  validate: query.validate ?? true,
                  metadata: exportMetadata(query),
                  ...(query.language === undefined ? {} : { language: query.language }),
                }
              : {},
        );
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
        const body: ModelExportErrorResponse = {
          ...errorBody(request, statusCode, error.message, error.code),
          ...(error.issues.length > 0
            ? {
                issues: error.issues.map((issue) => ({
                  code: 'SchemaViolation',
                  message: issue.message,
                  ...(issue.line === undefined ? {} : { line: issue.line }),
                })),
              }
            : {}),
        };
        return reply.code(statusCode).send(body);
      }
      // The Open Exchange file holds the query's Dublin Core metadata and language beside the
      // model's content (BREACH, #252).
      if (
        query.format === 'exchange' &&
        (Object.keys(exportMetadata(query)).length > 0 || query.language !== undefined)
      ) {
        asItIs(reply);
      }
      // The web's nginx gzips this route's streams of bytes, the .archimate file of a model without
      // images (#264); one with images is an archive of the same type, compressed already. The CSV
      // zip needs no mark: nginx compresses no zip.
      if (file.compressed && file.contentType === 'application/octet-stream') {
        alreadyCompressed(reply);
      }
      return reply
        .code(200)
        .header('content-type', file.contentType)
        .header('content-disposition', attachment(file.fileName))
        .send(file.bytes);
    },
  );

  app.get(
    '/api/models/:modelId/validation',
    {
      schema: {
        'x-access': { model: 'reader' },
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
        // A validation writes no exchange file, so it never fails as an export does.
        const status = CATALOG_ERROR_STATUS[error.code];
        const statusCode = status === 422 ? 500 : status;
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
        'x-access': { signedIn: true },
        summary: 'Create a new model, empty or from a template',
        description:
          'Stores a new model as Archi creates one (EditorModelManager.createNewModel): the given ' +
          'name or "(new model)", the nine top-level folders, and one view, "Default View", with ' +
          'its provenance. With templateId, as New Model From Template creates one: the ' +
          'template\'s model with new IDs and the name "(new) <name>". There is no file, so the ' +
          'answer has no source.',
        tags: ['models'],
        body: ModelCreateRequest,
        response: {
          201: ModelImportResponse,
          400: ModelImportErrorResponse,
          404: ModelImportErrorResponse,
          409: ModelImportErrorResponse,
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
        const { name, templateId } = request.body;
        result = await deps.importer.createModel({
          ...(name === undefined ? {} : { name }),
          ...(templateId === undefined ? {} : { from: await deps.templates.newModel(templateId) }),
        });
      } catch (error: unknown) {
        if (error instanceof TemplateError) {
          const status = TEMPLATE_ERROR_STATUS[error.code];
          if (status === 500) {
            request.log.error({ err: error }, 'the template of a new model is not readable');
          }
          return reply.code(status).send(errorBody(request, status, error.message, error.code));
        }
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
        'x-access': { signedIn: true },
        summary: 'Import an .archimate file, an Open Exchange file, or a template as a new model',
        description:
          'The body is the file (`application/octet-stream`): an .archimate file as Archi saves ' +
          'it (XML or an archive with images), or an Open Group Exchange Format 3.1 file, ' +
          'recognised by its content or named by format. An .archimate file is opened as Archi ' +
          'opens it; an exchange file is validated against the XSDs of the format and read as ' +
          "Archi's Import Model From Open Exchange File reads it. An .architemplate file is " +
          "opened as Archi's New Model From Template opens a file: its model gets new IDs and " +
          'the name "(new) <name>". A model with problems of ' +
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
        result = await deps.importer.importFile(body, {
          ...(request.query.fileName === undefined ? {} : { fileName: request.query.fileName }),
          ...(request.query.format === undefined ? {} : { format: request.query.format }),
        });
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
