import { Type } from 'typebox';

import type { AppInstance } from '../app-instance.ts';
import type { HealthyDataClient } from '../healthydata/client.ts';
import type { MetamodelService } from '../metamodel/service.ts';

export const DependencyStatus = Type.Object({
  status: Type.Union([Type.Literal('up'), Type.Literal('down')]),
  durationMs: Type.Number(),
});

export const MetamodelStatus = Type.Object({
  status: Type.Union([
    Type.Literal('idle'),
    Type.Literal('loading'),
    Type.Literal('loaded'),
    Type.Literal('failed'),
  ]),
  durationMs: Type.Optional(Type.Number()),
  code: Type.Optional(
    Type.String({
      description:
        'The reason of a failed load: MetamodelNotInstalled, MetamodelMismatch, or ' +
        'MetamodelUnavailable.',
    }),
  ),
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
 *
 * The route is public, so its answer says how each dependency stands and no more (#308,
 * ADR-0015): `up` or `down` with the time of the probe, and the state of the metamodel with the
 * reason code of a failed load. Why HealthyData is down or the load failed, which names the
 * route and the status of the app-api's call, the network error with its host and address, or
 * the file of the client certificate, is for the installation's administrator: the route writes
 * it to the log, one line for every answer that reports HealthyData down or the load failed.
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
    async (request, reply) => {
      const healthyData = await deps.healthyData.probeHealth();
      const metamodel = deps.metamodel.status();
      void reply.header('server-timing', `healthydata;dur=${healthyData.durationMs}`);
      if (healthyData.status === 'down' || metamodel.status === 'failed') {
        request.log.warn(
          {
            healthyData: { status: healthyData.status, detail: healthyData.detail },
            metamodel: { status: metamodel.status, code: metamodel.code, detail: metamodel.detail },
          },
          'health: a dependency fails',
        );
      }
      return {
        status: healthyData.status === 'up' && metamodel.status === 'loaded' ? 'ok' : 'degraded',
        service: 'webarchi-app-api',
        revision: deps.revision,
        dependencies: {
          healthyData: { status: healthyData.status, durationMs: healthyData.durationMs },
          metamodel: {
            status: metamodel.status,
            ...(metamodel.durationMs === undefined ? {} : { durationMs: metamodel.durationMs }),
            ...(metamodel.code === undefined ? {} : { code: metamodel.code }),
          },
        },
      } as const;
    },
  );
}
