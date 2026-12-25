// The process of the app-api: the configuration from the environment, the app composed from it
// (compose.ts), the port, and the signals. Everything else is the composition's, which the tests
// run too (#316).

import { composeApp } from './compose.ts';
import { loadConfig, startSummary } from './config.ts';

const config = loadConfig();
const { app, start } = await composeApp(config);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.log.info({ signal }, 'shutting down');
    void app.close().then(() => process.exit(0));
  });
}

await app.listen({ host: config.host, port: config.port });
app.log.info(startSummary(config), 'webarchi app-api ready');

start(() => {
  void app.close().then(() => process.exit(1));
});
