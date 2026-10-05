import { Type } from 'typebox';

import type { AppInstance } from '../app-instance.ts';
import type { HealthyDataClient } from '../healthydata/client.ts';

export const DependencyStatus = Type.Object({
  status: Type.Union([Type.Literal('up'), Type.Literal('down')]),
  durationMs: Type.Number(),
  detail: Type.Optional(Type.String()),
});

export const HealthResponse = Type.Object({
  status: Type.Union([Type.Literal('ok'), Type.Literal('degraded')]),
  service: Type.Literal('webarchi-app-api'),
  revision: Type.String(),
  dependencies: Type.Object({
    healthyData: DependencyStatus,
  }),
});

export interface HealthRouteDependencies {
  readonly revision: string;
  readonly healthyData: HealthyDataClient;
}

/**
 * Liveness plus dependency status. Always answers 200 so a HealthyData outage does not
 * cascade into restarting the app-api; `status: degraded` signals the outage instead.
 */
export function registerHealthRoute(app: AppInstance, deps: HealthRouteDependencies): void {
  app.get(
    '/api/health',
    {
      schema: {
        summary: 'Service health and dependency status',
        tags: ['system'],
        response: { 200: HealthResponse },
      },
    },
    async (_request, reply) => {
      const healthyData = await deps.healthyData.probeHealth();
      void reply.header('server-timing', `healthydata;dur=${healthyData.durationMs}`);
      return {
        status: healthyData.status === 'up' ? 'ok' : 'degraded',
        service: 'webarchi-app-api',
        revision: deps.revision,
        dependencies: { healthyData },
      } as const;
    },
  );
}
