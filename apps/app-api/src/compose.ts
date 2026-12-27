// The composition of the app-api: every service made from the configuration, and the app built from
// them (#316). The server calls it at start (server.ts, which adds what a process needs: the
// environment, the port, and the signals), and so does every test that builds the app, so that the
// tests run what the server runs. There is one app-api, with its end users (ADR-0016): nothing here
// builds one that serves requests without them.

import { randomUUID } from 'node:crypto';

import type { ClientCertificate } from '@webarchi/healthydata-client';
import type { RdfTriple } from '@webarchi/model-rdf';
import type { FastifyBaseLogger } from 'fastify';

import { createAccessData, type AccessData } from './access/access-data.ts';
import { currentActor } from './access/actor-context.ts';
import { createAttemptStore, type AttemptStore } from './access/attempts.ts';
import { createAuthentication, type Authentication } from './access/authentication.ts';
import { createAuthorization, type Authorization } from './access/authorization.ts';
import { bootstrapAccess, bootstrapUntilDone } from './access/bootstrap.ts';
import { createCodeStore } from './access/codes.ts';
import { createCurrentPassword } from './access/current-password.ts';
import { clientSecretFrom, createOidcClient } from './access/oidc-client.ts';
import {
  createCodeRequestLimiter,
  createRequestLimiter,
  createSignInLimiter,
} from './access/rate-limit.ts';
import { loadSessionKeys } from './access/session-key-file.ts';
import type { SessionKeys } from './access/session-token.ts';
import type { AppInstance } from './app-instance.ts';
import { buildApp, type AppDependencies } from './app.ts';
import type { AppConfig } from './config.ts';
import { createHealthyDataClient, type HealthyDataClient } from './healthydata/client.ts';
import type { Mailer } from './mail/mailer.ts';
import { createMailer } from './mail/transport.ts';
import { loadInstalledMetamodel } from './metamodel/installed-metamodel.ts';
import { createMetamodelService, type MetamodelService } from './metamodel/service.ts';
import { onBehalfOfActor } from './models/actor.ts';
import { createModelCatalog } from './models/catalog.ts';
import { createModelChanges, type ModelChanges } from './models/changes.ts';
import { createModelImporter } from './models/import.ts';
import { createModelStore, type ModelStore } from './models/model-store.ts';
import {
  createModelEditor,
  type ModelEditor,
  type ModelEditorOptions,
} from './models/operations.ts';
import { createModelReader } from './models/reader.ts';
import { createTemplateService } from './models/templates.ts';
import type { LogStream } from './request-log.ts';
import { STARTS_PER_CLIENT, STARTS_WINDOW_SECONDS } from './routes/oidc.ts';

/**
 * What a test gives in place of what the app-api has or loads itself: the network, the clocks, the
 * new IDs, the session keys, the mail's transport, the installed metamodel, where the log goes, and
 * the limits that a test cannot wait for. The server gives none. None of them leaves a part of the
 * app out, the end users least of all.
 */
export interface Substitutes {
  /** HealthyData itself, in place of the one at the configured address. */
  readonly healthyData?: {
    readonly fetch: typeof globalThis.fetch;
    readonly clientCertificate?: ClientCertificate;
  };
  /** The installed metamodel, in place of the one that HealthyData stores. */
  readonly metamodel?: MetamodelService;
  /** Where the log's lines go; the process's standard output by default. */
  readonly logStream?: LogStream;
  /** The keys of the session tokens, in place of those of the configured file. */
  readonly sessionKeys?: SessionKeys;
  /** The mail's transport, in place of the configured one. */
  readonly mailer?: Mailer;
  /** The time of a change. */
  readonly now?: () => Date;
  /** The clock of the kept roles, in milliseconds. */
  readonly rolesNow?: () => number;
  /** The clock of the sessions, the codes, and the sign-ins, in seconds since the epoch. */
  readonly nowSeconds?: () => number;
  readonly newModelId?: () => string;
  readonly newTemplateId?: () => string;
  readonly layoutLimits?: NonNullable<ModelEditorOptions['layoutLimits']>;
  readonly readingLimits?: NonNullable<ModelEditorOptions['readingLimits']>;
  /** The timing and the limit of the event streams. */
  readonly events?: Pick<
    AppDependencies['events'],
    'heartbeatMs' | 'recheckMs' | 'maxStreamsPerUser'
  >;
}

/** The app with the services behind it, which a test calls past the routes. */
export interface Composition {
  readonly app: AppInstance;
  readonly client: HealthyDataClient;
  readonly editor: ModelEditor;
  readonly changes: ModelChanges;
  readonly accessData: AccessData;
  readonly authentication: Authentication;
  readonly authorization: Authorization;
  readonly sessionKeys: SessionKeys;
  readonly attempts: AttemptStore;
  /**
   * Starts what runs beside the requests: the access data (the registry and the first admin) and
   * the metamodel, each tried again until HealthyData answers. `onMisconfigured` is told of a
   * bootstrap that can never succeed, for the process to stop.
   */
  readonly start: (onMisconfigured: () => void) => void;
}

/** What every service is made from. */
interface Foundation {
  readonly config: AppConfig;
  readonly substitutes: Substitutes;
  readonly client: HealthyDataClient;
  readonly metamodel: MetamodelService;
  readonly store: ModelStore;
  readonly changes: ModelChanges;
  readonly accessData: AccessData;
  readonly sessionKeys: SessionKeys;
}

/** The client of HealthyData and what is made of it alone; `log` is the app's, once it is built. */
function createFoundation(
  config: AppConfig,
  substitutes: Substitutes,
  log: () => FastifyBaseLogger | undefined,
): Foundation {
  const clientCertificate =
    substitutes.healthyData === undefined
      ? config.healthyDataClientCertificate
      : substitutes.healthyData.clientCertificate;
  const client = createHealthyDataClient({
    baseUrl: config.healthyDataBaseUrl,
    timeoutMs: config.healthyDataTimeoutMs,
    writeTimeoutMs: config.healthyDataWriteTimeoutMs,
    ...(substitutes.healthyData === undefined ? {} : { fetch: substitutes.healthyData.fetch }),
    ...(clientCertificate === undefined ? {} : { clientCertificate }),
    onClientCertificateReloadFailure: (error) => {
      log()?.warn({ err: error }, 'Trilibre client certificate not reloaded');
    },
    // The signed-in user of the request that runs, or the system actor (ADR-0016), in the URI form
    // that the configuration measured at start (ADR-0015).
    onBehalfOf: () => onBehalfOfActor(config.semanticBaseIri),
  });
  const metamodel =
    substitutes.metamodel ??
    createMetamodelService(() => loadInstalledMetamodel(client), {
      onLoaded: (installed, durationMs) => {
        log()?.info(
          {
            durationMs,
            conceptTypes: installed.contract.conceptTypes.length,
            viewpoints: installed.contract.viewpoints.length,
          },
          'metamodel loaded',
        );
      },
      onFailed: (error) => {
        log()?.warn({ err: error }, 'metamodel not loaded; retrying');
      },
    });
  const store = createModelStore(client, {
    writeTimeoutMs: config.healthyDataWriteTimeoutMs,
    maxBodyBytes: config.healthyDataBodyLimitBytes,
    tripleBudget: config.datasetTripleBudget,
  });
  // The changes of the models as they happen (ADR-0019): the editor, the grants, and the templates
  // announce them, and the event stream of every open model follows them.
  const changes = createModelChanges({
    onListenerError: (error) => {
      log()?.error({ err: error }, 'an event stream failed on a change');
    },
  });
  // The access store and the grant store, whose transactional writes wait for each other (#234).
  const accessData = createAccessData({
    client,
    store,
    baseIri: config.semanticBaseIri,
    changes,
    // A write to HealthyData that timed out may be committed until its limit has passed (#245).
    unknownOutcomeHoldMs: config.healthyDataWriteTimeoutMs,
    ...(substitutes.now === undefined ? {} : { now: substitutes.now }),
    ...(substitutes.rolesNow === undefined ? {} : { rolesNow: substitutes.rolesNow }),
  });
  const sessionKeys =
    substitutes.sessionKeys ??
    loadSessionKeys(config, (message) => {
      // Before the app and its log are there.
      console.warn(message);
    });
  return { config, substitutes, client, metamodel, store, changes, accessData, sessionKeys };
}

/** The services of the models and the templates, over the installed metamodel and the grants. */
function createModelServices(
  foundation: Foundation,
): Pick<AppDependencies, 'models' | 'catalog' | 'reader' | 'editor' | 'templates'> {
  const { config, substitutes, client, metamodel, store, accessData, sessionKeys } = foundation;
  const baseIri = config.semanticBaseIri;
  const now = substitutes.now === undefined ? {} : { now: substitutes.now };
  const readingLimits =
    substitutes.readingLimits === undefined ? {} : { readingLimits: substitutes.readingLimits };
  // The grants (ADR-0016): the owner's grant of a new model or template travels in its batch, for
  // the request's user. Without a user nothing is stored: a model that nobody owns would be one that
  // the app-api made for nobody (#316). The installer stores its models itself, past the app-api.
  const ownerGrant = (modelIri: string, at: string): RdfTriple[] => {
    const actor = currentActor(config.systemActor);
    if (actor === config.systemActor) {
      throw new Error('a model or a template is made without a signed-in user to own it');
    }
    return accessData.grants.ownerGrantTriples(modelIri, actor, at);
  };
  // What an uploaded archive may unpack to is what the file itself may be (ADR-0010, issue #294).
  const maxUnpackedBytes = config.importMaxBytes;
  const rules = async () => (await metamodel.get()).matrix;
  // A deleted model's grants go with it: the kept roles hold while it is deleted, and its
  // announcement forgets them (#245).
  const { relatedTripleIds, whileDeleting, changes } = accessData;
  const catalog = createModelCatalog({ client, store, baseIri, rules, ...now });
  return {
    models: createModelImporter({
      store,
      baseIri,
      newModelId: substitutes.newModelId ?? randomUUID,
      maxUnpackedBytes,
      extraTriples: ownerGrant,
      ...readingLimits,
      ...now,
    }),
    catalog,
    reader: createModelReader({ client, baseIri }),
    editor: createModelEditor({
      client,
      store,
      baseIri,
      maxUnpackedBytes,
      rules,
      viewpoints: async () => (await metamodel.get()).viewpoints.map((viewpoint) => viewpoint.id),
      relatedTripleIds,
      whileDeleting,
      changes,
      // The keys that sign the session tokens (ADR-0016) sign the proof of the content that the
      // inverse of an import restores too (issue #488), under a prefix of its own.
      restoreKeys: sessionKeys,
      ...(substitutes.layoutLimits === undefined ? {} : { layoutLimits: substitutes.layoutLimits }),
      ...readingLimits,
      ...now,
    }),
    templates: createTemplateService({
      client,
      store,
      catalog,
      baseIri,
      newTemplateId: substitutes.newTemplateId ?? randomUUID,
      maxUnpackedBytes,
      extraTriples: ownerGrant,
      relatedTripleIds,
      whileDeleting,
      changes,
      ...readingLimits,
      ...now,
    }),
  };
}

/** Single sign-on (iteration 20b): the client of the provider and what the routes do with it. */
function createSingleSignOn({ config, substitutes }: Foundation) {
  const { oidc } = config;
  if (oidc === undefined) {
    return { client: undefined, settings: undefined };
  }
  return {
    client: createOidcClient({
      config: oidc,
      readSecret: () => clientSecretFrom(oidc.clientSecretFile),
      ...(substitutes.nowSeconds === undefined ? {} : { now: substitutes.nowSeconds }),
    }),
    settings: { provision: oidc.provision, publicWebUrl: oidc.publicWebUrl },
  };
}

/**
 * The end users (ADR-0016): the authentication of every request, the authorization of every route,
 * the sign-in with its limits, and the administration of users and grants.
 */
function createEndUsers(foundation: Foundation): {
  readonly access: AppDependencies['access'];
  readonly attempts: AttemptStore;
} {
  const { config, substitutes, client, accessData, sessionKeys: keys } = foundation;
  const { access: store, grants } = accessData;
  const baseIri = config.semanticBaseIri;
  const now = substitutes.nowSeconds === undefined ? {} : { now: substitutes.nowSeconds };
  const cookie = { name: config.sessionCookieName, secure: config.sessionCookieSecure };
  const mailer = substitutes.mailer ?? createMailer(config.mail);
  // The ways to sign in (iteration 20b): the session routes answer them, the authentication reads
  // them.
  const methods = {
    localLogin: config.localLogin,
    provider: config.oidc === undefined ? undefined : { name: config.oidc.name },
    breakGlassEmail: config.bootstrapAdminEmail,
  };
  const authentication = createAuthentication({
    store,
    writes: accessData,
    keys,
    cookie,
    methods,
    ...now,
  });
  // The limits on failed sign-ins, and the check of the current password, which counts in them: one
  // of each for every route that uses them.
  const limiter = createSignInLimiter();
  const currentPassword = createCurrentPassword({ store, authentication, limiter, ...now });
  // The sign-ins by identities that no user holds.
  const attempts = createAttemptStore();
  return {
    attempts,
    access: {
      authentication,
      // A user's role on a model is looked up once for requests that arrive together and kept for a
      // few seconds, forgotten at every write of users and grants (performance plan F1, #245).
      authorization: createAuthorization({ grants: accessData.authority, client, baseIri }),
      grants,
      baseIri,
      session: {
        store,
        authentication,
        keys,
        limiter,
        currentPassword,
        mailer,
        codes: createCodeStore({ key: keys.current }),
        codeRequests: createCodeRequestLimiter(),
        methods,
        ...now,
      },
      users: {
        store,
        authentication,
        currentPassword,
        mailer,
        issuer: config.oidc?.issuer,
        allowHttp: config.oidc?.allowHttp ?? false,
        attempts,
        ...now,
      },
      oidc: {
        ...createSingleSignOn(foundation),
        store,
        authentication,
        keys,
        cookie,
        attempts,
        starts: createRequestLimiter(STARTS_PER_CLIENT, STARTS_WINDOW_SECONDS),
        callbacks: createRequestLimiter(STARTS_PER_CLIENT, STARTS_WINDOW_SECONDS),
        systemActor: config.systemActor,
        ...now,
      },
    },
  };
}

/** The app-api of a configuration, ready to listen; `start` begins its work beside the requests. */
export async function composeApp(
  config: AppConfig,
  substitutes: Substitutes = {},
): Promise<Composition> {
  // The services write to the app's log, and the app is built from the services: none of them has
  // anything to log before its first call to HealthyData, which comes after this function.
  const built: { app?: AppInstance } = {};
  const foundation = createFoundation(config, substitutes, () => built.app?.log);
  const { client, metamodel, changes, accessData, sessionKeys } = foundation;
  const services = createModelServices(foundation);
  const { access, attempts } = createEndUsers(foundation);
  const app = await buildApp({
    config,
    healthyData: client,
    metamodel,
    ...services,
    events: { ...substitutes.events, changes, baseIri: config.semanticBaseIri },
    access,
    ...(substitutes.logStream === undefined ? {} : { logStream: substitutes.logStream }),
  });
  built.app = app;
  return {
    app,
    client,
    editor: services.editor,
    changes,
    accessData,
    authentication: access.authentication,
    authorization: access.authorization,
    sessionKeys,
    attempts,
    start(onMisconfigured) {
      void bootstrapUntilDone({
        // The registry, and the first admin from its file when no user is stored (ADR-0016).
        bootstrap: () =>
          bootstrapAccess({
            store: accessData.access,
            grants: accessData.grants,
            systemActor: config.systemActor,
            passwordFile: config.bootstrapAdminPasswordFile,
            email: config.bootstrapAdminEmail,
            reset: config.bootstrapAdminReset,
            mustChangePassword: config.bootstrapAdminMustChangePassword,
            log: app.log,
          }),
        log: app.log,
        onMisconfigured,
      });
      // The metamodel loads in the background, tried again until it is loaded; the health endpoint
      // reports `degraded` until then, so the stack waits for it.
      metamodel.start();
    },
  };
}
