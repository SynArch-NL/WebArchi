import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { createHealthyDataClient } from './healthydata/client.ts';

const config = loadConfig();
const app = await buildApp({
  config,
  healthyData: createHealthyDataClient({
    baseUrl: config.healthyDataBaseUrl,
    timeoutMs: config.healthyDataTimeoutMs,
  }),
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.log.info({ signal }, 'shutting down');
    void app.close().then(() => process.exit(0));
  });
}

await app.listen({ host: config.host, port: config.port });
app.log.info({ healthyData: config.healthyDataBaseUrl.href }, 'webarchi app-api ready');
