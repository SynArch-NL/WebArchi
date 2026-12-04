// What a failure of the storage answers and what it leaves in the log (#308, ADR-0015). The app
// is the real one over HealthyData in memory, which a test makes fail the three ways a storage
// fails: a network error with its cause, an answer of HealthyData's own with a message, and a
// refusal of the request or of the client. The log is the real logger's, read line by line.
//
// For every route file: the answer has the status and the reason code of the failure and a fixed
// message, and nothing of what the storage said, of the network error, or of a file; the request
// leaves one line in the log with the reason code, the status, and that detail. The health route,
// which anyone may call, says how its dependencies stand and logs why.

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { visitModel, type ArchimateModel, type ModelObject } from '@webarchi/core';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { bootstrapAccess } from '../src/access/bootstrap.ts';
import { buildApp } from '../src/app.ts';
import { STORAGE_FAILURE_MESSAGES } from '../src/errors.ts';
import { HealthyDataError, type HealthyDataProbe } from '../src/healthydata/client.ts';
import { MetamodelError } from '../src/metamodel/installed-metamodel.ts';
import { createMetamodelService, type MetamodelStatus } from '../src/metamodel/service.ts';
import { STORE_REFUSAL_MESSAGES } from '../src/models/model-store.ts';
import { createModelReader } from '../src/models/reader.ts';
import { fakeHealthyData } from './fake-healthydata.ts';
import { SYSTEM_ACTOR, operationsApp, versionOf, type OperationsApp } from './operations-app.ts';
import { UNUSED_EDITOR, UNUSED_IMPORTER, UNUSED_TEMPLATES } from './unused-editor.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const file = readFileSync(ARCHISURANCE);
const archisurance = loadArchimateFile(new Uint8Array(file)).model;
/** Archisurance's business actor "Client". */
let client = '';
visitModel(archisurance, (object: ModelObject) => {
  const values = object as unknown as { id?: string; name?: string; eClass: string };
  if (values.eClass === 'BusinessActor' && values.name === 'Client') {
    client = values.id ?? '';
  }
});

const PASSWORD = 'a password of twelve or more';
const ADMIN_EMAIL = 'admin@example.org';
const silentLog = { info: () => undefined, warn: () => undefined, error: () => undefined };
const WARN = 40;
const ERROR = 50;

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/**
 * The ways the storage fails, each with what it says, which belongs in the log and in no answer:
 * a host and an address, a table of the database and a file of the server, the field that
 * HealthyData refused, and the scope that the client lacks.
 */
const FAILURES = {
  'a network error with its cause': {
    answer: (): Response => {
      throw new TypeError('fetch failed', {
        cause: new Error('connect ECONNREFUSED 10.9.8.7:3000 (healthydata.internal.example)'),
      });
    },
    says: ['ECONNREFUSED', '10.9.8.7', 'healthydata.internal.example'],
  },
  'an answer 500 with a message': {
    answer: (request: Request) =>
      json(
        {
          statusCode: 500,
          message: 'relation "triples_private" does not exist at /srv/healthydata/dist/main.js:12',
          path: new URL(request.url).pathname,
        },
        500,
      ),
    says: ['triples_private', '/srv/healthydata/dist/main.js'],
  },
  'a refusal 400 of the request': {
    answer: () =>
      json({ statusCode: 400, message: 'insert.0.object.value must be shorter than 4096' }, 400),
    says: ['insert.0.object.value', 'must be shorter'],
  },
  'a refusal 403 of the client': {
    answer: () => json({ statusCode: 403, message: 'triples:transaction scope required' }, 403),
    says: ['triples:transaction', 'scope required'],
  },
} as const;
type FailureName = keyof typeof FAILURES;
const FAILURE_NAMES = Object.keys(FAILURES) as FailureName[];
/** What no answer holds, whatever failed: the storage's name, its routes, and what it said. */
const NEVER_ANSWERED = [
  'HealthyData',
  '/triples',
  '/validation/capabilities',
  'answered HTTP',
  'fetch failed',
  ...FAILURE_NAMES.flatMap((name) => FAILURES[name].says),
];

/** A line of the log, as the logger wrote it. */
interface LogLine {
  readonly level: number;
  readonly msg?: string;
  readonly reqId?: string;
  readonly code?: string;
  readonly statusCode?: number;
  readonly err?: { readonly type?: string; readonly message?: string; readonly stack?: string };
  readonly raw: string;
  readonly [key: string]: unknown;
}

/** The app with its log, and the failure that its HealthyData answers with now. */
interface Failing {
  readonly built: OperationsApp;
  readonly lines: LogLine[];
  /** Makes the calls that `only` names, every call but `/health` by default, fail from now on. */
  fail(name: FailureName | undefined, only?: (request: Request) => boolean): void;
}

async function failingApp(access: boolean): Promise<Failing> {
  const lines: LogLine[] = [];
  let failure: FailureName | undefined;
  let only: ((request: Request) => boolean) | undefined;
  const built = await operationsApp([['m1', archisurance]], {
    log: {
      level: 'info',
      stream: { write: (raw) => lines.push({ ...(JSON.parse(raw) as LogLine), raw }) },
    },
    instead: (request) =>
      failure !== undefined &&
      new URL(request.url).pathname !== '/health' &&
      (only === undefined || only(request))
        ? FAILURES[failure].answer(request)
        : undefined,
    ...(access ? { access: {} } : {}),
  });
  return {
    built,
    lines,
    fail(name, which) {
      failure = name;
      only = which;
    },
  };
}

/**
 * Sends a request while the storage fails, and returns its answer with the lines that the log got
 * for it, up to Fastify's line that ends it.
 */
async function failed(
  app: Failing,
  name: FailureName,
  request: InjectOptions,
  only?: (request: Request) => boolean,
) {
  const from = app.lines.length;
  app.fail(name, only);
  let response;
  try {
    response = await app.built.app.inject(request);
  } finally {
    app.fail(undefined);
  }
  await vi.waitFor(() => {
    expect(app.lines.slice(from).map((line) => line.msg)).toContain('request completed');
  });
  return { response, of: app.lines.slice(from) };
}

/**
 * Expects the answer of a failure of the storage: the status, the reason code, the fixed message,
 * and nothing of the storage's; and its one line in the log, of the request, with the code, the
 * status, and what the storage said.
 */
function expectStorageFailure(
  { response, of }: Awaited<ReturnType<typeof failed>>,
  name: FailureName,
  statusCode: number,
  code: string,
): void {
  expect(response.statusCode, response.body).toBe(statusCode);
  expect(response.json()).toMatchObject({
    statusCode,
    code,
    message: STORAGE_FAILURE_MESSAGES[code],
  });
  expect(STORAGE_FAILURE_MESSAGES[code]).toBeTypeOf('string');
  for (const text of NEVER_ANSWERED) {
    expect(response.body).not.toContain(text);
  }
  const failures = of.filter((line) => line.msg === 'request failed');
  expect(failures).toHaveLength(1);
  const [line] = failures;
  expect(line).toMatchObject({ level: statusCode === 500 ? ERROR : WARN, code, statusCode });
  expect(line?.reqId).toBe(of.find((each) => each.msg === 'incoming request')?.reqId);
  for (const text of FAILURES[name].says) {
    expect(line?.err?.message).toContain(text);
  }
  expect(line?.err?.stack).toContain('Error');
}

/** The status and the code of a failed write, by the way the storage failed (ADR-0014, ADR-0015). */
const OF_A_WRITE: Readonly<Record<FailureName, readonly [number, string]>> = {
  'a network error with its cause': [503, 'StorageUnavailable'],
  'an answer 500 with a message': [503, 'StorageUnavailable'],
  'a refusal 400 of the request': [500, 'StorageRejected'],
  'a refusal 403 of the client': [503, 'WritesDisabled'],
};
const isTransaction = (request: Request) =>
  request.method === 'POST' && new URL(request.url).pathname === '/triples/transaction';
const isBatch = (request: Request) =>
  request.method === 'POST' && new URL(request.url).pathname === '/triples/batch';

describe('a failure of the storage, without end users', () => {
  let app: Failing;
  let version = '';

  beforeAll(async () => {
    app = await failingApp(false);
    version = await versionOf(app.built.app, { kind: 'concept', id: client });
  }, 60_000);

  afterAll(async () => {
    await app.built.app.close();
  });

  const rename = (): InjectOptions => ({
    method: 'POST',
    url: '/api/models/m1/operations',
    payload: {
      operation: {
        type: 'rename',
        target: { kind: 'concept', id: client },
        name: 'Renamed',
        expected: version,
      },
    },
  });

  describe.each(FAILURE_NAMES)('%s', (name) => {
    // Every read route file, and the reads that the writes begin with: 503 StorageUnavailable.
    it.each<[string, InjectOptions]>([
      ['the models (models.ts)', { method: 'GET', url: '/api/models' }],
      ['a model (read-models.ts)', { method: 'GET', url: '/api/models/m1' }],
      ['a concept (read-models.ts)', { method: 'GET', url: `/api/models/m1/concepts/${client}` }],
      ['an export (models.ts)', { method: 'GET', url: '/api/models/m1/export' }],
      ['a validation (models.ts)', { method: 'GET', url: '/api/models/m1/validation' }],
      ['an event stream (model-events.ts)', { method: 'GET', url: '/api/models/m1/events' }],
      ['the templates (templates.ts)', { method: 'GET', url: '/api/templates' }],
      ['the delete of a model (operations.ts)', { method: 'DELETE', url: '/api/models/m1' }],
      [
        'a template to save (templates.ts)',
        { method: 'POST', url: '/api/templates', payload: { modelId: 'm1', name: 'Kept' } },
      ],
    ])('a read fails: %s', async (_what, request) => {
      expectStorageFailure(await failed(app, name, request), name, 503, 'StorageUnavailable');
    });

    it('the read of an edit fails (operations.ts)', async () => {
      expectStorageFailure(await failed(app, name, rename()), name, 503, 'StorageUnavailable');
    });

    it('the write of an edit fails (operations.ts)', async () => {
      const stored = app.built.healthyData.stored().length;
      const [statusCode, code] = OF_A_WRITE[name];

      const answered = await failed(app, name, rename(), isTransaction);

      expectStorageFailure(answered, name, statusCode, code);
      expect(app.built.healthyData.stored()).toHaveLength(stored);
    });

    it('the write of an import and of a new model fails (models.ts)', async () => {
      const [statusCode, code] = OF_A_WRITE[name];

      const imported = await failed(
        app,
        name,
        {
          method: 'POST',
          url: '/api/models/import',
          headers: { 'content-type': 'application/octet-stream' },
          payload: file,
        },
        isBatch,
      );
      const created = await failed(
        app,
        name,
        { method: 'POST', url: '/api/models', payload: { name: 'New' } },
        isBatch,
      );

      expectStorageFailure(imported, name, statusCode, code);
      expectStorageFailure(created, name, statusCode, code);
    });
  });

  it('answers a refusal that the client can act on in the words of the app-api, with the violations', async () => {
    // HealthyData refuses the change for the shapes (400 with violations), for its size (413),
    // and for a validation that took too long (504 ValidationTimeout): the answer has the
    // store's message, and of HealthyData's the violations alone, which are the contract.
    const violation = { message: 'Less than 1 values', focusNode: 'https://synarch.nl/id/x' };
    const refusals = [
      [
        json(
          { statusCode: 400, message: 'SHACL said no in /srv/shapes', errors: [violation] },
          400,
        ),
        400,
        'ValidationFailed',
      ],
      [json({ statusCode: 413, message: 'Body above /srv/limit' }, 413), 413, 'RequestTooLarge'],
      [
        json({ statusCode: 504, code: 'ValidationTimeout', message: 'pyshacl at /srv/timed' }, 504),
        503,
        'ValidationTimeout',
      ],
      [
        json(
          { statusCode: 507, code: 'ValidationResourceLimit', message: 'OOM at /srv/full' },
          507,
        ),
        507,
        'DatasetFull',
      ],
    ] as const;
    for (const [answer, statusCode, code] of refusals) {
      const from = app.lines.length;
      const spy = vi
        .spyOn(FAILURES['a refusal 400 of the request'], 'answer')
        .mockImplementation(() => answer.clone());
      let answered;
      try {
        answered = await failed(app, 'a refusal 400 of the request', rename(), isTransaction);
      } finally {
        spy.mockRestore();
      }
      const { response } = answered;

      expect(response.statusCode, response.body).toBe(statusCode);
      const body = response.json<{ code: string; message: string; violations?: unknown[] }>();
      expect(body).toMatchObject({ code, message: STORE_REFUSAL_MESSAGES[code] });
      expect(body.violations).toEqual(code === 'ValidationFailed' ? [violation] : undefined);
      expect(response.body).not.toContain('/srv/');
      expect(response.body).not.toContain('HealthyData');
      // From 500 up the line in the log has HealthyData's own words, as the error's cause.
      const logged = app.lines.slice(from).filter((line) => line.msg === 'request failed');
      expect(logged).toHaveLength(statusCode >= 500 ? 1 : 0);
      if (statusCode >= 500) {
        expect(logged[0]).toMatchObject({ level: WARN, code, statusCode });
        expect(logged[0]?.err?.message).toContain('/srv/');
      }
    }
  });

  it('leaves a line for a stored model that an edit cannot undo: 500 StoredModelInvalid', async () => {
    // The finding's own case: before, a 500 of the operations route left no line at all. An
    // imported concept type longer than the contract takes: the delete could not answer its
    // inverse (profile-operations.test.ts).
    const model = loadArchimateFile(new Uint8Array(file)).model as unknown as {
      profiles: Record<string, unknown>[];
    } & ArchimateModel;
    model.profiles.push({
      eClass: 'Profile',
      id: 'p-long',
      name: 'Long',
      conceptType: 'X'.repeat(300),
      specialization: true,
      features: [],
    });
    const lines: LogLine[] = [];
    const { app: broken } = await operationsApp([['m1', model]], {
      log: {
        level: 'info',
        stream: { write: (raw) => lines.push({ ...(JSON.parse(raw) as LogLine), raw }) },
      },
    });
    try {
      const versions = await broken.inject({ url: '/api/models/m1/versions?ids=p-long' });
      const expected = versions.json<{ items: { version: string }[] }>().items[0]?.version;
      const from = lines.length;

      const response = await broken.inject({
        method: 'POST',
        url: '/api/models/m1/operations',
        payload: {
          operation: {
            type: 'deleteProfile',
            target: { kind: 'profile', id: 'p-long' },
            expected,
          },
        },
      });

      expect(response.statusCode, response.body).toBe(500);
      expect(response.json()).toMatchObject({ code: 'StoredModelInvalid' });
      await vi.waitFor(() => {
        expect(lines.slice(from).map((line) => line.msg)).toContain('request completed');
      });
      const logged = lines.slice(from).filter((line) => line.msg === 'request failed');
      expect(logged).toHaveLength(1);
      expect(logged[0]).toMatchObject({
        level: ERROR,
        code: 'StoredModelInvalid',
        statusCode: 500,
        err: { type: 'OperationError' },
      });
    } finally {
      await broken.close();
    }
  });

  it('logs no refusal below 500', async () => {
    const from = app.lines.length;

    const response = await app.built.app.inject({ method: 'GET', url: '/api/models/none' });

    expect(response.statusCode).toBe(404);
    await vi.waitFor(() => {
      expect(app.lines.slice(from).map((line) => line.msg)).toContain('request completed');
    });
    expect(app.lines.slice(from).filter((line) => line.level >= WARN)).toEqual([]);
  });
});

describe('a failure of the storage, with end users', () => {
  let app: Failing;
  let dir: string;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'webarchi-failure-answers-'));
    writeFileSync(join(dir, 'admin-password'), `${PASSWORD}\n`);
    app = await failingApp(true);
    if (app.built.access === undefined) {
      throw new Error('no access');
    }
    await bootstrapAccess({
      store: app.built.access.store,
      grants: app.built.access.grants,
      systemActor: SYSTEM_ACTOR,
      passwordFile: join(dir, 'admin-password'),
      email: ADMIN_EMAIL,
      reset: false,
      mustChangePassword: false,
      log: silentLog,
    });
  }, 60_000);

  afterAll(async () => {
    await app.built.app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  describe.each(FAILURE_NAMES)('%s', (name) => {
    it('the sign-in fails without the address it asked for (session.ts)', async () => {
      const answered = await failed(app, name, {
        method: 'POST',
        url: '/api/session',
        payload: { email: ADMIN_EMAIL, password: PASSWORD },
      });

      expectStorageFailure(answered, name, 503, 'StorageUnavailable');
      // Before, the answer named the user that could not be read by the address.
      expect(answered.response.body).not.toContain(ADMIN_EMAIL);
      expect(answered.response.headers['set-cookie']).toBeUndefined();
      // Nor does the log: it names a user by the ID, and holds no text that a sign-in sent.
      expect(answered.of.filter((line) => line.raw.includes(ADMIN_EMAIL))).toEqual([]);
    });

    it('the sign-in by a code fails the same way (session.ts)', async () => {
      const answered = await failed(app, name, {
        method: 'POST',
        url: '/api/session/code/verify',
        payload: { email: ADMIN_EMAIL, code: '123456' },
      });

      expectStorageFailure(answered, name, 503, 'StorageUnavailable');
      expect(answered.response.body).not.toContain(ADMIN_EMAIL);
      expect(answered.of.filter((line) => line.raw.includes(ADMIN_EMAIL))).toEqual([]);
    });
  });

  it('signs in again once the storage answers', async () => {
    const response = await app.built.app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: ADMIN_EMAIL, password: PASSWORD },
    });

    expect(response.statusCode).toBe(200);
  });
});

describe('the health route and the metamodel route, which name no reason', () => {
  const DETAIL =
    'HealthyData does not accept the client certificate /run/secrets/app-api.crt (HTTP 401)';
  const LOAD = 'HealthyData POST /triples/subjects/search: fetch failed: connect ECONNREFUSED';
  let probe: HealthyDataProbe = { status: 'up', durationMs: 1 };
  let metamodel: MetamodelStatus = { status: 'loaded', durationMs: 4 };
  const lines: LogLine[] = [];
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    app = await buildApp({
      config: { logLevel: 'info', revision: 'test-revision', importMaxBytes: 1024 * 1024 },
      logStream: { write: (raw) => lines.push({ ...(JSON.parse(raw) as LogLine), raw }) },
      models: UNUSED_IMPORTER,
      catalog: {
        list: () => Promise.reject(new Error('unused')),
        exportFile: () => Promise.reject(new Error('unused')),
        validate: () => Promise.reject(new Error('unused')),
        readModel: () => Promise.reject(new Error('unused')),
      },
      healthyData: { ...fakeHealthyData(), probeHealth: () => Promise.resolve(probe) },
      reader: createModelReader({ client: fakeHealthyData(), baseIri: 'https://synarch.nl/id/' }),
      editor: UNUSED_EDITOR,
      templates: UNUSED_TEMPLATES,
      metamodel: {
        ...createMetamodelService(() => Promise.reject(new Error('unused'))),
        status: () => metamodel,
        current: () => undefined,
      },
    });
    // A route of the test only, which fails as a route does that catches nothing.
    app.get('/test/throws', { schema: { 'x-access': { public: true } } }, () => {
      throw new HealthyDataError('HealthyData GET /triples: fetch failed: connect ECONNREFUSED');
    });
    await app.ready();
  }, 30_000);

  afterAll(async () => {
    await app.close();
  });

  async function get(url: string) {
    const from = lines.length;
    const response = await app.inject({ method: 'GET', url });
    await vi.waitFor(() => {
      expect(lines.slice(from).map((line) => line.msg)).toContain('request completed');
    });
    return { response, of: lines.slice(from) };
  }

  it('answers an anonymous caller how the dependencies stand, and logs why', async () => {
    probe = { status: 'down', durationMs: 5, detail: DETAIL };
    metamodel = { status: 'failed', durationMs: 2, code: 'MetamodelUnavailable', detail: LOAD };

    const { response, of } = await get('/api/health');

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      status: 'degraded',
      service: 'webarchi-app-api',
      revision: 'test-revision',
      dependencies: {
        healthyData: { status: 'down', durationMs: 5 },
        metamodel: { status: 'failed', durationMs: 2, code: 'MetamodelUnavailable' },
      },
    });
    const logged = of.filter((line) => line.level >= WARN);
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      level: WARN,
      msg: 'health: a dependency fails',
      healthyData: { status: 'down', detail: DETAIL },
      metamodel: { status: 'failed', code: 'MetamodelUnavailable', detail: LOAD },
    });
  });

  it('logs nothing of the health while the dependencies are up or the metamodel loads', async () => {
    probe = { status: 'up', durationMs: 1 };
    for (const status of [{ status: 'loading' }, { status: 'loaded', durationMs: 4 }] as const) {
      metamodel = status;

      const { response, of } = await get('/api/health');

      expect(response.json()).toMatchObject({
        status: status.status === 'loaded' ? 'ok' : 'degraded',
        dependencies: { healthyData: { status: 'up', durationMs: 1 }, metamodel: status },
      });
      expect(of.filter((line) => line.level >= WARN)).toEqual([]);
    }
  });

  it('answers a metamodel that HealthyData did not give without what HealthyData said', async () => {
    metamodel = { status: 'failed', durationMs: 2, code: 'MetamodelUnavailable', detail: LOAD };

    const { response, of } = await get('/api/metamodel');

    expect(response.statusCode).toBe(503);
    expect(response.headers['retry-after']).toBe('5');
    expect(response.json()).toMatchObject({
      code: 'MetamodelUnavailable',
      message: 'The metamodel could not be loaded',
    });
    expect(response.body).not.toContain('ECONNREFUSED');
    expect(of.filter((line) => line.msg === 'request failed')).toMatchObject([
      { level: WARN, code: 'MetamodelUnavailable', statusCode: 503 },
    ]);
  });

  it("answers the app-api's own reason of a failed load, and that the metamodel still loads", async () => {
    const mismatch = new MetamodelError('MetamodelNotInstalled', 'The installation has not run');
    metamodel = { status: 'failed', code: mismatch.code, detail: mismatch.message };
    const failedLoad = await get('/api/metamodel');
    metamodel = { status: 'loading' };
    const loading = await get('/api/metamodel');
    metamodel = { status: 'loaded', durationMs: 4 };

    expect(failedLoad.response.json()).toMatchObject({
      statusCode: 503,
      code: 'MetamodelNotInstalled',
      message: 'The installation has not run',
    });
    expect(loading.response.json()).toMatchObject({
      statusCode: 503,
      code: 'MetamodelLoading',
      message: 'The metamodel is still loading',
    });
  });

  it('keeps the error of a route that throws in the log and out of the answer', async () => {
    const { response, of } = await get('/test/throws');

    expect(response.statusCode).toBe(500);
    expect(response.json()).toMatchObject({
      code: 'InternalError',
      message: 'Internal server error',
    });
    expect(of.filter((line) => line.msg === 'request failed')).toMatchObject([
      { level: ERROR, code: 'InternalError', statusCode: 500, err: { type: 'HealthyDataError' } },
    ]);
  });
});

describe('the route files', () => {
  const ROUTES = new URL('../src/routes/', import.meta.url);
  const sources = [
    ...readdirSync(ROUTES).map((name) => new URL(name, ROUTES)),
    new URL('../src/access/route-guards.ts', import.meta.url),
  ].map((url) => ({ name: url.pathname.split('/').pop() ?? '', text: readFileSync(url, 'utf8') }));

  it('answer from 500 up through the one function that logs, never by hand', () => {
    expect(sources.length).toBeGreaterThan(10);
    for (const { name, text } of sources) {
      // An error body made by hand has its status written out, below 500; a status that is
      // looked up, in a table or of an error, goes through `sendDomainError`.
      const statuses = [...text.matchAll(/errorBody\(\s*request,\s*([^,]+),/g)].map(
        ([, status]) => status,
      );
      for (const status of statuses) {
        expect(status, `${name}: errorBody(request, ${status ?? ''}, …)`).toMatch(/^4\d\d$/);
      }
      expect(text, name).not.toMatch(/\.code\(\s*5\d\d\s*\)/);
    }
  });

  it('refuse a body that is no file in one place', () => {
    const refusing = sources.filter(({ text }) => text.includes("'The request holds no file'"));
    expect(refusing.map(({ name }) => name)).toEqual(['file-body.ts']);
    const taking = sources.filter(({ text }) => text.includes('await fileBody(request, reply)'));
    expect(taking.map(({ name }) => name).sort()).toEqual([
      'models.ts',
      'operations.ts',
      'templates.ts',
    ]);
  });
});
