import type { AppInstance } from '../app-instance.ts';
import { ErrorResponse, errorBody } from '../errors.ts';
import { MetamodelResponse } from '../metamodel/contract.ts';
import { MetamodelError } from '../metamodel/installed-metamodel.ts';
import type { MetamodelService } from '../metamodel/service.ts';

export interface MetamodelRouteDependencies {
  readonly metamodel: MetamodelService;
}

/**
 * The installed metamodel. It is read from OneDB once and cached, so the route does no heavy
 * work per request; `503` means the metamodel is missing or does not fit this app-api.
 */
export function registerMetamodelRoute(app: AppInstance, deps: MetamodelRouteDependencies): void {
  app.get(
    '/api/metamodel',
    {
      schema: {
        summary: 'ArchiMate concept types, relationship rules, and viewpoints',
        tags: ['metamodel'],
        response: { 200: MetamodelResponse, 503: ErrorResponse },
      },
    },
    async (request, reply) => {
      const started = performance.now();
      try {
        const { contract } = await deps.metamodel.get();
        void reply.header(
          'server-timing',
          `metamodel;dur=${Math.round((performance.now() - started) * 10) / 10}`,
        );
        return contract;
      } catch (error: unknown) {
        request.log.error({ err: error }, 'metamodel unavailable');
        return reply
          .code(503)
          .send(
            errorBody(
              request,
              503,
              error instanceof Error ? error.message : 'The metamodel is unavailable',
              error instanceof MetamodelError ? error.code : 'MetamodelUnavailable',
            ),
          );
      }
    },
  );
}
