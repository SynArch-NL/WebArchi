// The operations route (ADR-0014): every edit of a stored model, as one operation of a closed
// union, applied as one transaction or validated in a dry run. The route reports its HealthyData
// calls through `Server-Timing` (app.ts).

import { MAX_OBJECT_DEPTH, MAX_XML_DEPTH } from '@webarchi/archimate-io';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { Type, type Static } from 'typebox';

import type { Session } from '../access/authentication.ts';
import { sessionOf } from '../access/route-guards.ts';
import type { AppInstance } from '../app-instance.ts';
import { sendDomainError } from '../errors.ts';
import { base64Text } from '../models/base64.ts';
import { OperationError, type OperationErrorCode } from '../models/editor/errors.ts';
import {
  OperationErrorResponse,
  OperationRequest,
  OperationResult,
} from '../models/operations-contract.ts';
import type { ModelEditor, OperationCaller } from '../models/operations.ts';
import { ModelParams } from '../models/read-contract.ts';
import { fileBody } from './file-body.ts';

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

export interface OperationRouteDependencies {
  readonly editor: ModelEditor;
  /**
   * Whether the user of a session may copy from a model: a paste names the model it copies from in
   * its body, beside the route's model, which the authorization checked (#289).
   */
  readonly mayCopyFrom: (session: Session, modelId: string) => Promise<boolean>;
  /** The largest request body: a restore carries every object that a delete took along. */
  readonly bodyLimit: number;
}

/**
 * The HTTP status per reason (development agreements §7, ADR-0014): 400 for an operation that
 * breaks a rule, 404 for a missing model or object, 409 for a changed version, 413 and 507 for a
 * change that does not fit, 503 when HealthyData cannot do it or the layout of a generated view
 * did not finish within its time, its memory, or its stack, or was not begun in time, and 500 when
 * HealthyData refuses what the app-api sent.
 */
export const OPERATION_ERROR_STATUS: Readonly<
  Record<OperationErrorCode, 400 | 404 | 409 | 413 | 500 | 503 | 507>
> = {
  ModelNotFound: 404,
  ObjectNotFound: 404,
  FixedFolder: 400,
  InvalidText: 400,
  InvalidObject: 400,
  WrongFolder: 400,
  UnknownType: 400,
  InvalidIndex: 400,
  IntoOwnSubtree: 400,
  NestingTooDeep: 400,
  WrongContainer: 400,
  InvalidRelationship: 400,
  InvalidConnection: 400,
  NotApplicable: 400,
  UnknownViewpoint: 400,
  LayoutTimeout: 503,
  LayoutOutOfMemory: 503,
  LayoutTooDeep: 503,
  LayoutBusy: 503,
  InvalidFormat: 400,
  UnsupportedImage: 400,
  ImageInUse: 400,
  InvalidName: 400,
  ProfileInUse: 400,
  InvalidFile: 400,
  FileReadTimeout: 503,
  FileReadOutOfMemory: 503,
  FileReadBusy: 503,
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

/** Answers a refused or failed operation, with what the refusal names (ADR-0014). */
function operationFailure(
  request: FastifyRequest,
  reply: FastifyReply,
  error: OperationError,
): FastifyReply {
  return sendDomainError(request, reply, error, OPERATION_ERROR_STATUS, {
    ...(error.conflicts.length > 0 ? { conflicts: [...error.conflicts] } : {}),
    ...(error.violations.length > 0 ? { violations: [...error.violations] } : {}),
    ...(error.issues.length > 0 ? { issues: [...error.issues] } : {}),
  });
}

export function registerOperationRoutes(app: AppInstance, deps: OperationRouteDependencies): void {
  /** What the caller may do beyond the route's model; fails for a request without a session (#316). */
  const callerOf = (request: FastifyRequest): OperationCaller => {
    const session = sessionOf(request);
    return { mayCopyFrom: (modelId) => deps.mayCopyFrom(session, modelId) };
  };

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
        return sendDomainError(request, reply, error, OPERATION_ERROR_STATUS, {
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
      const caller = callerOf(request);
      const body = await fileBody(request, reply);
      if (body === undefined) {
        return reply;
      }
      const updateAll = request.query.updateAll ?? false;
      let result: Static<typeof OperationResult>;
      try {
        result = await deps.editor.apply(
          request.params.modelId,
          {
            operation: {
              type: 'importModel',
              file: base64Text(body),
              update: (request.query.update ?? false) || updateAll,
              updateAll,
            },
            dryRun: request.query.dryRun ?? false,
          },
          caller,
        );
      } catch (error: unknown) {
        if (!(error instanceof OperationError)) {
          throw error;
        }
        return operationFailure(request, reply, error);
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
          'paste copies the images of another model only for a caller who may copy from that ' +
          'model (the role of the snapshot route on it); see the paste operation. An operation ' +
          `that would leave an object of the model deeper than ${String(MAX_OBJECT_DEPTH)} levels ` +
          'in its model file, where it and its parts could not fit within the ' +
          `${String(MAX_XML_DEPTH)} levels that a model file or an Open Exchange file may nest, ` +
          'is 400 NestingTooDeep and changes nothing.',
        tags: ['models'],
        params: ModelParams,
        body: OperationRequest,
        response: {
          200: OperationResult,
          400: OperationErrorResponse,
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
      const caller = callerOf(request);
      let result: Static<typeof OperationResult>;
      try {
        result = await deps.editor.apply(request.params.modelId, request.body, caller);
      } catch (error: unknown) {
        if (!(error instanceof OperationError)) {
          throw error;
        }
        return operationFailure(request, reply, error);
      }
      return sendResult(reply, result);
    },
  );
}
