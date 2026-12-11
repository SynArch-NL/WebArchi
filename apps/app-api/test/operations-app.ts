// The app with its operations route over HealthyData in memory, for the tests of the operations
// (ADR-0014): models stored as the import stores them, a real client, store, reader, catalog, and
// editor, and helpers to operate and to read versions.

import {
  relationshipsMatrix,
  VIEWPOINTS,
  visitModel,
  type ArchimateModel,
  type ModelObject,
  type RelationshipsMatrix,
} from '@webarchi/core';
import { expectations, OwnVersions } from '@webarchi/editing';
import { modelIri, modelToTriples, refOf, type RdfTriple } from '@webarchi/model-rdf';
import { Compile } from 'typebox/compile';
import { expect } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { buildApp } from '../src/app.ts';
import { createHealthyDataClient } from '../src/healthydata/client.ts';
import { createMetamodelService } from '../src/metamodel/service.ts';
import { createModelCatalog } from '../src/models/catalog.ts';
import { createModelChanges, type ModelChanges } from '../src/models/changes.ts';
import { createModelImporter } from '../src/models/import.ts';
import { createModelStore } from '../src/models/model-store.ts';
import {
  OperationResult,
  type Operation,
  type Target,
  type VersionedTarget,
} from '../src/models/operations-contract.ts';
import { createModelEditor, type ModelEditor } from '../src/models/operations.ts';
import { onBehalfOfActor, requestActor, systemActor, uriFormOf } from '../src/models/actor.ts';
import { createModelReader } from '../src/models/reader.ts';
import { storedVersions } from '../src/models/versions.ts';
import { createTemplateService } from '../src/models/templates.ts';
import { createAuthentication, type Authentication } from '../src/access/authentication.ts';
import { createAuthorization } from '../src/access/authorization.ts';
import type { GrantStore } from '../src/access/grants.ts';
import { createAccessData } from '../src/access/access-data.ts';
import {
  createCodeRequestLimits,
  createLoginLimiter,
  createRequestLimiter,
} from '../src/access/rate-limit.ts';
import { createAttemptStore, type AttemptStore } from '../src/access/attempts.ts';
import { createCodeStore } from '../src/access/codes.ts';
import { createOidcClient } from '../src/access/oidc-client.ts';
import type { LogLevel, OidcProvision } from '../src/config.ts';
import type { LogStream } from '../src/request-log.ts';
import { STARTS_PER_CLIENT, STARTS_WINDOW_SECONDS } from '../src/routes/oidc.ts';
import { NO_MAILER, type Mailer, type MailMessage } from '../src/mail/mailer.ts';
import { recordingMailer, type RecordingMailer } from './recording-mailer.ts';
import { randomSessionKeys, type SessionKeys } from '../src/access/session-token.ts';
import type { AccessStore } from '../src/access/store.ts';
import {
  memoryCertificate,
  memoryHealthyData,
  type MemoryClient,
  type MemoryHealthyData,
  type MemoryHealthyDataOptions,
} from '@webarchi/healthydata-client/testing';

export const BASE_IRI = 'https://synarch.nl/id/';
/**
 * The app-api's client with the scopes of decision 6.1 (ADR-0015): no `shapes:write` and no
 * `validation:audit`. Every test of the operations runs with it, so each operation shows that the
 * app-api presents its client certificate and needs no other scope.
 */
export const APP_API_CLIENT: MemoryClient = {
  id: 'webarchi-app-api',
  scopes: ['triples:read', 'triples:write', 'triples:transaction', 'validation:read'],
};

export interface OperationsApp {
  readonly app: AppInstance;
  readonly healthyData: MemoryHealthyData;
  /** The editor behind the operations route, for a test that calls it without the route. */
  readonly editor: ModelEditor;
  /** The changes that the editor, the grants, and the templates announce (ADR-0019). */
  readonly changes: ModelChanges;
  /** The end users (ADR-0016), when the app was built with `access`. */
  readonly access?: {
    readonly store: AccessStore;
    readonly grants: GrantStore;
    readonly keys: SessionKeys;
    readonly authentication: Authentication;
    readonly cookieName: string;
    /** What the app-api mailed (ADR-0017): the one-time codes. */
    readonly mailer: RecordingMailer;
    /** The sign-ins by unknown identities (iteration 20b). */
    readonly attempts: AttemptStore;
  };
}

/** The system actor of the test app, as the server names it. */
export const SYSTEM_ACTOR = `${BASE_IRI}actor/system`;

/** The largest body of the routes that take a file (`importMaxBytes`), as the server's default. */
export const IMPORT_MAX_BYTES = 32 * 1024 * 1024;

/** The app over the given models, by their WebArchi ID. */
let created = 0;

export async function operationsApp(
  models: readonly (readonly [string, ArchimateModel])[],
  options: {
    /** The app-api's client certificate: {@link APP_API_CLIENT}'s by default, none with `null`. */
    readonly clientCertificate?: null;
    /** The installation's base IRI; {@link BASE_IRI} by default. */
    readonly baseIri?: string;
    readonly now?: () => Date;
    /** The installed relationship rules; core's generated matrix by default. */
    readonly rules?: () => Promise<RelationshipsMatrix>;
    /** The IDs of the installed viewpoints; core's own by default. */
    readonly viewpoints?: () => Promise<readonly string[]>;
    /** The images of the models, by model ID and then by their path in the archive. */
    readonly images?: Readonly<Record<string, ReadonlyMap<string, Uint8Array>>>;
    /**
     * Triples that are stored as they are, beside those of the models: for a model as an earlier
     * version stored it, which the mapping of today would refuse.
     */
    readonly stored?: readonly RdfTriple[];
    /** The timing and the limit of the event streams (ADR-0019); the app-api's by default. */
    readonly events?: {
      readonly heartbeatMs?: number;
      readonly recheckMs?: number;
      readonly maxStreamsPerUser?: number;
    };
    /** The origins of other shells (`WEBARCHI_APP_API_CORS_ORIGINS`); none by default. */
    readonly corsOrigins?: readonly string[];
    /** The proxies in front of the app-api (`WEBARCHI_APP_API_TRUST_PROXY`); none by default. */
    readonly trustProxy?: readonly string[];
    /** The limits of the layout of a generated view; the editor's own by default. */
    readonly layoutLimits?: Parameters<typeof createModelEditor>[0]['layoutLimits'];
    /**
     * The limits of the reading of an uploaded file, for the imports of a model, of a template,
     * and into a model; the app-api's by default (issue #358).
     */
    readonly readingLimits?: Parameters<typeof createModelEditor>[0]['readingLimits'];
    /** The capacity budget of a dataset in triples (ADR-0010); 200,000 by default. */
    readonly tripleBudget?: number;
    /**
     * The keys of the proofs of a restored content (issue #488), for a test that signs one itself;
     * a key of the editor's own by default.
     */
    readonly restoreKeys?: Parameters<typeof createModelEditor>[0]['restoreKeys'];
    /** The log, for a test that reads its lines: the level and where they go; silent by default. */
    readonly log?: { readonly level: LogLevel; readonly stream: LogStream };
    /**
     * The end users: the authentication of every request and the session routes, over the same
     * HealthyData; `nowSeconds` is the clock of the tokens.
     */
    readonly access?: {
      readonly nowSeconds?: () => number;
      readonly cookieSecure?: boolean;
      /** False for an installation without mail: every send is refused (ADR-0017). */
      readonly sendsMail?: boolean;
      /** The transport that sends, for a test of a transport's failure; one that records by default. */
      readonly mailer?: Mailer;
      /** The ways to sign in (iteration 20b): the local login on, no provider, by default. */
      readonly localLogin?: boolean;
      readonly provider?: {
        readonly name: string;
        readonly issuer?: string;
        readonly allowHttp?: boolean;
      };
      /** The first admin's address, the break-glass when the local login is off. */
      readonly breakGlassEmail?: string;
      /**
       * The provider of single sign-on (iteration 20b), as a client against a mock: its issuer and
       * discovery address, the client ID and secret, and the provisioning.
       */
      readonly oidc?: {
        readonly issuer: string;
        readonly discoveryUrl: string;
        readonly clientId: string;
        readonly clientSecret: string;
        readonly provision?: OidcProvision;
        readonly publicWebUrl?: string;
        /** The callbacks per client address in the window; the app-api's limit by default. */
        readonly callbackLimit?: number;
      };
    };
  } & MemoryHealthyDataOptions = {},
): Promise<OperationsApp> {
  const {
    clientCertificate: certificateOption,
    baseIri = BASE_IRI,
    now,
    rules,
    viewpoints,
    images,
    stored,
    access: accessOption,
    events,
    corsOrigins,
    trustProxy,
    layoutLimits,
    readingLimits,
    tripleBudget = 200_000,
    restoreKeys,
    log,
    ...memoryOptions
  } = options;
  const healthyData = memoryHealthyData(
    [
      ...models.flatMap(([modelId, model]) => {
        const modelImages = images?.[modelId];
        return modelToTriples(model, {
          baseIri,
          modelId,
          ...(modelImages === undefined ? {} : { images: modelImages }),
        });
      }),
      ...(stored ?? []),
    ],
    { clients: [APP_API_CLIENT], ...memoryOptions },
  );
  const client = createHealthyDataClient({
    baseUrl: new URL('http://healthydata.test'),
    timeoutMs: 1000,
    fetch: healthyData.fetch,
    ...(certificateOption === null
      ? {}
      : { clientCertificate: memoryCertificate(APP_API_CLIENT.id) }),
    // The request's actor, or the system actor, in its URI form, as the server does (ADR-0016).
    onBehalfOf: () => onBehalfOfActor(baseIri),
  });
  const changes = createModelChanges();
  const store = createModelStore(client, {
    writeTimeoutMs: 1000,
    maxBodyBytes: 64 * 1024 * 1024,
    tripleBudget,
  });
  const catalog = createModelCatalog({
    client,
    store,
    baseIri,
    ...(rules === undefined ? {} : { rules }),
    ...(now === undefined ? {} : { now }),
  });
  const access =
    accessOption === undefined
      ? undefined
      : (() => {
          // As the server makes them: one queue of writes, and the roles kept beside it.
          const accessData = createAccessData({
            client,
            store,
            baseIri,
            changes,
            ...(now === undefined ? {} : { now }),
          });
          const { access: accessStore, grants } = accessData;
          const keys = randomSessionKeys();
          const cookieName = 'webarchi_session_test';
          const cookieSecure = accessOption.cookieSecure ?? true;
          const methods = {
            localLogin: accessOption.localLogin ?? true,
            provider:
              accessOption.provider === undefined
                ? undefined
                : { name: accessOption.provider.name },
            breakGlassEmail: accessOption.breakGlassEmail,
          };
          const authentication = createAuthentication({
            store: accessStore,
            writes: accessData,
            keys,
            cookie: { name: cookieName, secure: cookieSecure },
            methods,
            ...(accessOption.nowSeconds === undefined ? {} : { now: accessOption.nowSeconds }),
          });
          return {
            store: accessStore,
            grants,
            changes: accessData.changes,
            relatedTripleIds: accessData.relatedTripleIds,
            whileDeleting: accessData.whileDeleting,
            keys,
            authentication,
            authorization: createAuthorization({
              grants: accessData.authority,
              client,
              baseIri,
            }),
            cookieName,
            cookieSecure,
            nowSeconds: accessOption.nowSeconds,
            methods,
            issuer: accessOption.provider?.issuer ?? accessOption.oidc?.issuer,
            allowHttp: accessOption.provider?.allowHttp ?? accessOption.oidc !== undefined,
            attempts: createAttemptStore(),
            oidc:
              accessOption.oidc === undefined
                ? undefined
                : {
                    client: createOidcClient({
                      config: {
                        issuer: accessOption.oidc.issuer,
                        discoveryUrl: new URL(accessOption.oidc.discoveryUrl),
                        clientId: accessOption.oidc.clientId,
                        clientSecretFile: '',
                        publicWebUrl: new URL(accessOption.oidc.publicWebUrl ?? 'https://web.test'),
                        name: 'Mock',
                        provision: accessOption.oidc.provision ?? 'none',
                        allowHttp: true,
                      },
                      readSecret: () => accessOption.oidc?.clientSecret ?? '',
                      ...(accessOption.nowSeconds === undefined
                        ? {}
                        : { now: accessOption.nowSeconds }),
                      retryAfterSeconds: 0,
                    }),
                    settings: {
                      provision: accessOption.oidc.provision ?? 'none',
                      publicWebUrl: new URL(accessOption.oidc.publicWebUrl ?? 'https://web.test'),
                    },
                    callbackLimit: accessOption.oidc.callbackLimit ?? STARTS_PER_CLIENT,
                  },
            mailer:
              accessOption.sendsMail === false
                ? {
                    ...recordingMailer(),
                    available: false,
                    send: (message: MailMessage) => NO_MAILER.send(message),
                  }
                : accessOption.mailer === undefined
                  ? recordingMailer()
                  : { ...recordingMailer(), ...accessOption.mailer },
          };
        })();
  // The owner's grant of a new model or template, for the request's user, as the server does.
  const ownerGrant =
    access === undefined
      ? undefined
      : (modelIri: string, at: string) => {
          const actor = requestActor(baseIri);
          return actor === systemActor(baseIri)
            ? []
            : access.grants.ownerGrantTriples(modelIri, actor, at);
        };
  const editor = createModelEditor({
    client,
    store,
    baseIri,
    maxUnpackedBytes: IMPORT_MAX_BYTES,
    ...(layoutLimits === undefined ? {} : { layoutLimits }),
    ...(readingLimits === undefined ? {} : { readingLimits }),
    ...(restoreKeys === undefined ? {} : { restoreKeys }),
    rules: rules ?? (() => Promise.resolve(relationshipsMatrix)),
    viewpoints: viewpoints ?? (() => Promise.resolve(VIEWPOINTS.map((viewpoint) => viewpoint.id))),
    changes: access?.changes ?? changes,
    ...(now === undefined ? {} : { now }),
    ...(access === undefined
      ? {}
      : { relatedTripleIds: access.relatedTripleIds, whileDeleting: access.whileDeleting }),
  });
  const app = await buildApp({
    config: {
      logLevel: log?.level ?? 'silent',
      revision: 'test',
      importMaxBytes: IMPORT_MAX_BYTES,
      ...(corsOrigins === undefined ? {} : { corsOrigins }),
      ...(trustProxy === undefined ? {} : { trustProxy }),
    },
    ...(log === undefined ? {} : { logStream: log.stream }),
    healthyData: client,
    events: { ...events, changes, baseIri },
    ...(access === undefined
      ? {}
      : {
          access: {
            authentication: access.authentication,
            authorization: access.authorization,
            grants: access.grants,
            baseIri,
            session: {
              store: access.store,
              authentication: access.authentication,
              keys: access.keys,
              limiter: createLoginLimiter(),
              mailer: access.mailer,
              codes: createCodeStore({ key: access.keys.current }),
              codeRequests: createCodeRequestLimits(),
              methods: access.methods,
              ...(access.nowSeconds === undefined ? {} : { now: access.nowSeconds }),
            },
            users: {
              issuer: access.issuer,
              allowHttp: access.allowHttp,
              attempts: access.attempts,
              store: access.store,
              authentication: access.authentication,
              mailer: access.mailer,
              ...(access.nowSeconds === undefined ? {} : { now: access.nowSeconds }),
            },
            oidc: {
              client: access.oidc?.client,
              settings: access.oidc?.settings,
              store: access.store,
              authentication: access.authentication,
              keys: access.keys,
              cookie: { name: access.cookieName, secure: access.cookieSecure },
              attempts: access.attempts,
              starts: createRequestLimiter(STARTS_PER_CLIENT, STARTS_WINDOW_SECONDS),
              callbacks: createRequestLimiter(
                access.oidc?.callbackLimit ?? STARTS_PER_CLIENT,
                STARTS_WINDOW_SECONDS,
              ),
              systemActor: uriFormOf(systemActor(baseIri)),
              ...(access.nowSeconds === undefined ? {} : { now: access.nowSeconds }),
            },
          },
        }),
    metamodel: createMetamodelService(() => Promise.reject(new Error('unused'))),
    models: createModelImporter({
      store,
      baseIri,
      newModelId: () => `created-${String(++created)}`,
      maxUnpackedBytes: IMPORT_MAX_BYTES,
      ...(readingLimits === undefined ? {} : { readingLimits }),
      ...(ownerGrant === undefined ? {} : { extraTriples: ownerGrant }),
    }),
    catalog,
    reader: createModelReader({ client, baseIri }),
    editor,
    templates: createTemplateService({
      client,
      store,
      catalog,
      baseIri,
      newTemplateId: () => `template-${String(++created)}`,
      maxUnpackedBytes: IMPORT_MAX_BYTES,
      ...(readingLimits === undefined ? {} : { readingLimits }),
      changes: access?.changes ?? changes,
      ...(now === undefined ? {} : { now }),
      ...(ownerGrant === undefined ? {} : { extraTriples: ownerGrant }),
      ...(access === undefined
        ? {}
        : { relatedTripleIds: access.relatedTripleIds, whileDeleting: access.whileDeleting }),
    }),
  });
  return {
    app,
    healthyData,
    editor,
    changes,
    ...(access === undefined
      ? {}
      : {
          access: {
            store: access.store,
            grants: access.grants,
            keys: access.keys,
            authentication: access.authentication,
            cookieName: access.cookieName,
            mailer: access.mailer,
            attempts: access.attempts,
          },
        }),
  };
}

/** A schema, and those inside it, with no property beyond the ones that it names. */
function strictly(schema: unknown): unknown {
  if (Array.isArray(schema)) {
    return schema.map(strictly);
  }
  if (schema === null || typeof schema !== 'object') {
    return schema;
  }
  const strict: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema)) {
    strict[key] = strictly(value);
  }
  if (
    strict.type === 'object' &&
    strict.properties !== undefined &&
    strict.additionalProperties === undefined
  ) {
    strict.additionalProperties = false;
  }
  return strict;
}

/**
 * The result of an operation with no property beyond the contract's. The routes write it with
 * JSON.stringify, past the schema's serializer, which used to leave out what the schema does not
 * name (#76, #112): every answer of the tests is held to this.
 */
const exactResult = Compile(strictly(OperationResult) as typeof OperationResult);

/** Expects a `200` answer of an operation to hold no property beyond the contract's. */
export function expectExactResult(response: { readonly statusCode: number; json(): unknown }) {
  if (response.statusCode === 200) {
    const answer = response.json();
    expect(exactResult.Check(answer), JSON.stringify([...exactResult.Errors(answer)][0])).toBe(
      true,
    );
  }
}

/** Sends one operation to the model, `m1` by default, and holds its answer to the contract. */
export async function operate(
  app: AppInstance,
  operation: Operation,
  options: { readonly dryRun?: boolean; readonly modelId?: string } = {},
) {
  const response = await app.inject({
    method: 'POST',
    url: `/api/models/${options.modelId ?? 'm1'}/operations`,
    payload: {
      operation,
      ...(options.dryRun === undefined ? {} : { dryRun: options.dryRun }),
    },
  });
  expectExactResult(response);
  return response;
}

/** The read route that gives an object's details with its version. */
export function routeOf(target: Target, modelId = 'm1'): string {
  switch (target.kind) {
    case 'model':
      return `/api/models/${modelId}`;
    case 'concept':
      return `/api/models/${modelId}/concepts/${target.id}`;
    case 'folder':
      return `/api/models/${modelId}/tree/${target.id}`;
    case 'view':
      return `/api/models/${modelId}/views/${target.id}`;
    case 'component':
      // A diagram component has no read model of its own: its view answers its version, and so
      // does the versions route.
      return `/api/models/${modelId}/versions?ids=${encodeURIComponent(target.id)}`;
  }
}

/** The version of an object as its read model answers it. */
export async function versionOf(app: AppInstance, target: Target, modelId = 'm1') {
  const response = await app.inject({ url: routeOf(target, modelId) });
  if (response.statusCode !== 200) {
    throw new Error(`${routeOf(target, modelId)} answered HTTP ${String(response.statusCode)}`);
  }
  const body = response.json<{ version?: string; items?: { version: string }[] }>();
  const version = body.version ?? body.items?.[0]?.version;
  if (version === undefined) {
    throw new Error(`${routeOf(target, modelId)} answered no version`);
  }
  return version;
}

/** The key of an object with a version: `model`, or its kind and Archi ID. */
export const targetKey = (target: VersionedTarget): string =>
  target.kind === 'model' ? 'model' : `${target.kind}:${target.id}`;

/**
 * The version of every object of a stored model as its read answers it (ADR-0014), by
 * {@link targetKey}: the model, and each folder, concept, view, diagram component, and
 * specialization, from the stored triples of the mapping, without a read through the app-api.
 */
export function versionsOfEveryObject(
  healthyData: MemoryHealthyData,
  modelId = 'm1',
  baseIri = BASE_IRI,
): Map<string, { readonly target: VersionedTarget; readonly version: string }> {
  const model = modelIri(baseIri, modelId);
  const stored = healthyData.stored().map(({ id, triple }) => ({
    id,
    subject: triple.subject,
    predicate: triple.predicate,
    object: triple.object.value,
  }));
  const targets = new Map<string, VersionedTarget>();
  for (const { subject } of stored) {
    const target: VersionedTarget | undefined =
      subject === model ? { kind: 'model' } : refOf(model, subject);
    if (target !== undefined) {
      targets.set(subject, target);
    }
  }
  const versions = storedVersions(targets.keys(), stored);
  return new Map(
    [...targets].map(([subject, target]) => [
      targetKey(target),
      { target, version: versions.get(subject) ?? '' },
    ]),
  );
}

/** The versions of every object of a model, as {@link versionsOfEveryObject} gives them. */
export type EveryVersion = ReturnType<typeof versionsOfEveryObject>;

/** The objects that the model held before and after an operation, whose version changed. */
export function changedObjects(before: EveryVersion, after: EveryVersion): string[] {
  return [...before].flatMap(([key, { version }]) => {
    const now = after.get(key)?.version;
    return now === undefined || now === version ? [] : [key];
  });
}

/**
 * The objects whose versions an operation changed and which its answer does not give as a client
 * follows its own change (ADR-0014, issue #365): each with its version after the operation, and
 * each whose version the operation does not expect also with the version it had (`previous`).
 * Empty when the answer gives them all.
 */
export function unansweredChanges(
  before: EveryVersion,
  after: EveryVersion,
  operation: Operation,
  answer: OperationResult,
): string[] {
  const named = new Set(
    expectations(operation as Parameters<typeof expectations>[0]).map(({ target }) =>
      targetKey(target),
    ),
  );
  const answered = new Map(answer.versions.map((version) => [targetKey(version.target), version]));
  return changedObjects(before, after).flatMap((key) => {
    const given = answered.get(key);
    const previous = named.has(key) ? undefined : before.get(key)?.version;
    return given?.version === after.get(key)?.version && given?.previous === previous
      ? []
      : [`${key}: ${JSON.stringify(given)}, ${String(previous)} before`];
  });
}

/** An operation as the editing package takes it: the generated client's type of the contract. */
type ClientOperation = Parameters<typeof expectations>[0];

/** An edit of an object that depends on nothing that was read: a rename, of a specialization too. */
export const independentEdit = (target: VersionedTarget, expected: string): ClientOperation =>
  target.kind === 'profile'
    ? { type: 'setProfile', target, name: 'Edited', expected }
    : { type: 'rename', target, name: 'Edited', expected };

/**
 * The objects whose versions an operation changed and which a client does not follow when it
 * records the answer as its own edit (`OwnVersions`, ADR-0014, issue #365): for each, an edit that
 * depends on nothing, built on the version before the operation, is not moved on to the version
 * after it. An object that the operation changes without expecting its version is followed only
 * when the table of the own versions decides what the type changes of such objects (`answered`),
 * so this holds the table to what the operation changed. Empty when every object is followed.
 */
export function unfollowedChanges(
  before: EveryVersion,
  after: EveryVersion,
  operation: Operation,
  answer: OperationResult,
): string[] {
  const own = new OwnVersions();
  own.record(operation as ClientOperation, answer.versions);
  return changedObjects(before, after).flatMap((key) => {
    const was = before.get(key);
    const now = after.get(key)?.version;
    const moved =
      was === undefined
        ? undefined
        : expectations(own.rebase(independentEdit(was.target, was.version)))[0]?.expected;
    return moved !== undefined && moved === now
      ? []
      : [`${key}: ${String(moved)}, ${String(now)} after`];
  });
}

/** Whether the read model of an object finds it. */
export async function exists(app: AppInstance, target: Target, modelId = 'm1') {
  const { statusCode } = await app.inject({ url: routeOf(target, modelId) });
  if (statusCode !== 200 && statusCode !== 404) {
    throw new Error(`${routeOf(target, modelId)} answered HTTP ${String(statusCode)}`);
  }
  return statusCode === 200;
}

/**
 * A copy of the model with the object added to the children of the view, and every connection it
 * starts listed at its target (`targetConnections`), as the in-memory model keeps them.
 */
export function withChildOfView(
  model: ArchimateModel,
  viewId: string,
  child: ModelObject,
): ArchimateModel {
  const copy = structuredClone(model);
  const connections = (
    (child as { sourceConnections?: { id: string; target: string }[] }).sourceConnections ?? []
  ).map(({ id, target }) => ({ id, target }));
  visitModel(copy, (object) => {
    const item = object as { id?: string; children?: ModelObject[]; targetConnections?: string[] };
    if (item.id === viewId) {
      item.children = [...(item.children ?? []), child];
    }
    for (const connection of connections) {
      if (item.id === connection.target) {
        item.targetConnections = [...(item.targetConnections ?? []), connection.id];
      }
    }
  });
  return copy;
}
