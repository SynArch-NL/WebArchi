import { randomUUID } from 'node:crypto';

import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { createHealthyDataClient } from './healthydata/client.ts';
import { loadInstalledMetamodel } from './metamodel/installed-metamodel.ts';
import { createMetamodelService } from './metamodel/service.ts';
import { createModelCatalog } from './models/catalog.ts';
import { createModelImporter } from './models/import.ts';
import { createTemplateService } from './models/templates.ts';
import { createModelStore } from './models/model-store.ts';
import { createModelEditor } from './models/operations.ts';
import { createModelReader } from './models/reader.ts';

const config = loadConfig();
const healthyData = createHealthyDataClient({
  baseUrl: config.healthyDataBaseUrl,
  timeoutMs: config.healthyDataTimeoutMs,
  writeTimeoutMs: config.healthyDataWriteTimeoutMs,
  ...(config.healthyDataCredential === undefined
    ? {}
    : { credential: config.healthyDataCredential }),
  ...(config.healthyDataClientCertificate === undefined
    ? {}
    : { clientCertificate: config.healthyDataClientCertificate }),
  // Only after the start: the first call to HealthyData loads the certificate.
  onClientCertificateReloadFailure: (error) => {
    app.log.warn({ err: error }, 'HealthyData client certificate not reloaded');
  },
  onBehalfOf: config.healthyDataOnBehalfOf,
});
const metamodel = createMetamodelService(() => loadInstalledMetamodel(healthyData), {
  onLoaded: (installed, durationMs) => {
    app.log.info(
      {
        durationMs,
        conceptTypes: installed.contract.conceptTypes.length,
        viewpoints: installed.contract.viewpoints.length,
      },
      'metamodel loaded',
    );
  },
  onFailed: (error) => {
    app.log.warn({ err: error }, 'metamodel not loaded; retrying');
  },
});
const store = createModelStore(healthyData, {
  writeTimeoutMs: config.healthyDataWriteTimeoutMs,
  maxBodyBytes: config.healthyDataBodyLimitBytes,
  tripleBudget: config.datasetTripleBudget,
});
const models = createModelImporter({
  store,
  baseIri: config.semanticBaseIri,
  newModelId: randomUUID,
});
const catalog = createModelCatalog({
  client: healthyData,
  store,
  baseIri: config.semanticBaseIri,
  rules: async () => (await metamodel.get()).matrix,
});
const reader = createModelReader({ client: healthyData, baseIri: config.semanticBaseIri });
const editor = createModelEditor({
  client: healthyData,
  store,
  baseIri: config.semanticBaseIri,
  rules: async () => (await metamodel.get()).matrix,
  viewpoints: async () => (await metamodel.get()).viewpoints.map((viewpoint) => viewpoint.id),
});
const templates = createTemplateService({
  client: healthyData,
  store,
  catalog,
  baseIri: config.semanticBaseIri,
  newTemplateId: randomUUID,
});
const app = await buildApp({
  config,
  healthyData,
  metamodel,
  models,
  catalog,
  reader,
  editor,
  templates,
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.log.info({ signal }, 'shutting down');
    void app.close().then(() => process.exit(0));
  });
}

await app.listen({ host: config.host, port: config.port });
app.log.info(
  {
    healthyData: config.healthyDataBaseUrl.href,
    // The client ID only; the credential never logs its secret (ADR-0015).
    healthyDataClient: config.healthyDataCredential?.clientId ?? null,
    healthyDataClientCertificate: config.healthyDataClientCertificate?.certFile ?? null,
  },
  'webarchi app-api ready',
);

// Load the metamodel in the background and keep retrying until it is loaded; the health
// endpoint reports `degraded` until then, so the stack waits for it.
metamodel.start();
