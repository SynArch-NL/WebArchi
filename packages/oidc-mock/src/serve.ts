// The entry point of the service: `node packages/oidc-mock/src/serve.ts` (the smoke stack's
// compose file, infra/docker/oidc-mock/Dockerfile). Stops on SIGTERM and SIGINT.

import { settingsFromEnv, startService } from './service.ts';

const started = await startService(settingsFromEnv(process.env));

function stop(): void {
  started.close().then(
    () => process.exit(0),
    () => process.exit(1),
  );
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
