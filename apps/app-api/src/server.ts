import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

import type { RdfTriple } from '@webarchi/model-rdf';

import { currentActor } from './access/actor-context.ts';
import { createAuthentication } from './access/authentication.ts';
import { createAuthorization } from './access/authorization.ts';
import { createAccessData } from './access/access-data.ts';
import { bootstrapAccess, shouldRetryBootstrap } from './access/bootstrap.ts';
import {
  createCodeRequestLimits,
  createLoginLimiter,
  createRequestLimiter,
} from './access/rate-limit.ts';
import { createCodeStore } from './access/codes.ts';
import {
  hasNotSecretKey,
  parseSessionKeys,
  randomSessionKeys,
  type SessionKeys,
} from './access/session-token.ts';
import { createAttemptStore } from './access/attempts.ts';
import { createOidcClient } from './access/oidc-client.ts';
import { buildApp } from './app.ts';
import { STARTS_PER_CLIENT, STARTS_WINDOW_SECONDS } from './routes/oidc.ts';
import { createGraphMailer } from './mail/graph.ts';
import { NO_MAILER, createSmtpMailer } from './mail/mailer.ts';
import { loadConfig } from './config.ts';
import { createHealthyDataClient } from './healthydata/client.ts';
import { loadInstalledMetamodel } from './metamodel/installed-metamodel.ts';
import { createMetamodelService } from './metamodel/service.ts';
import { createModelCatalog } from './models/catalog.ts';
import { createModelChanges } from './models/changes.ts';
import { createModelImporter } from './models/import.ts';
import { createTemplateService } from './models/templates.ts';
import { onBehalfOfActor } from './models/actor.ts';
import { createModelStore } from './models/model-store.ts';
import { createModelEditor } from './models/operations.ts';
import { createModelReader } from './models/reader.ts';

const config = loadConfig();
const healthyData = createHealthyDataClient({
  baseUrl: config.healthyDataBaseUrl,
  timeoutMs: config.healthyDataTimeoutMs,
  writeTimeoutMs: config.healthyDataWriteTimeoutMs,
  ...(config.healthyDataClientCertificate === undefined
    ? {}
    : { clientCertificate: config.healthyDataClientCertificate }),
  // Only after the start: the first call to HealthyData loads the certificate.
  onClientCertificateReloadFailure: (error) => {
    app.log.warn({ err: error }, 'HealthyData client certificate not reloaded');
  },
  // The signed-in user of the request that runs, or the system actor (ADR-0016), in the URI form
  // that the configuration measured at start (ADR-0015).
  onBehalfOf: () => onBehalfOfActor(config.semanticBaseIri),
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
// The grants (ADR-0016): the owner's grant of a new model or template travels in its batch, for
// the request's user; nothing is granted outside a request (the installer writes no models here).
// The changes of the models as they happen (ADR-0019): the editor, the grants, and the templates
// announce them, and the event stream of every open model follows them.
const changes = createModelChanges({
  onListenerError: (error) => {
    app.log.error({ err: error }, 'an event stream failed on a change');
  },
});
// The access store and the grant store, whose transactional writes wait for each other (#234).
const accessData = createAccessData({
  client: healthyData,
  store,
  baseIri: config.semanticBaseIri,
  changes,
  // A write to HealthyData that timed out may be committed until its limit has passed (#245).
  unknownOutcomeHoldMs: config.healthyDataWriteTimeoutMs,
});
const { grants } = accessData;
function ownerGrant(modelIri: string, at: string): RdfTriple[] {
  const actor = currentActor(config.systemActor);
  return actor === config.systemActor ? [] : grants.ownerGrantTriples(modelIri, actor, at);
}
// What an uploaded archive may unpack to is what the file itself may be (ADR-0010, issue #294).
const maxUnpackedBytes = config.importMaxBytes;
const models = createModelImporter({
  store,
  baseIri: config.semanticBaseIri,
  newModelId: randomUUID,
  maxUnpackedBytes,
  extraTriples: ownerGrant,
});
const catalog = createModelCatalog({
  client: healthyData,
  store,
  baseIri: config.semanticBaseIri,
  rules: async () => (await metamodel.get()).matrix,
});
const reader = createModelReader({ client: healthyData, baseIri: config.semanticBaseIri });
// The keys that sign the session tokens (ADR-0016) sign the proof of the content that the inverse
// of an import restores too (issue #488), under a prefix of its own.
const sessionKeys = loadSessionKeys();
const editor = createModelEditor({
  client: healthyData,
  store,
  baseIri: config.semanticBaseIri,
  maxUnpackedBytes,
  rules: async () => (await metamodel.get()).matrix,
  viewpoints: async () => (await metamodel.get()).viewpoints.map((viewpoint) => viewpoint.id),
  // A deleted model's grants go with it: the kept roles hold while it is deleted, and its
  // announcement forgets them (#245).
  relatedTripleIds: accessData.relatedTripleIds,
  whileDeleting: accessData.whileDeleting,
  changes: accessData.changes,
  restoreKeys: sessionKeys,
});
const templates = createTemplateService({
  client: healthyData,
  store,
  catalog,
  baseIri: config.semanticBaseIri,
  newTemplateId: randomUUID,
  maxUnpackedBytes,
  extraTriples: ownerGrant,
  relatedTripleIds: accessData.relatedTripleIds,
  whileDeleting: accessData.whileDeleting,
  changes: accessData.changes,
});
// The end users (ADR-0016): the store over HealthyData, the keys that sign the session tokens, the
// authentication of every request, and the limits on failed logins.
const accessStore = accessData.access;
// Mail (ADR-0017): SMTP when configured; without it, whatever needs mail answers 503 MailUnavailable.
const mailer =
  config.mail === undefined
    ? NO_MAILER
    : config.mail.transport === 'graph'
      ? createGraphMailer(config.mail)
      : createSmtpMailer(config.mail);
/** The ways to sign in (iteration 20b): the session routes answer them, the authentication reads them. */
const signInMethods = {
  localLogin: config.localLogin,
  provider: config.oidc === undefined ? undefined : { name: config.oidc.name },
  breakGlassEmail: config.bootstrapAdminEmail,
};
const authentication = createAuthentication({
  store: accessStore,
  writes: accessData,
  keys: sessionKeys,
  cookie: { name: config.sessionCookieName, secure: config.sessionCookieSecure },
  methods: signInMethods,
});
// Single sign-on (iteration 20b): the client of the provider, the attempts of unknown identities.
const attempts = createAttemptStore();
const oidcClient =
  config.oidc === undefined
    ? undefined
    : createOidcClient({
        config: config.oidc,
        readSecret: () => readSecretFile(config.oidc?.clientSecretFile),
      });
// A user's role on a model is looked up once for requests that arrive together and kept for a few
// seconds, forgotten at every write of users and grants (performance plan F1, #245).
const authorization = createAuthorization({
  grants: accessData.authority,
  client: healthyData,
  baseIri: config.semanticBaseIri,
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
  events: { changes, baseIri: config.semanticBaseIri },
  access: {
    authentication,
    authorization,
    grants,
    session: {
      store: accessStore,
      authentication,
      keys: sessionKeys,
      limiter: createLoginLimiter(),
      mailer,
      codes: createCodeStore({ key: sessionKeys.current }),
      codeRequests: createCodeRequestLimits(),
      methods: signInMethods,
    },
    users: {
      store: accessStore,
      authentication,
      mailer,
      issuer: config.oidc?.issuer,
      allowHttp: config.oidc?.allowHttp ?? false,
      attempts,
    },
    oidc: {
      client: oidcClient,
      settings:
        config.oidc === undefined
          ? undefined
          : { provision: config.oidc.provision, publicWebUrl: config.oidc.publicWebUrl },
      store: accessStore,
      authentication,
      keys: sessionKeys,
      cookie: { name: config.sessionCookieName, secure: config.sessionCookieSecure },
      attempts,
      starts: createRequestLimiter(STARTS_PER_CLIENT, STARTS_WINDOW_SECONDS),
      callbacks: createRequestLimiter(STARTS_PER_CLIENT, STARTS_WINDOW_SECONDS),
      systemActor: config.systemActor,
    },
    baseIri: config.semanticBaseIri,
  },
});

/**
 * The keys of WEBARCHI_SESSION_KEY_FILE; without the file a random key, so that a development
 * server works and every restart signs everyone out. A key marked `not-secret:` (the smoke
 * stack's documented key) needs WEBARCHI_ALLOW_NOT_SECRET_KEYS, which the preview never sets.
 */
function loadSessionKeys(): SessionKeys {
  if (config.sessionKeyFile === undefined) {
    console.warn(
      'WEBARCHI_SESSION_KEY_FILE is not set: sessions are signed with a key of this process, and a restart signs everyone out',
    );
    return randomSessionKeys();
  }
  const text = readFileSync(config.sessionKeyFile, 'utf8');
  if (hasNotSecretKey(text) && !config.allowNotSecretKeys) {
    throw new Error(
      `${config.sessionKeyFile} holds a key marked not-secret, which only the smoke stack may use (WEBARCHI_ALLOW_NOT_SECRET_KEYS)`,
    );
  }
  return parseSessionKeys(text);
}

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
    healthyDataClientCertificate: config.healthyDataClientCertificate?.certFile ?? null,
    sessionKeyFile: config.sessionKeyFile ?? null,
    sessionCookie: config.sessionCookieName,
    sessionCookieSecure: config.sessionCookieSecure,
    mail:
      config.mail === undefined
        ? null
        : config.mail.transport === 'graph'
          ? `microsoft-graph as ${config.mail.from}`
          : `${config.mail.smtpUrl.protocol}//${config.mail.smtpUrl.host}`,
    bootstrapAdminEmail: config.bootstrapAdminEmail ?? null,
  },
  'webarchi app-api ready',
);

// The access data at start: the registry, and the first admin from its file when no user is
// stored (ADR-0016). HealthyData may still be coming up: tried again every 30 s until it is done,
// as the metamodel is; until then the login answers 503.
const BOOTSTRAP_RETRY_MS = 30_000;
async function bootstrapUntilDone(): Promise<void> {
  try {
    await bootstrapAccess({
      store: accessStore,
      grants,
      systemActor: config.systemActor,
      passwordFile: config.bootstrapAdminPasswordFile,
      email: config.bootstrapAdminEmail,
      reset: config.bootstrapAdminReset,
      mustChangePassword: config.bootstrapAdminMustChangePassword,
      log: app.log,
    });
    app.log.info('access data ready');
  } catch (error) {
    if (!shouldRetryBootstrap(error)) {
      // A configuration that can never succeed: say so and stop, rather than retry forever.
      app.log.fatal({ err: error }, 'the bootstrap of the access data is misconfigured; stopping');
      void app.close().then(() => process.exit(1));
      return;
    }
    app.log.warn({ err: error }, 'access data not ready; retrying');
    setTimeout(() => {
      void bootstrapUntilDone();
    }, BOOTSTRAP_RETRY_MS).unref();
  }
}
void bootstrapUntilDone();

// Load the metamodel in the background and keep retrying until it is loaded; the health
// endpoint reports `degraded` until then, so the stack waits for it.
metamodel.start();

/** The client secret of the provider, read from its file at every exchange (a rotation needs no restart). */
function readSecretFile(path: string | undefined): string {
  if (path === undefined) {
    throw new Error('No client secret file is configured');
  }
  const secret = readFileSync(path, 'utf8').trim();
  if (secret === '') {
    throw new Error(`${path} holds no client secret`);
  }
  return secret;
}
