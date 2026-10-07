import swagger from '@fastify/swagger';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import Fastify from 'fastify';

import type { AppInstance } from './app-instance.ts';
import type { AppConfig } from './config.ts';
import type { HealthyDataClient } from './healthydata/client.ts';
import type { MetamodelService } from './metamodel/service.ts';
import { registerHealthRoute } from './routes/health.ts';
import { registerMetamodelRoute } from './routes/metamodel.ts';

export interface AppDependencies {
  readonly config: Pick<AppConfig, 'logLevel' | 'revision'>;
  readonly healthyData: HealthyDataClient;
  readonly metamodel: MetamodelService;
}

export async function buildApp(deps: AppDependencies): Promise<AppInstance> {
  const app = Fastify({
    logger: { level: deps.config.logLevel },
  }).withTypeProvider<TypeBoxTypeProvider>();

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'WebArchi app-api',
        version: '0.0.0',
        description: 'WebArchi application contracts on top of the generic HealthyData OneDB API.',
      },
    },
  });

  registerHealthRoute(app, {
    revision: deps.config.revision,
    healthyData: deps.healthyData,
    metamodel: deps.metamodel,
  });
  registerMetamodelRoute(app, { metamodel: deps.metamodel });
  app.addHook('onClose', () => {
    deps.metamodel.stop();
  });

  app.get('/api/docs/openapi.json', { schema: { hide: true } }, () => app.swagger());

  return app;
}
