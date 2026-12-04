import type { AppInstance } from '../app-instance.ts';
import { ErrorResponse, METAMODEL_UNAVAILABLE_MESSAGE, sendFailure } from '../errors.ts';
import { MetamodelResponse } from '../metamodel/contract.ts';
import type { MetamodelService } from '../metamodel/service.ts';

export interface MetamodelRouteDependencies {
  readonly metamodel: Pick<MetamodelService, 'current' | 'status'>;
}

/**
 * The installed metamodel from the cache that the app-api loads in the background after start.
 * The route never loads it itself (GET routes do no heavy work): while the metamodel is not
 * loaded it answers `503` with `MetamodelLoading`, or with the reason of the last failed load
 * (`MetamodelNotInstalled`, `MetamodelMismatch`, `MetamodelUnavailable`). The message of the first
 * two is the app-api's own. A load that failed otherwise failed at HealthyData, whose answer or
 * network error stays in the log, where every failed load is written (#308).
 */
export function registerMetamodelRoute(app: AppInstance, deps: MetamodelRouteDependencies): void {
  app.get(
    '/api/metamodel',
    {
      schema: {
        'x-access': { signedIn: true },
        summary: 'ArchiMate concept types, relationship rules, and viewpoints',
        tags: ['metamodel'],
        response: { 200: MetamodelResponse, 503: ErrorResponse },
      },
    },
    async (request, reply) => {
      const installed = deps.metamodel.current();
      if (installed !== undefined) {
        return installed.contract;
      }
      const status = deps.metamodel.status();
      const failed = status.status === 'failed';
      const code = failed ? (status.code ?? 'MetamodelUnavailable') : 'MetamodelLoading';
      void reply.header('retry-after', '5');
      return sendFailure(request, reply, {
        statusCode: 503,
        code,
        message: !failed
          ? 'The metamodel is still loading'
          : code === 'MetamodelUnavailable' || status.detail === undefined
            ? METAMODEL_UNAVAILABLE_MESSAGE
            : status.detail,
      });
    },
  );
}
