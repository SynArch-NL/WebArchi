// The app as the server composes it (`composeApp`, #316) over HealthyData in memory, for the tests:
// models stored as the import stores them, the end users, and helpers to operate and to read
// versions. A test of something else than the end users has a fixed owner of its models signed in
// (fixed-owner.ts); a test of the end users asks for `access` and signs in itself.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  isRelationshipType,
  RDF_CLASSES,
  RDF_TERMS,
  relationshipsMatrix,
  VIEWPOINTS,
  visitModel,
  type ArchimateModel,
  type ModelObject,
  type RelationshipsMatrix,
} from '@webarchi/core';
import { expectations, OwnVersions } from '@webarchi/editing';
import type { ClientCertificate } from '@webarchi/healthydata-client';
import {
  modelIri,
  modelToTriples,
  refOf,
  triplesToModel,
  type RdfTriple,
} from '@webarchi/model-rdf';
import { Compile } from 'typebox/compile';
import { expect, vi } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { composeApp, type Substitutes } from '../src/compose.ts';
import { loadConfig, type Environment, type LogLevel, type OidcProvision } from '../src/config.ts';
import type { HealthyDataClient } from '../src/healthydata/client.ts';
import type { InstalledMetamodel } from '../src/metamodel/installed-metamodel.ts';
import { createMetamodelService, type MetamodelService } from '../src/metamodel/service.ts';
import type { ModelChanges } from '../src/models/changes.ts';
import {
  OperationResult,
  type Operation,
  type Target,
  type VersionedTarget,
} from '../src/models/operations-contract.ts';
import type { ModelEditor } from '../src/models/operations.ts';
import { storedVersions } from '../src/models/versions.ts';
import type { Authentication } from '../src/access/authentication.ts';
import type { Authorization } from '../src/access/authorization.ts';
import type { GrantStore } from '../src/access/grants.ts';
import type { AttemptStore } from '../src/access/attempts.ts';
import type { LogStream } from '../src/request-log.ts';
import type { Mailer } from '../src/mail/mailer.ts';
import { ownerIri, ownerTriples, signInOwner } from './fixed-owner.ts';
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
  /** The app-api's client of {@link healthyData}, for a test that reads past the routes. */
  readonly client: HealthyDataClient;
  /** The editor behind the operations route, for a test that calls it without the route. */
  readonly editor: ModelEditor;
  /** The changes that the editor, the grants, and the templates announce (ADR-0019). */
  readonly changes: ModelChanges;
  /** The end users (ADR-0016). */
  readonly access: {
    readonly store: AccessStore;
    readonly grants: GrantStore;
    readonly keys: SessionKeys;
    readonly authentication: Authentication;
    readonly authorization: Authorization;
    readonly cookieName: string;
    /** What the app-api mailed (ADR-0017): the one-time codes. */
    readonly mailer: RecordingMailer;
    /** The sign-ins by unknown identities (iteration 20b). */
    readonly attempts: AttemptStore;
  };
  /** The token of the fixed owner, whom `app.inject` signs in; none with the option `access`. */
  readonly ownerToken: string | undefined;
  /**
   * The requests that reached the handler of their route, as `GET /api/models/:modelId`, in order.
   * The hooks before it read the user and the role in the same storage, and a failure there has the
   * status, the code, and the message of one in the route: a test of a route's own failure shows
   * by this list that the route failed, and not a hook.
   */
  readonly handled: readonly string[];
}

/** The system actor of the test app, as the server names it. */
export const SYSTEM_ACTOR = `${BASE_IRI}actor/system`;

/** The fixed owner of the test's models, the actor of the test's own edits. */
export const OWNER = ownerIri(BASE_IRI);

/** The largest body of the routes that take a file (`importMaxBytes`), as the server's default. */
export const IMPORT_MAX_BYTES = 32 * 1024 * 1024;

const COOKIE_NAME = 'webarchi_session_test';

/** The provider of single sign-on that a test configures, a mock or an address nobody calls. */
interface TestProvider {
  readonly name?: string;
  readonly issuer?: string;
  readonly allowHttp?: boolean;
  readonly discoveryUrl?: string;
  readonly clientId?: string;
  readonly clientSecret?: string;
  readonly provision?: OidcProvision;
  readonly publicWebUrl?: string;
}

/** What a test of the end users configures, or gives in place of what the app-api has. */
interface AccessOptions {
  /** The clock of the tokens. */
  readonly nowSeconds?: () => number;
  /** False for an installation without mail: every send is refused (ADR-0017). */
  readonly sendsMail?: boolean;
  /** The transport that sends, for a test of a transport's failure; one that records by default. */
  readonly mailer?: Mailer;
  /** The ways to sign in (iteration 20b): the local login on, no provider, by default. */
  readonly localLogin?: boolean;
  readonly provider?: TestProvider;
  /** The provider as a client against a mock, over plain HTTP. */
  readonly oidc?: TestProvider;
  /** The first admin's address, the break-glass when the local login is off. */
  readonly breakGlassEmail?: string;
}

/** The settings of single sign-on, with the client secret in a file as the server reads it. */
function providerSettings(
  provider: TestProvider | undefined,
  secretFile: string | undefined,
): Environment {
  return provider === undefined
    ? {}
    : {
        WEBARCHI_OIDC_ISSUER: provider.issuer ?? 'https://login.example.org',
        WEBARCHI_OIDC_DISCOVERY_URL: provider.discoveryUrl,
        WEBARCHI_OIDC_CLIENT_ID: provider.clientId ?? 'webarchi-test',
        WEBARCHI_OIDC_CLIENT_SECRET_FILE: secretFile ?? '/no/client/secret',
        WEBARCHI_OIDC_NAME: provider.name ?? 'Mock',
        WEBARCHI_OIDC_PROVISION: provider.provision,
        WEBARCHI_OIDC_ALLOW_HTTP: String(provider.allowHttp ?? false),
        WEBARCHI_PUBLIC_WEB_URL: provider.publicWebUrl ?? 'https://web.test',
      };
}

/** The installed metamodel by core's tables, whose contract no test of the harness asks for. */
function metamodelOf(rules: () => Promise<RelationshipsMatrix>): MetamodelService {
  return createMetamodelService(async () => ({
    get contract(): InstalledMetamodel['contract'] {
      throw new Error('This test installs no metamodel');
    },
    matrix: await rules(),
    viewpoints: VIEWPOINTS,
  }));
}

const MODEL_CLASS = RDF_CLASSES.ArchimateModel.iri;

let created = 0;

/** The app over the given models, by their WebArchi ID. */
export async function operationsApp(
  models: readonly (readonly [string, ArchimateModel])[],
  options: {
    /** The app-api's client certificate: {@link APP_API_CLIENT}'s by default. */
    readonly clientCertificate?: ClientCertificate;
    /** The installation's base IRI; {@link BASE_IRI} by default. */
    readonly baseIri?: string;
    readonly now?: () => Date;
    /** The installed relationship rules; core's generated matrix by default. */
    readonly rules?: () => Promise<RelationshipsMatrix>;
    /** The installed metamodel, for a test of its own; core's tables with `rules` by default. */
    readonly metamodel?: MetamodelService;
    /** The images of the models, by model ID and then by their path in the archive. */
    readonly images?: Readonly<Record<string, ReadonlyMap<string, Uint8Array>>>;
    /**
     * Triples that are stored as they are, beside those of the models: for a model as an earlier
     * version stored it, which the mapping of today would refuse.
     */
    readonly stored?: readonly RdfTriple[];
    /**
     * Models that are not stored and on which the fixed owner holds a grant all the same, as when
     * a model was deleted while the grant was given: the routes then find no model, where without
     * the grant the authorization refuses the request before they look.
     */
    readonly grantedButGone?: readonly string[];
    /** The timing and the limit of the event streams (ADR-0019); the app-api's by default. */
    readonly events?: NonNullable<Substitutes['events']>;
    /** The origins of other shells (`WEBARCHI_APP_API_CORS_ORIGINS`); none by default. */
    readonly corsOrigins?: readonly string[];
    /** The proxies in front of the app-api (`WEBARCHI_APP_API_TRUST_PROXY`); none by default. */
    readonly trustProxy?: readonly string[];
    /** The limits of the layout of a generated view; the editor's own by default. */
    readonly layoutLimits?: NonNullable<Substitutes['layoutLimits']>;
    /**
     * The limits of the reading of an uploaded file, for the imports of a model, of a template,
     * and into a model; the app-api's by default (issue #358).
     */
    readonly readingLimits?: NonNullable<Substitutes['readingLimits']>;
    /** The capacity budget of a dataset in triples (ADR-0010); 200,000 by default. */
    readonly tripleBudget?: number;
    /** The largest file that an import takes, in bytes; {@link IMPORT_MAX_BYTES} by default. */
    readonly importMaxBytes?: number;
    /** The IDs of the new models; `created-<n>` by default. */
    readonly newModelId?: () => string;
    /**
     * The session keys, which sign the proofs of a restored content too (issue #488), for a test
     * that signs one itself; random ones by default.
     */
    readonly restoreKeys?: SessionKeys;
    /** The log, for a test that reads its lines: the level and where they go; silent by default. */
    readonly log?: { readonly level: LogLevel; readonly stream: LogStream };
    /**
     * A test of the end users, which stores and signs in its users itself: no fixed owner is
     * stored, and a request without a session is anonymous.
     */
    readonly access?: AccessOptions;
  } & MemoryHealthyDataOptions = {},
): Promise<OperationsApp> {
  const {
    clientCertificate = memoryCertificate(APP_API_CLIENT.id),
    baseIri = BASE_IRI,
    now,
    rules = () => Promise.resolve(relationshipsMatrix),
    metamodel = metamodelOf(rules),
    images,
    stored = [],
    grantedButGone = [],
    access,
    events,
    corsOrigins = [],
    trustProxy = [],
    layoutLimits,
    readingLimits,
    tripleBudget = 200_000,
    importMaxBytes = IMPORT_MAX_BYTES,
    newModelId = () => `created-${String(++created)}`,
    restoreKeys: sessionKeys = randomSessionKeys(),
    log,
    ...memoryOptions
  } = options;
  const content = [
    ...models.flatMap(([modelId, model]) => {
      const modelImages = images?.[modelId];
      return modelToTriples(model, {
        baseIri,
        modelId,
        ...(modelImages === undefined ? {} : { images: modelImages }),
      });
    }),
    ...stored,
  ];
  const storedModels = new Set(
    content
      .filter(
        ({ predicate, object }) => predicate === RDF_TERMS.type && object.value === MODEL_CLASS,
      )
      .map(({ subject }) => subject),
  );
  const owned = [...storedModels, ...grantedButGone.map((modelId) => modelIri(baseIri, modelId))];
  const healthyData = memoryHealthyData(
    [...(access === undefined ? ownerTriples(baseIri, owned) : []), ...content],
    { clients: [APP_API_CLIENT], ...memoryOptions },
  );
  const provider =
    access?.oidc === undefined ? access?.provider : { allowHttp: true, ...access.oidc };
  // The client secret in a file of the test's own, removed when the app closes.
  const secrets =
    provider?.clientSecret === undefined
      ? undefined
      : mkdtempSync(join(tmpdir(), 'webarchi-test-secrets-'));
  const secretFile = secrets === undefined ? undefined : join(secrets, 'client-secret');
  if (secretFile !== undefined) {
    writeFileSync(secretFile, `${provider?.clientSecret ?? ''}\n`);
  }
  const mailer = recordingMailer();
  const config = loadConfig({
    HEALTHYDATA_API_BASE_URL: 'http://healthydata.test',
    HEALTHYDATA_TIMEOUT_MS: '1000',
    HEALTHYDATA_BODY_LIMIT_BYTES: String(64 * 1024 * 1024),
    WEBARCHI_SEMANTIC_BASE_IRI: baseIri,
    WEBARCHI_IMPORT_MAX_BYTES: String(importMaxBytes),
    WEBARCHI_DATASET_TRIPLE_BUDGET: String(tripleBudget),
    WEBARCHI_REVISION: 'test',
    WEBARCHI_APP_API_LOG_LEVEL: log?.level ?? 'silent',
    WEBARCHI_APP_API_CORS_ORIGINS: corsOrigins.join(','),
    WEBARCHI_APP_API_TRUST_PROXY: trustProxy.join(','),
    WEBARCHI_SESSION_COOKIE_NAME: COOKIE_NAME,
    WEBARCHI_BOOTSTRAP_ADMIN_EMAIL: access?.breakGlassEmail,
    WEBARCHI_LOCAL_LOGIN: String(access?.localLogin ?? true),
    ...providerSettings(provider, secretFile),
  });
  // The fixed owner and the owner's roles are looked up at the first request that needs them, and
  // kept from then on: the clocks that they are kept by stand still, so that no lookup comes in
  // between however long the test takes under load, and a test can count the calls of its requests
  // (`lookUpOwner`).
  const signedInAt = Math.floor(Date.now() / 1000);
  const nowSeconds = access === undefined ? () => signedInAt : access.nowSeconds;
  const composition = await composeApp(config, {
    healthyData: { fetch: healthyData.fetch, clientCertificate },
    metamodel,
    sessionKeys,
    newModelId,
    newTemplateId: () => `template-${String(++created)}`,
    ...(access?.sendsMail === false ? {} : { mailer: access?.mailer ?? mailer }),
    ...(now === undefined ? {} : { now }),
    ...(nowSeconds === undefined ? {} : { nowSeconds }),
    ...(access === undefined ? { rolesNow: () => 0 } : {}),
    ...(layoutLimits === undefined ? {} : { layoutLimits }),
    ...(readingLimits === undefined ? {} : { readingLimits }),
    ...(events === undefined ? {} : { events }),
    ...(log === undefined ? {} : { logStream: log.stream }),
  });
  const { app, accessData, authentication, authorization } = composition;
  const handled: string[] = [];
  app.addHook('preHandler', (request, _reply, done) => {
    handled.push(`${request.method} ${request.routeOptions.url ?? ''}`);
    done();
  });
  if (secrets !== undefined) {
    app.addHook('onClose', () => {
      rmSync(secrets, { recursive: true, force: true });
    });
  }
  return {
    app,
    healthyData,
    client: composition.client,
    editor: composition.editor,
    changes: composition.changes,
    access: {
      store: accessData.access,
      grants: accessData.grants,
      keys: sessionKeys,
      authentication,
      authorization,
      cookieName: COOKIE_NAME,
      mailer: access?.mailer === undefined ? mailer : { ...mailer, ...access.mailer },
      attempts: composition.attempts,
    },
    ownerToken: access === undefined ? signInOwner(app, sessionKeys, signedInAt) : undefined,
    handled,
  };
}

/**
 * Runs `work` with the authorization out of the way: every request that is signed in passes as an
 * owner. For what stands behind it and answers a request that the authorization refuses first, such
 * as the contract's own check of a model's ID.
 */
export async function pastAuthorization(
  { access }: Pick<OperationsApp, 'access'>,
  work: () => Promise<void>,
): Promise<void> {
  const authorize = vi.spyOn(access.authorization, 'authorize').mockImplementation((request) => {
    request.modelAccess = { role: 'owner', manage: true };
    return Promise.resolve();
  });
  try {
    await work();
  } finally {
    authorize.mockRestore();
  }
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

/**
 * The last change of the stored model `m1` (ADR-0014) as its triples say it, without a read through
 * the app-api: who made it, when, and with which operation. Each is a list, so that a value of the
 * change before that stayed shows.
 */
export function storedLastChange(healthyData: MemoryHealthyData) {
  const model = modelIri(BASE_IRI, 'm1');
  const own = healthyData.stored().filter(({ triple }) => triple.subject === model);
  const values = (predicate: string) =>
    own
      .filter(({ triple }) => triple.predicate === predicate)
      .map(({ triple }) => triple.object.value);
  return {
    by: values(RDF_TERMS.lastChangedBy),
    at: values(RDF_TERMS.lastChangedAt),
    operation: values(RDF_TERMS.lastOperation),
  };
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

/**
 * The objects that each view of a stored model holds, at any depth and without its connections, each
 * with its container: by the view's Archi ID, those of the objects.
 */
export function objectsOfViews(
  healthyData: MemoryHealthyData,
  modelId = 'm1',
): Map<string, ReadonlyMap<string, string>> {
  const { model } = triplesToModel(
    healthyData.stored().map(({ triple }) => triple),
    modelIri(BASE_IRI, modelId),
  );
  const idOf = (object: ModelObject) => (object as unknown as { id: string }).id;
  const views = new Map<string, ReadonlyMap<string, string>>();
  visitModel(model, (object) => {
    if (object.eClass !== 'ArchimateDiagramModel' && object.eClass !== 'SketchModel') {
      return;
    }
    const held = new Map<string, string>();
    const hold = (container: ModelObject) => {
      for (const child of (container as { children?: readonly ModelObject[] }).children ?? []) {
        held.set(idOf(child), idOf(container));
        hold(child);
      }
    };
    hold(object);
    views.set(idOf(object), held);
  });
  return views;
}

/**
 * What came into the views that a stored model had before, by the Archi IDs of the objects: those
 * that a view did not hold (`added`), and with them those that it held in another container
 * (`brought`).
 */
export function broughtIntoViews(
  before: ReadonlyMap<string, ReadonlyMap<string, string>>,
  after: ReadonlyMap<string, ReadonlyMap<string, string>>,
): { readonly added: string[]; readonly brought: string[] } {
  const brought = [...before].flatMap(([view, held]) =>
    [...(after.get(view) ?? [])]
      .filter(([id, container]) => held.get(id) !== container)
      .map(([id]) => ({ id, added: !held.has(id) })),
  );
  return {
    added: brought.filter(({ added }) => added).map(({ id }) => id),
    brought: brought.map(({ id }) => id),
  };
}

/** The relationships of a stored model, each as its Archi ID, its type, and its two ends. */
export function relationshipsOf(healthyData: MemoryHealthyData, modelId = 'm1'): string[] {
  const { model } = triplesToModel(
    healthyData.stored().map(({ triple }) => triple),
    modelIri(BASE_IRI, modelId),
  );
  const relationships: string[] = [];
  visitModel(model, (object) => {
    if (isRelationshipType(object.eClass)) {
      const { id, source, target } = object as unknown as Record<string, string>;
      relationships.push([id, object.eClass, source, target].join(' '));
    }
  });
  return relationships.sort();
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
