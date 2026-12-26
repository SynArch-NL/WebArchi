import type { FastifyReply, FastifyRequest } from 'fastify';
import { Type } from 'typebox';

import { isGrantAdministrator, type ModelAccess } from '../access/authorization.ts';
import type { GrantStore } from '../access/grants.ts';
import { modelAccessOf, sessionOf } from '../access/route-guards.ts';
import type { AppInstance } from '../app-instance.ts';
import { sendDomainError } from '../errors.ts';
import { base64Bytes } from '../models/base64.ts';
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
import { fileBody } from './file-body.ts';

export interface TemplateRouteDependencies {
  readonly templates: TemplateService;
  /** The largest request body: a template file, or a model saved with its thumbnails. */
  readonly bodyLimit: number;
  /** The grants, for `access` per template (ADR-0016). */
  readonly grants: Pick<GrantStore, 'grantsOfUser'>;
}

/** A template's summary in the contract's form, with the caller's standing on it. */
function withAccess<T extends { readonly thumbnails: readonly number[] }>(
  summary: T,
  standing: ModelAccess,
): T & { thumbnails: number[]; access: { owner: boolean; manage: boolean } } {
  return {
    ...summary,
    thumbnails: [...summary.thumbnails],
    access: { owner: standing.role === 'owner', manage: standing.manage },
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
  InvalidText: 400,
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
  FileReadTimeout: 503,
  FileReadOutOfMemory: 503,
  FileReadBusy: 503,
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

/** The bytes of a thumbnail of a request; one that is not base64 is refused as one that is no PNG. */
function thumbnailBytes({ number, png }: { readonly number: number; readonly png: string }) {
  const bytes = base64Bytes(png);
  if (bytes === undefined) {
    throw new TemplateError('InvalidThumbnail', `The thumbnail ${String(number)} is not base64`);
  }
  return { number, bytes };
}

/** Answers a refused or failed template request; rethrows what is no error of the templates. */
function failure(request: FastifyRequest, reply: FastifyReply, error: unknown): FastifyReply {
  if (!(error instanceof TemplateError)) {
    throw error;
  }
  const refusal: Pick<TemplateErrorResponse, 'issues' | 'violations'> = {
    ...(error.issues.length > 0 ? { issues: [...error.issues] } : {}),
    ...(error.violations.length > 0 ? { violations: [...error.violations] } : {}),
  };
  return sendDomainError(request, reply, error, TEMPLATE_ERROR_STATUS, refusal);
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
      const { user } = sessionOf(request);
      try {
        const items = await deps.templates.list();
        const owned = new Set(
          (await deps.grants.grantsOfUser(user.iri))
            .filter((grant) => grant.role === 'owner')
            .map((grant) => grant.model),
        );
        const administrator = isGrantAdministrator(user.level);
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
        return failure(request, reply, error);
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
      const access = modelAccessOf(request);
      try {
        const summary = await deps.templates.get(request.params.templateId);
        return withAccess(summary, access);
      } catch (error: unknown) {
        return failure(request, reply, error);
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
        return failure(request, reply, error);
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
        'x-access': { template: 'reader' },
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
        return failure(request, reply, error);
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
          'thumbnail is Thumbnails/1.png, as in Archi. A model with a text that an .archimate ' +
          'file cannot hold, which an earlier version could store, is refused (400 InvalidText, ' +
          'naming the object by its ID in the model and the field).',
        tags: ['templates'],
        body: SaveAsTemplateRequest,
        response: { 201: TemplateSummary, ...ERRORS },
      },
    },
    async (request, reply) => {
      // The template gets the caller as its owner, so none is made without one (#316).
      sessionOf(request);
      let summary;
      try {
        summary = await deps.templates.saveModel({
          modelId: request.body.modelId,
          name: request.body.name,
          description: request.body.description ?? '',
          thumbnails: (request.body.thumbnails ?? []).map(thumbnailBytes),
        });
      } catch (error: unknown) {
        return failure(request, reply, error);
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
          "a .archimate file and refused with problems of Archi's model checker, or with a " +
          'text that an .archimate file cannot hold (400 InvalidText, naming the object and ' +
          'the field).',
        tags: ['templates'],
        consumes: ['application/octet-stream'],
        querystring: TemplateImportQuery,
        response: { 201: TemplateSummary, 415: TemplateErrorResponse, ...ERRORS },
      },
    },
    async (request, reply) => {
      // As for a model saved as a template: its owner is the caller.
      sessionOf(request);
      const body = await fileBody(request, reply);
      if (body === undefined) {
        return reply;
      }
      let summary;
      try {
        summary = await deps.templates.importFile(
          body,
          request.query.fileName === undefined ? {} : { fileName: request.query.fileName },
        );
      } catch (error: unknown) {
        return failure(request, reply, error);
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
      const access = modelAccessOf(request);
      try {
        const summary = await deps.templates.update(request.params.templateId, {
          ...(request.body.name === undefined ? {} : { name: request.body.name }),
          ...(request.body.description === undefined
            ? {}
            : { description: request.body.description }),
        });
        return withAccess(summary, access);
      } catch (error: unknown) {
        return failure(request, reply, error);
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
        return failure(request, reply, error);
      }
      request.log.info({ templateId: request.params.templateId }, 'template deleted');
      return reply.code(204).send(null);
    },
  );
}
