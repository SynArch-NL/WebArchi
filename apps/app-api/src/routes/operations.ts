// The operations route (ADR-0014): every edit of a stored model, as one operation of a closed
// union, applied as one transaction or validated in a dry run. The route reports its HealthyData
// calls through `Server-Timing` (app.ts).

import { Type } from 'typebox';

import type { AppInstance } from '../app-instance.ts';
import { errorBody } from '../errors.ts';
import {
  OperationErrorResponse,
  OperationRequest,
  OperationResult,
} from '../models/operations-contract.ts';
import { OperationError, type ModelEditor, type OperationErrorCode } from '../models/operations.ts';
import { ModelParams } from '../models/read-contract.ts';

export interface OperationRouteDependencies {
  readonly editor: ModelEditor;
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
        const status = OPERATION_ERROR_STATUS[error.code];
        return reply.code(status).send({
          ...errorBody(request, status, error.message, error.code),
          ...(error.violations.length > 0 ? { violations: [...error.violations] } : {}),
        });
      }
      request.log.info({ modelId: request.params.modelId }, 'model deleted');
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/api/models/:modelId/operations',
    {
      bodyLimit: deps.bodyLimit,
      schema: {
        summary: 'Edit a model',
        description:
          'Applies one operation to the model in one transaction, or only validates it with ' +
          '`dryRun` (ADR-0014). The operation names the version of its target that the client ' +
          'read; when the stored object has another, the answer is 409 ConflictingChange and ' +
          'nothing changes. The answer carries the new versions and the inverse operation, which ' +
          'undoes it. The last change of the model records who, when, and which operation.',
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
      try {
        return await deps.editor.apply(request.params.modelId, request.body);
      } catch (error: unknown) {
        if (!(error instanceof OperationError)) {
          throw error;
        }
        const status = OPERATION_ERROR_STATUS[error.code];
        return reply.code(status).send({
          ...errorBody(request, status, error.message, error.code),
          ...(error.conflicts.length > 0 ? { conflicts: [...error.conflicts] } : {}),
          ...(error.violations.length > 0 ? { violations: [...error.violations] } : {}),
        });
      }
    },
  );
}
