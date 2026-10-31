import type { FastifyRequest } from 'fastify';
import { Type } from 'typebox';

import { isGrantAdministrator, type ModelAccess } from '../access/authorization.ts';
import type { GrantStore } from '../access/grants.ts';
import type { AppInstance } from '../app-instance.ts';
import { errorBody } from '../errors.ts';
import {
  SaveAsTemplateRequest,
  TemplateErrorResponse,
  TemplateFileResponse,
  TemplateImportQuery,
  TemplateListResponse,
  TemplateParams,
  TemplateSummary,
  TemplateUpdateRequest,
  ThumbnailParams,
} from '../models/template-contract.ts';
import {
  TemplateError,
  type TemplateErrorCode,
  type TemplateService,
} from '../models/templates.ts';
import { attachment } from './attachment.ts';

export interface TemplateRouteDependencies {
  readonly templates: TemplateService;
  /** The largest request body: a template file, or a model saved with its thumbnails. */
  readonly bodyLimit: number;
  /** The grants, for `access` per template (ADR-0016); without them every template is owned. */
  readonly access?: { readonly grants: Pick<GrantStore, 'grantsOfUser'> };
}

/** A template's summary in the contract's form, with the caller's standing on it. */
function withAccess<T extends { readonly thumbnails: readonly number[] }>(
  summary: T,
  standing: ModelAccess | undefined,
): T & { thumbnails: number[]; access: { owner: boolean; manage: boolean } } {
  const owner = standing === undefined ? true : standing.role === 'owner';
  return {
    ...summary,
    thumbnails: [...summary.thumbnails],
    access: { owner, manage: standing === undefined ? true : standing.manage },
  };
}

/** The HTTP status per reason, as the import's (development agreements §7). */
export const TEMPLATE_ERROR_STATUS: Readonly<
  Record<TemplateErrorCode, 400 | 404 | 409 | 413 | 500 | 503 | 507>
> = {
  TemplateNotFound: 404,
  ModelNotFound: 404,
  InvalidFile: 400,
  InvalidName: 400,
  InvalidThumbnail: 400,
  ModelCheckFailed: 400,
  InvalidValue: 400,
  ValidationFailed: 400,
  ImageTooLarge: 413,
  ModelAboveCapacity: 413,
  RequestTooLarge: 413,
  ConflictingChange: 409,
  StoredModelInvalid: 500,
  StorageRejected: 500,
  DatasetFull: 507,
  ValidationTimeout: 503,
  StorageUnavailable: 503,
  WritesDisabled: 503,
};

const ERRORS = {
  400: TemplateErrorResponse,
  404: TemplateErrorResponse,
  409: TemplateErrorResponse,
  413: TemplateErrorResponse,
  500: TemplateErrorResponse,
  503: TemplateErrorResponse,
  507: TemplateErrorResponse,
};

function base64Bytes(text: string): Uint8Array {
  return new Uint8Array(Buffer.from(text, 'base64'));
}

/** The status and body of a refused template request, in the error shape of the app-api. */
function failure(
  request: FastifyRequest,
  error: unknown,
): { status: (typeof TEMPLATE_ERROR_STATUS)[TemplateErrorCode]; body: TemplateErrorResponse } {
  if (!(error instanceof TemplateError)) {
    throw error;
  }
  const status = TEMPLATE_ERROR_STATUS[error.code];
  if (status === 500) {
    request.log.error({ err: error }, 'template not readable or refused by HealthyData');
  }
  return {
    status,
    body: {
      ...errorBody(request, status, error.message, error.code),
      ...(error.issues.length > 0 ? { issues: [...error.issues] } : {}),
      ...(error.violations.length > 0 ? { violations: [...error.violations] } : {}),
    },
  };
}

export function registerTemplateRoutes(app: AppInstance, deps: TemplateRouteDependencies): void {
  app.get(
    '/api/templates',
    {
      schema: {
        'x-access': { signedIn: true },
        summary: 'The stored templates',
        description:
          "The templates for new models, as Archi's New Model From Template lists them, with the " +
          'numbers of their thumbnails. Only reads.',
        tags: ['templates'],
        response: { 200: TemplateListResponse, ...ERRORS },
      },
    },
    async (request, reply) => {
      try {
        const items = await deps.templates.list();
        const session = request.session;
        if (deps.access === undefined || session === undefined) {
          const response: TemplateListResponse = {
            items: items.map((item) => withAccess(item, undefined)),
          };
          return response;
        }
        const owned = new Set(
          (await deps.access.grants.grantsOfUser(session.user.iri))
            .filter((grant) => grant.role === 'owner')
            .map((grant) => grant.model),
        );
        const administrator = isGrantAdministrator(session.user.level);
        const response: TemplateListResponse = {
          items: items.map((item) => {
            const owner = owned.has(item.iri);
            return withAccess(item, {
              role: owner ? 'owner' : undefined,
              manage: owner || administrator,
            });
          }),
        };
        return response;
      } catch (error: unknown) {
        const { status, body } = failure(request, error);
        return reply.code(status).send(body);
      }
    },
  );

  app.get(
    '/api/templates/:templateId',
    {
      schema: {
        'x-access': { template: 'reader' },
        summary: 'A stored template',
        tags: ['templates'],
        params: TemplateParams,
        response: { 200: TemplateSummary, ...ERRORS },
      },
    },
    async (request, reply) => {
      try {
        const summary = await deps.templates.get(request.params.templateId);
        return withAccess(summary, request.modelAccess);
      } catch (error: unknown) {
        const { status, body } = failure(request, error);
        return reply.code(status).send(body);
      }
    },
  );

  app.get(
    '/api/templates/:templateId/thumbnails/:number',
    {
      schema: {
        'x-access': { template: 'reader' },
        summary: 'A thumbnail of a template',
        description:
          'The PNG of a thumbnail as it was stored: the web draws them at most 512 pixels wide ' +
          'and high, as Archi does; a thumbnail of an added .architemplate file is taken as it ' +
          'is, as Archi takes it.',
        tags: ['templates'],
        params: ThumbnailParams,
        produces: ['image/png'],
        response: { 200: TemplateFileResponse, ...ERRORS },
      },
    },
    async (request, reply) => {
      let bytes: Uint8Array;
      try {
        bytes = await deps.templates.thumbnail(request.params.templateId, request.params.number);
      } catch (error: unknown) {
        const { status, body } = failure(request, error);
        return reply.code(status).send(body);
      }
      return reply
        .code(200)
        .header('content-type', 'image/png')
        .header('cache-control', 'no-cache')
        .send(bytes);
    },
  );

  app.get(
    '/api/templates/:templateId/export',
    {
      schema: {
        'x-access': { template: 'owner' },
        summary: 'Download a template as an .architemplate file',
        description:
          'The file as Archi saves a template: the manifest, the thumbnails, and the model as ' +
          'it saves it. Only reads.',
        tags: ['templates'],
        params: TemplateParams,
        produces: ['application/octet-stream'],
        response: { 200: TemplateFileResponse, ...ERRORS },
      },
    },
    async (request, reply) => {
      let file;
      try {
        file = await deps.templates.exportFile(request.params.templateId);
      } catch (error: unknown) {
        const { status, body } = failure(request, error);
        return reply.code(status).send(body);
      }
      return reply
        .code(200)
        .header('content-type', 'application/octet-stream')
        .header('content-disposition', attachment(file.fileName))
        .send(file.bytes);
    },
  );

  app.post(
    '/api/templates',
    {
      bodyLimit: deps.bodyLimit,
      schema: {
        'x-access': { model: 'owner', from: 'body.modelId' },
        summary: 'Save a model as a template',
        description:
          "Archi's Save As Template: the model is read as the export reads it, copied with new " +
          "IDs, checked with Archi's model checker, and stored as a template with its name, " +
          'description, and the thumbnails that the web rendered; with thumbnails, the key ' +
          'thumbnail is Thumbnails/1.png, as in Archi.',
        tags: ['templates'],
        body: SaveAsTemplateRequest,
        response: { 201: TemplateSummary, ...ERRORS },
      },
    },
    async (request, reply) => {
      let summary;
      try {
        summary = await deps.templates.saveModel({
          modelId: request.body.modelId,
          name: request.body.name,
          description: request.body.description ?? '',
          thumbnails: (request.body.thumbnails ?? []).map(({ number, png }) => ({
            number,
            bytes: base64Bytes(png),
          })),
        });
      } catch (error: unknown) {
        const { status, body } = failure(request, error);
        return reply.code(status).send(body);
      }
      request.log.info({ templateId: summary.id }, 'template saved');
      // The creator is the template's owner (decision 5.16).
      return reply
        .code(201)
        .header('location', `/api/templates/${summary.id}`)
        .send(withAccess(summary, { role: 'owner', manage: true }));
    },
  );

  app.post(
    '/api/templates/import',
    {
      bodyLimit: deps.bodyLimit,
      schema: {
        'x-access': { signedIn: true },
        summary: 'Add a template from an .architemplate file',
        description:
          "The body is the file (`application/octet-stream`), as Archi's template manager adds " +
          'one: its manifest, its thumbnails, and its model, which is opened as Archi opens ' +
          "a .archimate file and refused with problems of Archi's model checker.",
        tags: ['templates'],
        consumes: ['application/octet-stream'],
        querystring: TemplateImportQuery,
        response: { 201: TemplateSummary, 415: TemplateErrorResponse, ...ERRORS },
      },
    },
    async (request, reply) => {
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
      let summary;
      try {
        summary = await deps.templates.importFile(
          body,
          request.query.fileName === undefined ? {} : { fileName: request.query.fileName },
        );
      } catch (error: unknown) {
        const { status, body } = failure(request, error);
        return reply.code(status).send(body);
      }
      request.log.info({ templateId: summary.id }, 'template added');
      return reply
        .code(201)
        .header('location', `/api/templates/${summary.id}`)
        .send(withAccess(summary, { role: 'owner', manage: true }));
    },
  );

  app.patch(
    '/api/templates/:templateId',
    {
      schema: {
        'x-access': { template: 'owner' },
        summary: 'Change the name or the description of a template',
        description: "As Archi's template manager changes them.",
        tags: ['templates'],
        params: TemplateParams,
        body: TemplateUpdateRequest,
        response: { 200: TemplateSummary, ...ERRORS },
      },
    },
    async (request, reply) => {
      try {
        const summary = await deps.templates.update(request.params.templateId, {
          ...(request.body.name === undefined ? {} : { name: request.body.name }),
          ...(request.body.description === undefined
            ? {}
            : { description: request.body.description }),
        });
        return withAccess(summary, request.modelAccess);
      } catch (error: unknown) {
        const { status, body } = failure(request, error);
        return reply.code(status).send(body);
      }
    },
  );

  app.delete(
    '/api/templates/:templateId',
    {
      schema: {
        'x-access': { template: 'owner' },
        summary: 'Delete a template',
        description: "As Archi's template manager removes one, in one transaction, without undo.",
        tags: ['templates'],
        params: TemplateParams,
        response: { 204: Type.Null({ description: 'The template is deleted.' }), ...ERRORS },
      },
    },
    async (request, reply) => {
      try {
        await deps.templates.delete(request.params.templateId);
      } catch (error: unknown) {
        const { status, body } = failure(request, error);
        return reply.code(status).send(body);
      }
      request.log.info({ templateId: request.params.templateId }, 'template deleted');
      return reply.code(204).send(null);
    },
  );
}
