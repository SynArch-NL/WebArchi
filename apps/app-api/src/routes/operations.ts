// The operations route (ADR-0014): every edit of a stored model, as one operation of a closed
// union, applied as one transaction or validated in a dry run. The route reports its HealthyData
// calls through `Server-Timing` (app.ts).

import type { FastifyReply, FastifyRequest } from 'fastify';
import { Type, type Static } from 'typebox';

import type { AppInstance } from '../app-instance.ts';
import { COPY_SOURCE_ROLE } from '../access/requirement.ts';
import { errorBody } from '../errors.ts';
import {
  OperationErrorResponse,
  OperationRequest,
  OperationResult,
} from '../models/operations-contract.ts';
import {
  OperationError,
  type ModelEditor,
  type OperationCaller,
  type OperationErrorCode,
} from '../models/operations.ts';
import { ModelParams } from '../models/read-contract.ts';

/** The options of an import into a model, as Archi's import dialog has them. */
export const ModelIntoImportQuery = Type.Object({
  update: Type.Optional(
    Type.Boolean({ default: false, description: '"Update existing objects and folders".' }),
  ),
  updateAll: Type.Optional(
    Type.Boolean({
      default: false,
      description: '"Update model information and top-level folders"; it implies update.',
    }),
  ),
  dryRun: Type.Optional(
    Type.Boolean({ default: false, description: 'Give the status log without writing.' }),
  ),
});

/**
 * Sends the result of an applied operation as JSON that `JSON.stringify` writes, past the
 * serializer of the response schema (#76, #112). That serializer, fast-json-stringify, picks the
 * branch of the inverse operation's union, and of the unions inside it, by validating the value with
 * ajv, which compiles each of those validators at its first use: about half a second of the first
 * edit after the app-api started, and a validation of every inverse after it, whatever its size.
 * The result is the editor's own value of the contract's type. The tests hold every answer to the
 * contract with no property beyond it (`expectExactResult`), as the schema's serializer left out
 * what the schema does not name; a property that a client adds to its own operation may come back
 * to that client in the inverse. The schema still describes the answer.
 */
function sendResult(reply: FastifyReply, result: Static<typeof OperationResult>): FastifyReply {
  return reply
    .type('application/json; charset=utf-8')
    .serializer((payload) => JSON.stringify(payload))
    .send(result);
}

/**
 * Answers a refused operation in the error shape, with its details; a `Forbidden` names the role
 * that the copy needs, as the authorization's own 403 names what a route needs.
 */
function sendRefusal(
  request: FastifyRequest,
  reply: FastifyReply,
  error: OperationError,
): FastifyReply {
  const status = OPERATION_ERROR_STATUS[error.code];
  return reply.code(status).send({
    ...errorBody(request, status, error.message, error.code),
    ...(error.code === 'Forbidden' ? { required: { role: COPY_SOURCE_ROLE } } : {}),
    ...(error.conflicts.length > 0 ? { conflicts: [...error.conflicts] } : {}),
    ...(error.violations.length > 0 ? { violations: [...error.violations] } : {}),
    ...(error.issues.length > 0 ? { issues: [...error.issues] } : {}),
  });
}

export interface OperationRouteDependencies {
  readonly editor: ModelEditor;
  /**
   * What the request's caller may do beyond the route's model, which the authorization checked:
   * a paste names the model it copies from in its body (#289).
   */
  readonly callerOf: (request: FastifyRequest) => OperationCaller;
  /** The largest request body: a restore carries every object that a delete took along. */
  readonly bodyLimit: number;
}

/**
 * The HTTP status per reason (development agreements §7, ADR-0014): 400 for an operation that
 * breaks a rule, 404 for a missing model or object, 409 for a changed version, 413 and 507 for a
 * change that does not fit, 503 when HealthyData cannot do it, and 500 when it refuses what the
 * app-api sent.
 */
export const OPERATION_ERROR_STATUS: Readonly<
  Record<OperationErrorCode, 400 | 403 | 404 | 409 | 413 | 500 | 503 | 507>
> = {
  Forbidden: 403,
  ModelNotFound: 404,
  ObjectNotFound: 404,
  FixedFolder: 400,
  InvalidText: 400,
  InvalidObject: 400,
  WrongFolder: 400,
  UnknownType: 400,
  InvalidIndex: 400,
  IntoOwnSubtree: 400,
  WrongContainer: 400,
  InvalidRelationship: 400,
  InvalidConnection: 400,
  NotApplicable: 400,
  UnknownViewpoint: 400,
  InvalidFormat: 400,
  UnsupportedImage: 400,
  ImageInUse: 400,
  InvalidName: 400,
  ProfileInUse: 400,
  InvalidFile: 400,
  ImportConflict: 400,
  ModelCheckFailed: 400,
  ImageTooLarge: 413,
  MetamodelUnavailable: 503,
  ObjectExists: 409,
  ValidationFailed: 400,
  ConflictingChange: 409,
  ModelAboveCapacity: 413,
  RequestTooLarge: 413,
  StorageRejected: 500,
  StoredModelInvalid: 500,
  DatasetFull: 507,
  ValidationTimeout: 503,
  StorageUnavailable: 503,
  WritesDisabled: 503,
};

export function registerOperationRoutes(app: AppInstance, deps: OperationRouteDependencies): void {
  app.delete(
    '/api/models/:modelId',
    {
      schema: {
        'x-access': { model: 'owner' },
        summary: 'Delete a model',
        description:
          'Deletes the model with everything it holds, in one transaction. There is no inverse: ' +
          'Archi closes a model without undo.',
        tags: ['models'],
        params: ModelParams,
        response: {
          204: Type.Null({ description: 'The model is deleted.' }),
          400: OperationErrorResponse,
          403: OperationErrorResponse,
          404: OperationErrorResponse,
          409: OperationErrorResponse,
          413: OperationErrorResponse,
          500: OperationErrorResponse,
          503: OperationErrorResponse,
          507: OperationErrorResponse,
        },
      },
    },
    async (request, reply) => {
      try {
        await deps.editor.deleteModel(request.params.modelId);
      } catch (error: unknown) {
        if (!(error instanceof OperationError)) {
          throw error;
        }
        const status = OPERATION_ERROR_STATUS[error.code];
        return reply.code(status).send({
          ...errorBody(request, status, error.message, error.code),
          ...(error.violations.length > 0 ? { violations: [...error.violations] } : {}),
          ...(error.issues.length > 0 ? { issues: [...error.issues] } : {}),
        });
      }
      request.log.info({ modelId: request.params.modelId }, 'model deleted');
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/api/models/:modelId/import',
    {
      bodyLimit: deps.bodyLimit,
      schema: {
        'x-access': { model: 'editor' },
        summary: 'Import another model into this model',
        description:
          'The body is an .archimate file (`application/octet-stream`). Applies the operation ' +
          "importModel with it: Archi's Import ▸ Another Model Into Selected Model, with " +
          '"Update existing objects and folders" (update) and "Update model information and ' +
          'top-level folders" (updateAll). Answers as the operations route does, with the status ' +
          'log; dryRun gives the log without writing.',
        tags: ['models'],
        params: ModelParams,
        querystring: ModelIntoImportQuery,
        consumes: ['application/octet-stream'],
        response: {
          200: OperationResult,
          400: OperationErrorResponse,
          403: OperationErrorResponse,
          404: OperationErrorResponse,
          409: OperationErrorResponse,
          413: OperationErrorResponse,
          415: OperationErrorResponse,
          500: OperationErrorResponse,
          503: OperationErrorResponse,
          507: OperationErrorResponse,
        },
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
      const updateAll = request.query.updateAll ?? false;
      let result: Static<typeof OperationResult>;
      try {
        result = await deps.editor.apply(
          request.params.modelId,
          {
            operation: {
              type: 'importModel',
              file: Buffer.from(body).toString('base64'),
              update: (request.query.update ?? false) || updateAll,
              updateAll,
            },
            dryRun: request.query.dryRun ?? false,
          },
          deps.callerOf(request),
        );
      } catch (error: unknown) {
        if (!(error instanceof OperationError)) {
          throw error;
        }
        return sendRefusal(request, reply, error);
      }
      request.log.info(
        { modelId: request.params.modelId, changed: result.changed, dryRun: result.dryRun },
        'model imported into a model',
      );
      return sendResult(reply, result);
    },
  );

  app.post(
    '/api/models/:modelId/operations',
    {
      bodyLimit: deps.bodyLimit,
      schema: {
        'x-access': { model: 'editor' },
        summary: 'Edit a model',
        description:
          'Applies one operation to the model in one transaction, or only validates it with ' +
          '`dryRun` (ADR-0014). The operation names the version of its target that the client ' +
          'read; when the stored object has another, the answer is 409 ConflictingChange and ' +
          'nothing changes. The answer carries the new versions and the inverse operation, which ' +
          'undoes it. The last change of the model records who, when, and which operation. A ' +
          'paste whose snapshot names another model needs the role of a copy on that model ' +
          'too (the role of the snapshot route), and answers 403 Forbidden without it, whether ' +
          'that model is stored or not.',
        tags: ['models'],
        params: ModelParams,
        body: OperationRequest,
        response: {
          200: OperationResult,
          400: OperationErrorResponse,
          403: OperationErrorResponse,
          404: OperationErrorResponse,
          409: OperationErrorResponse,
          413: OperationErrorResponse,
          500: OperationErrorResponse,
          503: OperationErrorResponse,
          507: OperationErrorResponse,
        },
      },
    },
    async (request, reply) => {
      let result: Static<typeof OperationResult>;
      try {
        result = await deps.editor.apply(
          request.params.modelId,
          request.body,
          deps.callerOf(request),
        );
      } catch (error: unknown) {
        if (!(error instanceof OperationError)) {
          throw error;
        }
        return sendRefusal(request, reply, error);
      }
      return sendResult(reply, result);
    },
  );
}
