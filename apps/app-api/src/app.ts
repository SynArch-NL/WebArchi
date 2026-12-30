import { randomUUID } from 'node:crypto';

import cors from '@fastify/cors';
import swagger from '@fastify/swagger';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import { MAX_ARCHI_ID_LENGTH } from '@webarchi/core';
import { modelIri } from '@webarchi/model-rdf';
import Fastify, { type FastifyError, type FastifyReply, type FastifyRequest } from 'fastify';

import { AccessError } from './access/access-error.ts';
import { announcesBody, type Authentication } from './access/authentication.ts';
import { withActorHolder } from './access/actor-context.ts';
import type { Authorization } from './access/authorization.ts';
import type { GrantStore } from './access/grants.ts';
import { isPublic } from './access/requirement.ts';
import { ACCESS_ERROR_STATUS, sessionOf } from './access/route-guards.ts';
import type { AppInstance } from './app-instance.ts';
import type { AppConfig } from './config.ts';
import { errorBody, sendDomainError, sendFailure } from './errors.ts';
import {
  answerRouterRefusal,
  answerUnreadableRequest,
  refuseBeforeHooks,
} from './framework-answers.ts';
import { currentCallLog, serverTiming, withCallLog } from './healthydata/call-log.ts';
import type { HealthyDataClient } from './healthydata/client.ts';
import type { MetamodelService } from './metamodel/service.ts';
import type { ModelCatalog } from './models/catalog.ts';
import { STREAM_HEADER, withChangeOrigin } from './models/changes.ts';
import type { ModelImporter } from './models/import.ts';
import { LAST_CHANGE_HEADER } from './models/last-change.ts';
import type { ModelEditor } from './models/operations.ts';
import type { ModelReader } from './models/reader.ts';
import { loggerOptions, type LogStream } from './request-log.ts';
import type { TemplateService } from './models/templates.ts';
import { registerAccessRoutes } from './routes/access.ts';
import { registerHealthRoute } from './routes/health.ts';
import { registerMetamodelRoute } from './routes/metamodel.ts';
import {
  registerModelEventRoutes,
  type ModelEventRouteDependencies,
} from './routes/model-events.ts';
import { registerModelRoutes } from './routes/models.ts';
import { registerOperationRoutes } from './routes/operations.ts';
import { registerReadModelRoutes } from './routes/read-models.ts';
import {
  SESSION_HEADER,
  registerSessionRoutes,
  type SessionRouteDependencies,
} from './routes/session.ts';
import { registerTemplateRoutes } from './routes/templates.ts';
import { registerOidcRoutes, type OidcRouteDependencies } from './routes/oidc.ts';
import { registerUserRoutes, type UserRouteDependencies } from './routes/users.ts';

export interface AppDependencies {
  readonly config: Pick<AppConfig, 'logLevel' | 'revision' | 'importMaxBytes'> &
    Partial<Pick<AppConfig, 'corsOrigins' | 'trustProxy'>>;
  /** Where the log's lines go; the process's standard output without it. A test reads them. */
  readonly logStream?: LogStream;
  readonly healthyData: HealthyDataClient;
  readonly metamodel: MetamodelService;
  readonly models: ModelImporter;
  readonly catalog: ModelCatalog;
  readonly reader: ModelReader;
  readonly editor: ModelEditor;
  readonly templates: TemplateService;
  /**
   * The changes of the models as they happen (ADR-0019), which the event stream of every open
   * model follows.
   */
  readonly events: Pick<
    ModelEventRouteDependencies,
    'changes' | 'baseIri' | 'heartbeatMs' | 'recheckMs' | 'maxStreamsPerUser'
  >;
  /**
   * The end users (ADR-0016): the authentication of every request and the session routes. There is
   * no app-api without them (#316).
   */
  readonly access: {
    readonly authentication: Authentication;
    /** Enforces every route's declaration (`'x-access'`) after the authentication. */
    readonly authorization: Authorization;
    readonly grants: GrantStore;
    readonly session: SessionRouteDependencies;
    readonly users: Omit<UserRouteDependencies, 'grants' | 'catalog' | 'templates'>;
    /** The sign-in through the provider (iteration 20b); the routes answer 404 without one. */
    readonly oidc: OidcRouteDependencies;
    /** The base of instance IRIs, for the access routes. */
    readonly baseIri: string;
  };
}

/** Codes of Fastify's own errors, in the words of the app-api. */
const FASTIFY_ERROR_CODES: Readonly<Record<string, string>> = {
  FST_ERR_CTP_BODY_TOO_LARGE: 'RequestBodyTooLarge',
  FST_ERR_CTP_INVALID_MEDIA_TYPE: 'UnsupportedMediaType',
  FST_ERR_CTP_EMPTY_JSON_BODY: 'InvalidRequest',
  FST_ERR_CTP_INVALID_JSON_BODY: 'InvalidRequest',
};

export async function buildApp(deps: AppDependencies): Promise<AppInstance> {
  // The web's nginx is the one proxy the app-api trusts for the client's address and scheme
  // (`WEBARCHI_APP_API_TRUST_PROXY`, ADR-0016); without it, a request's address is its socket's.
  const trustProxy = deps.config.trustProxy ?? [];
  const app = Fastify({
    logger: loggerOptions(deps.config.logLevel, deps.logStream, trustProxy),
    // An ID in a path may be as long as the contracts take one, which the router counts in UTF-16
    // code units, two for a character at most; its default of 100 refused longer IDs (#326).
    routerOptions: { maxParamLength: 2 * MAX_ARCHI_ID_LENGTH },
    // The router's refusals of a path and the HTTP parser's of a request answer in the error shape
    // too (§7, #373).
    frameworkErrors: answerRouterRefusal,
    clientErrorHandler: answerUnreadableRequest,
    // A request without `Host`, and one that Fastify refused while the app-api closes, reach the
    // app's first hook, which refuses them in the error shape (§7, #443).
    http: { requireHostHeader: false },
    return503OnClosing: false,
    ...(trustProxy.length > 0 ? { trustProxy: [...trustProxy] } : {}),
  }).withTypeProvider<TypeBoxTypeProvider>();

  // Another shell on another origin calls the app-api from a browser only when its origin is
  // configured (`WEBARCHI_APP_API_CORS_ORIGINS`); the web app needs no CORS through its proxy.
  // Such a shell signs in with the bearer form of the session (ADR-0016): the authorization header
  // goes in, a reissued token comes back in x-webarchi-session. No credentials: the session cookie
  // is the web's, on its own origin, and no cookie crosses to another.
  const corsOrigins = deps.config.corsOrigins ?? [];
  if (corsOrigins.length > 0) {
    await app.register(cors, {
      origin: [...corsOrigins],
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['content-type', 'if-none-match', 'authorization', STREAM_HEADER],
      exposedHeaders: [
        'content-disposition',
        'etag',
        'location',
        // The seconds to wait after a 429, which the shared client reads.
        'retry-after',
        'server-timing',
        LAST_CHANGE_HEADER,
        SESSION_HEADER,
      ],
      credentials: false,
      maxAge: 600,
    });
  }

  await app.register(swagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'WebArchi app-api',
        version: '0.0.0',
        // What an author of another client may count on, decided by the owner on 2026-12-29 (#312;
        // docs/adr/0016-end-user-authentication-and-https.md).
        description:
          'WebArchi application contracts on top of the generic Trilibre API. Others may build on ' +
          'this API, without any guarantee: a change of it is checked with the clients of the ' +
          'WebArchi repository only, its web and its scripts, and may break any other client at ' +
          'any time, without a version or a notice. A client has the rights of the user whom it ' +
          'signs in, and no more.',
      },
    },
  });

  // Every request keeps a log of its HealthyData calls, which Server-Timing reports
  // (development agreements §2, ADR-0011), and a holder for its actor, which the authentication
  // fills in (ADR-0016). A route that sets the header itself keeps its own.
  app.decorateRequest('session', undefined);
  app.decorateRequest('modelAccess', undefined);
  // The refusals that Node's server and Fastify gave themselves, before every other hook (#443).
  refuseBeforeHooks(app);
  // A write also names the event stream of its tab, which then does not hear of it (ADR-0019).
  app.addHook('onRequest', (request, _reply, done) => {
    withCallLog(() => {
      withActorHolder(() => {
        withChangeOrigin(request.headers[STREAM_HEADER], () => {
          done();
        });
      });
    });
  });
  const { access } = deps;
  const { authentication, authorization } = access;
  // The authentication needs only the headers (the cookie or the bearer token) and the route's
  // declaration, so it runs before the body is read (ADR-0016, #298): a request without a
  // session, or with one that no longer holds, is refused with 401 on every route that is not
  // public before anything of its body is read, parsed, or validated, whatever its size or media
  // type, and so are the authentication's other refusals (403 for a cookie mutation from another
  // origin and for a required password change). A request for which no route exists is answered
  // here too, with the not-found handler's 404, for every caller whatever its token (#295), so
  // that its body is not read either. Only within the time limit of a write of users and grants
  // that failed (#256), as HealthyData may still commit that write while the body arrives, is the
  // user of a request with a body read once the body has come, by `confirm` below, and so is that
  // of one whose user would come from a lookup asked for within that limit: its token is checked
  // here, so a request without a session or with a token that is not valid or has expired is
  // still refused before its body, but a session whose user no longer holds (401), a cookie
  // mutation from another origin, and a required password change (403) are refused after the
  // body. It runs after the hook above, inside the request's call log and actor holder, which it
  // fills in, and after the CORS hook, which answers a preflight itself and gives a refusal its
  // headers.
  app.addHook('onRequest', async (request, reply) => {
    if (request.is404) {
      await notFound(request, reply);
      return;
    }
    await authentication.authenticate(request, reply);
  });
  // A reply that goes out before the request's body has been read to its end, as the
  // authentication's refusals do, closes the connection, as Fastify's own refusal of a body
  // does: Node's server would otherwise read and discard the rest of the body to keep the
  // connection, with no limit of size or time (#298). A request whose body was read keeps it.
  app.addHook('onSend', (request, reply, payload, done) => {
    if (announcesBody(request) && !request.raw.readableEnded) {
      void reply.header('connection', 'close');
    }
    done(null, payload);
  });
  // The authorization runs once the body is parsed, as a declaration may name the model in the
  // body (`body.modelId`), and before the body and the parameters are validated: a signed-in
  // caller without the right is refused before the schema looks at the request, so the access
  // matrix of the smoke suite can call a route as a role that is refused with nothing but the
  // model it names, in the path or in the body. Such a caller's body is read and parsed first,
  // within the route's limit; a malformed one answers 400. A body may take a while to arrive, so
  // the session is confirmed first. A request whose user the authentication left for after the
  // body is authenticated now. Any other is authenticated again when its token has expired, the
  // user read at the headers is older than the cache keeps one, or the authentication has
  // forgotten a user (after a change such as signing out everywhere or a disabled user) or seen a
  // write of users and grants fail meanwhile, so that a session that ended still stops it, as when
  // the authentication ran here alone. Otherwise no user is looked up a second time.
  app.addHook('preValidation', async (request, reply) => {
    await authentication.confirm(request, reply);
    if (!reply.sent) {
      await authorization.authorize(request, reply);
    }
  });
  // No handler of a route that is not public is reached without a session, whatever became of the
  // hooks above: the request fails (500) instead of being answered for nobody (#316).
  app.addHook('preValidation', (request, _reply, done) => {
    if (!request.is404 && !isPublic(request)) {
      sessionOf(request);
    }
    done();
  });
  // A token in use for a day is reissued by the routes that write and by GET /api/session, never
  // by another read, so that a cached GET sets no cookie (ADR-0016). The session routes handle
  // their own token (the login, the sign-out, the password change, and GET /api/session): a
  // reissue there would set a second cookie after the cleared one, or one of the old credential
  // version after the new one.
  app.addHook('onSend', (request, reply, payload, done) => {
    if (
      request.method !== 'GET' &&
      request.method !== 'HEAD' &&
      reply.statusCode < 400 &&
      !isSessionRoute(request.routeOptions.url)
    ) {
      authentication.reissue(request, reply);
    }
    done(null, payload);
  });
  app.addHook('onSend', (_request, reply, payload, done) => {
    const log = currentCallLog();
    if (log !== undefined && !reply.hasHeader('server-timing')) {
      void reply.header('server-timing', serverTiming(log, reply.elapsedTime));
    }
    done(null, payload);
  });

  // Every route under /api declares what it needs (ADR-0016, section 2.5); the app refuses one
  // that does not, so that no route is ever enforced by nothing. HEAD routes mirror their GET.
  app.addHook('onRoute', (route) => {
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    if (
      route.url.startsWith('/api') &&
      !methods.every((method) => method === 'HEAD' || method === 'OPTIONS') &&
      route.schema?.['x-access'] === undefined
    ) {
      throw new Error(`The route ${methods.join(',')} ${route.url} declares no x-access`);
    }
  });

  registerHealthRoute(app, {
    revision: deps.config.revision,
    healthyData: deps.healthyData,
    metamodel: deps.metamodel,
  });
  registerSessionRoutes(app, access.session);
  registerOidcRoutes(app, access.oidc);
  registerUserRoutes(app, {
    ...access.users,
    grants: access.grants,
    catalog: deps.catalog,
    templates: deps.templates,
  });
  registerAccessRoutes(app, {
    grants: access.grants,
    store: access.users.store,
    baseIri: access.baseIri,
  });
  registerMetamodelRoute(app, { metamodel: deps.metamodel });
  registerModelRoutes(app, {
    importer: deps.models,
    catalog: deps.catalog,
    templates: deps.templates,
    importMaxBytes: deps.config.importMaxBytes,
    grants: access.grants,
  });
  registerTemplateRoutes(app, {
    templates: deps.templates,
    bodyLimit: deps.config.importMaxBytes,
    grants: access.grants,
  });
  // A conditional read's token names this app-api: its revision and its start (F9, #77).
  registerReadModelRoutes(app, {
    reader: deps.reader,
    release: `${deps.config.revision} ${randomUUID()}`,
  });
  registerModelEventRoutes(app, {
    ...deps.events,
    reader: deps.reader,
    allowed: async (session, model) =>
      (await authentication.holds(session)) && (await authorization.mayRead(session, model)),
  });
  registerOperationRoutes(app, {
    editor: deps.editor,
    bodyLimit: deps.config.importMaxBytes,
    // A paste names the model it copies from in its body, and reads that model's images only
    // for a caller with the role of a copy on it (#289).
    mayCopyFrom: (session, modelId) =>
      authorization.mayCopyFrom(session, modelIri(access.baseIri, modelId)),
  });

  // Every error answers in the error shape of the app-api, which is HealthyData's (§7).
  app.setErrorHandler((error: FastifyError, request, reply) => {
    const status =
      typeof error.statusCode === 'number' && error.statusCode >= 400 && error.statusCode < 600
        ? error.statusCode
        : 500;
    const code =
      error.validation !== undefined
        ? 'InvalidRequest'
        : (FASTIFY_ERROR_CODES[error.code] ?? (status >= 500 ? 'InternalError' : error.code));
    // The storage failed while the request's user or role was read, in the hooks that
    // authenticate and authorise it, where no route catches it: the same answer as that failure
    // in a route, 503 with the fixed message, and its line at `warn` (#308).
    if (
      error instanceof AccessError &&
      (error.code === 'StorageUnavailable' || error.code === 'WritesDisabled')
    ) {
      return sendDomainError(request, reply, error, ACCESS_ERROR_STATUS);
    }
    // From 500 up the message stays in the log, with the error (`sendFailure`).
    const message = status >= 500 ? 'Internal server error' : error.message;
    return sendFailure(request, reply, { statusCode: status, code, message, error });
  });
  app.setNotFoundHandler(notFound);
  app.addHook('onClose', () => {
    deps.metamodel.stop();
  });

  app.get('/api/docs/openapi.json', { schema: { hide: true, 'x-access': { public: true } } }, () =>
    app.swagger(),
  );

  return app;
}

/** Whether a route is one of the session routes, which issue, reissue, and clear their own token. */
function isSessionRoute(url: string | undefined): boolean {
  return url === '/api/session' || (url?.startsWith('/api/session/') ?? false);
}

/**
 * The answer to a request for which no route exists (§7): 404 in the error shape. The not-found
 * handler gives it, and the authentication's hook gives it at the headers, before the body (#295,
 * #298).
 */
function notFound(request: FastifyRequest, reply: FastifyReply): FastifyReply {
  return reply
    .code(404)
    .send(errorBody(request, 404, `No route ${request.method} ${request.url}`, 'NotFound'));
}
