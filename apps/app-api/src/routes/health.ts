import { Type } from 'typebox';

import type { AppInstance } from '../app-instance.ts';
import type { HealthyDataClient } from '../healthydata/client.ts';
import type { MetamodelService } from '../metamodel/service.ts';

export const DependencyStatus = Type.Object({
  status: Type.Union([Type.Literal('up'), Type.Literal('down')]),
  durationMs: Type.Number(),
  detail: Type.Optional(Type.String()),
});

export const MetamodelStatus = Type.Object({
  status: Type.Union([
    Type.Literal('idle'),
    Type.Literal('loading'),
    Type.Literal('loaded'),
    Type.Literal('failed'),
  ]),
  durationMs: Type.Optional(Type.Number()),
  code: Type.Optional(Type.String()),
  detail: Type.Optional(Type.String()),
});

export const HealthResponse = Type.Object({
  status: Type.Union([Type.Literal('ok'), Type.Literal('degraded')], {
    description: 'ok when HealthyData is up and the installed metamodel is loaded.',
  }),
  service: Type.Literal('webarchi-app-api'),
  revision: Type.String(),
  dependencies: Type.Object({
    healthyData: DependencyStatus,
    metamodel: MetamodelStatus,
  }),
});

export interface HealthRouteDependencies {
  readonly revision: string;
  readonly healthyData: HealthyDataClient;
  readonly metamodel: Pick<MetamodelService, 'status'>;
}

/**
 * Liveness plus dependency status. Always answers 200 so a HealthyData outage does not
 * cascade into restarting the app-api; `status: degraded` signals the outage instead. The
 * metamodel status only reports the background load; it never starts one.
 */
export function registerHealthRoute(app: AppInstance, deps: HealthRouteDependencies): void {
  app.get(
    '/api/health',
    {
      schema: {
        'x-access': { public: true },
        summary: 'Service health and dependency status',
        tags: ['system'],
        response: { 200: HealthResponse },
      },
    },
    async (_request, reply) => {
      const healthyData = await deps.healthyData.probeHealth();
      const metamodel = deps.metamodel.status();
      void reply.header('server-timing', `healthydata;dur=${healthyData.durationMs}`);
      return {
        status: healthyData.status === 'up' && metamodel.status === 'loaded' ? 'ok' : 'degraded',
        service: 'webarchi-app-api',
        revision: deps.revision,
        dependencies: { healthyData, metamodel },
      } as const;
    },
  );
}
