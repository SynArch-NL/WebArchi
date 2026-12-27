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
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { visitModel, type ArchimateModel, type ModelObject } from '@webarchi/core';
import type { InjectOptions } from 'fastify';
import { strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { bootstrapAccess } from '../src/access/bootstrap.ts';
import { STORAGE_FAILURE_MESSAGES } from '../src/errors.ts';
import { PARSER_REFUSALS, UNREADABLE_REQUEST, parserAnswer } from '../src/framework-answers.ts';
import {
  HealthyDataError,
  createHealthyDataClient,
  type HealthyDataProbe,
} from '../src/healthydata/client.ts';
import { createSmtpMailer } from '../src/mail/mailer.ts';
import { MetamodelError, loadInstalledMetamodel } from '../src/metamodel/installed-metamodel.ts';
import { createMetamodelService, type MetamodelStatus } from '../src/metamodel/service.ts';
import { STORE_REFUSAL_MESSAGES } from '../src/models/model-store.ts';
import { SYSTEM_ACTOR, operationsApp, versionOf, type OperationsApp } from './operations-app.ts';
import { ANONYMOUS, lookUpOwner } from './fixed-owner.ts';

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const file = readFileSync(ARCHISURANCE);
const archisurance = loadArchimateFile(new Uint8Array(file)).model;
/** Archisurance as a template. */
const template = zipSync({
  'manifest.xml': strToU8('<manifest type="model"><name>Archisurance</name></manifest>'),
  'model.archimate': new Uint8Array(file),
});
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
        cause: new Error('connect ECONNREFUSED 198.51.100.7:3000 (healthydata.internal.example)'),
      });
    },
    says: ['ECONNREFUSED', '198.51.100.7', 'healthydata.internal.example'],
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
  'Trilibre',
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

async function failingApp(
  access: boolean,
  more: Pick<Parameters<typeof operationsApp>[1] & object, 'metamodel'> = {},
): Promise<Failing> {
  const lines: LogLine[] = [];
  let failure: FailureName | undefined;
  let only: ((request: Request) => boolean) | undefined;
  const built = await operationsApp([['m1', archisurance]], {
    grantedButGone: ['none'],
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
    ...more,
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
 * for it, up to Fastify's line that ends it, and the routes whose handler it reached.
 */
async function failed(
  app: Failing,
  name: FailureName,
  request: InjectOptions,
  only?: (request: Request) => boolean,
) {
  const from = app.lines.length;
  const handledBefore = app.built.handled.length;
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
  return {
    response,
    of: app.lines.slice(from),
    handled: app.built.handled.slice(handledBefore),
  };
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
  // The client's own error is behind it: its stack names the call, and the read that made it.
  expect(line?.err?.stack).toContain('caused by: HealthyDataError');
}

/**
 * Expects the answer of a failure of the storage in the route that the request names, and not in the
 * hooks before it, which look the user and the role up in the same storage and answer their own
 * failure alike.
 */
function expectRouteFailure(
  answered: Awaited<ReturnType<typeof failed>>,
  name: FailureName,
  statusCode: number,
  code: string,
): void {
  expect(answered.handled, 'the request reached no handler').toHaveLength(1);
  expectStorageFailure(answered, name, statusCode, code);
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
const isWrite = (request: Request) => isTransaction(request) || isBatch(request);
const isCapabilities = (request: Request) =>
  request.method === 'GET' && new URL(request.url).pathname === '/validation/capabilities';

describe('a failure of the storage behind the routes of a model, its owner signed in', () => {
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
      [
        'a template to save (templates.ts)',
        { method: 'POST', url: '/api/templates', payload: { modelId: 'm1', name: 'Kept' } },
      ],
    ])('a read fails: %s', async (_what, request) => {
      expectRouteFailure(await failed(app, name, request), name, 503, 'StorageUnavailable');
    });

    it('a read fails: the delete of a model (operations.ts)', async () => {
      // In an app of its own: a delete that fails has the app keep no role for a while, so that
      // every request after it would fail where its role is read, before its route.
      const own = await failingApp(false);
      try {
        await lookUpOwner(own.built.app);

        const answered = await failed(own, name, { method: 'DELETE', url: '/api/models/m1' });

        expectRouteFailure(answered, name, 503, 'StorageUnavailable');
      } finally {
        await own.built.app.close();
      }
    }, 30_000);

    it('the read of an edit fails (operations.ts)', async () => {
      expectRouteFailure(await failed(app, name, rename()), name, 503, 'StorageUnavailable');
    });

    it('the write of an edit fails (operations.ts)', async () => {
      const stored = app.built.healthyData.stored().length;
      const [statusCode, code] = OF_A_WRITE[name];

      const answered = await failed(app, name, rename(), isTransaction);

      expectRouteFailure(answered, name, statusCode, code);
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

      expectRouteFailure(imported, name, statusCode, code);
      expectRouteFailure(created, name, statusCode, code);
    });

    it.each<[string, string, Uint8Array, 'write' | 'read']>([
      ['an import of a model (import.ts)', '/api/models/import', file, 'write'],
      ['an import of a template (templates.ts)', '/api/templates/import', template, 'write'],
      ['an import into a model (model-import.ts)', '/api/models/m1/import', file, 'read'],
    ])('the capacity that %s asks before the reading fails', async (_what, url, bytes, as) => {
      // Every import asks HealthyData for its capacity before the file is read (issue #358): the
      // import of a model and of a template answer its failure as that of the write it is for,
      // the import into a model as that of the read of an edit.
      const stored = app.built.healthyData.stored().length;
      const [statusCode, code] = as === 'write' ? OF_A_WRITE[name] : [503, 'StorageUnavailable'];

      const answered = await failed(
        app,
        name,
        {
          method: 'POST',
          url,
          headers: { 'content-type': 'application/octet-stream' },
          payload: Buffer.from(bytes),
        },
        isCapabilities,
      );

      expectRouteFailure(answered, name, statusCode, code);
      expect(app.built.healthyData.stored()).toHaveLength(stored);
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
        json({ statusCode: 409, message: 'Triple 42 of /srv/conflict has changed' }, 409),
        409,
        'ConflictingChange',
      ],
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
      expect(response.body).not.toContain('Trilibre');
      // From 500 up the line in the log has HealthyData's own words, as the error's cause.
      const logged = app.lines.slice(from).filter((line) => line.msg === 'request failed');
      expect(logged).toHaveLength(statusCode >= 500 ? 1 : 0);
      if (statusCode >= 500) {
        expect(logged[0]).toMatchObject({ level: WARN, code, statusCode });
        expect(logged[0]?.err?.message).toContain('/srv/');
      }
    }
  });

  it('leaves in the log which read of a route or of a single operation failed', async () => {
    // The same search of Trilibre fails behind each: only the stack tells them apart, that of the
    // client's error, as the error of the domain is made around the whole read or edit (#315).
    const operation = (payload: Record<string, unknown>): InjectOptions => ({
      method: 'POST',
      url: '/api/models/m1/operations',
      payload: { operation: payload },
    });
    const target = { kind: 'concept', id: client };
    const requests = [
      { method: 'GET', url: '/api/models/m1/tree' },
      { method: 'GET', url: '/api/models/m1/export' },
      operation({ type: 'setPurpose', purpose: 'x', expected: version }),
      operation({ type: 'delete', targets: [{ target, expected: version }] }),
    ] as const;
    const behind: string[] = [];
    for (const request of requests) {
      const { response, of } = await failed(
        app,
        'an answer 500 with a message',
        request,
        (call) => new URL(call.url).pathname === '/triples/subjects/search',
      );
      expect(response.statusCode, response.body).toBe(503);
      const line = of.find((each) => each.msg === 'request failed');
      behind.push(line?.err?.stack?.split('caused by: HealthyDataError')[1] ?? '');
    }

    for (const stack of behind) {
      expect(stack).toContain('apps/app-api/src/models/');
    }
    expect(new Set(behind).size).toBe(requests.length);
  });

  it('answers the same refusals of an import, a new model, and a template, with their cause in the log', async () => {
    // The errors of the import and of the templates wrap the store's, and pass its cause on:
    // without it the line of a 507 or a 503 would hold the store's fixed message alone. Of a refused
    // validation the answer holds the violations, as that of an edit does.
    const violation = { message: 'Less than 1 values', focusNode: 'https://synarch.nl/id/x' };
    const refusals = [
      [
        json(
          { statusCode: 400, message: 'SHACL said no in /srv/shapes', errors: [violation] },
          400,
        ),
        'ValidationFailed',
      ],
      [
        json({ statusCode: 409, message: 'Triple 42 of /srv/conflict has changed' }, 409),
        'ConflictingChange',
      ],
      [
        json({ statusCode: 504, code: 'ValidationTimeout', message: 'pyshacl at /srv/timed' }, 504),
        'ValidationTimeout',
      ],
      [
        json(
          { statusCode: 507, code: 'ValidationResourceLimit', message: 'OOM at /srv/full' },
          507,
        ),
        'DatasetFull',
      ],
    ] as const;
    const writes: [string, InjectOptions][] = [
      [
        'an import',
        {
          method: 'POST',
          url: '/api/models/import',
          headers: { 'content-type': 'application/octet-stream' },
          payload: file,
        },
      ],
      ['a new model', { method: 'POST', url: '/api/models', payload: { name: 'New' } }],
      [
        'a template',
        { method: 'POST', url: '/api/templates', payload: { modelId: 'm1', name: 'Kept' } },
      ],
    ];
    let logged = 0;
    for (const [answer, code] of refusals) {
      for (const [what, request] of writes) {
        const spy = vi
          .spyOn(FAILURES['a refusal 400 of the request'], 'answer')
          .mockImplementation(() => answer.clone());
        let answered;
        try {
          answered = await failed(app, 'a refusal 400 of the request', request, isWrite);
        } finally {
          spy.mockRestore();
        }
        const { response, of } = answered;

        expect(response.statusCode, `${what}: ${response.body}`).toBeGreaterThanOrEqual(400);
        const body = response.json<{ violations?: unknown[] }>();
        expect(body, what).toMatchObject({ code, message: STORE_REFUSAL_MESSAGES[code] });
        expect(body.violations, what).toEqual(
          code === 'ValidationFailed' ? [violation] : undefined,
        );
        expect(response.body).not.toContain('/srv/');
        expect(response.body).not.toContain('Trilibre');
        const lines = of.filter((line) => line.msg === 'request failed');
        expect(lines, what).toHaveLength(response.statusCode >= 500 ? 1 : 0);
        if (response.statusCode >= 500) {
          expect(lines[0], what).toMatchObject({ level: WARN, code });
          expect(lines[0]?.err?.message, what).toContain('/srv/');
          logged += 1;
        }
      }
    }
    // A full dataset and a validation that took too long are from 500 up for each of the three.
    expect(logged).toBeGreaterThanOrEqual(6);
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

describe('a metamodel that could not be loaded from the storage', () => {
  // The rules and the viewpoints come from the metamodel service, whose load is the real one over a HealthyData that fails. The model itself is read without a failure.
  let app: Failing;
  let failure: FailureName = 'a network error with its cause';

  beforeAll(async () => {
    const failing = createHealthyDataClient({
      baseUrl: new URL('http://healthydata.test'),
      timeoutMs: 1000,
      fetch: (input, init) =>
        Promise.resolve().then(() => FAILURES[failure].answer(new Request(input, init))),
    });
    app = await failingApp(false, {
      metamodel: createMetamodelService(() => loadInstalledMetamodel(failing)),
    });
  }, 60_000);

  afterAll(async () => {
    await app.built.app.close();
  });

  const operation = (payload: Record<string, unknown>): InjectOptions => ({
    method: 'POST',
    url: '/api/models/m1/operations',
    payload: { operation: payload },
  });

  describe.each(FAILURE_NAMES)('%s', (name) => {
    it.each<[string, InjectOptions]>([
      ['the validation (catalog.ts)', { method: 'GET', url: '/api/models/m1/validation' }],
      [
        'an edit that needs the rules (operations.ts)',
        operation({
          type: 'createRelationship',
          relationshipType: 'AssociationRelationship',
          source: client,
          target: client,
        }),
      ],
      [
        'an edit that needs the viewpoints (operations.ts)',
        operation({
          type: 'generateView',
          elements: [client],
          viewpoint: 'organization',
          name: 'Generated',
          allConnections: false,
        }),
      ],
      [
        'an import of CSV files into the model (model-import.ts)',
        operation({
          type: 'importCsv',
          elements:
            '"ID","Type","Name","Documentation","Specialization"\r\n"csv-1","BusinessActor","New","",""',
        }),
      ],
    ])('answers a fixed message, with the failed load in the log: %s', async (_what, request) => {
      failure = name;
      const stored = app.built.healthyData.stored().length;

      // The storage of the model answers; only the load of the metamodel fails.
      const answered = await failed(app, name, request, () => false);

      expectRouteFailure(answered, name, 503, 'MetamodelUnavailable');
      expect(answered.response.json()).toMatchObject({
        message: 'The metamodel could not be loaded',
      });
      expect(answered.response.body).not.toContain('not loaded:');
      expect(app.built.healthyData.stored()).toHaveLength(stored);
    });
  });
});

describe('a failure of the storage, with end users', () => {
  let app: Failing;
  let dir: string;
  let headers: { authorization: string };
  let adminId = '';
  let milaId = '';

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'webarchi-failure-answers-'));
    writeFileSync(join(dir, 'admin-password'), `${PASSWORD}\n`);
    app = await failingApp(true);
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
    const signedIn = await app.built.app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: ADMIN_EMAIL, password: PASSWORD, bearer: true },
    });
    headers = { authorization: `Bearer ${signedIn.json<{ token: string }>().token}` };
    const session = await app.built.app.inject({ url: '/api/session', headers });
    adminId = session.json<{ user: { id: string } }>().user.id;
    const mila = await app.built.app.inject({
      method: 'POST',
      url: '/api/users',
      headers,
      payload: {
        email: 'mila@example.org',
        displayName: 'Mila',
        level: 'user',
        password: PASSWORD,
        mustChangePassword: false,
      },
    });
    expect(mila.statusCode, mila.body).toBe(201);
    milaId = mila.json<{ user: { id: string } }>().user.id;
  }, 60_000);

  afterAll(async () => {
    await app.built.app.close();
    rmSync(dir, { recursive: true, force: true });
  });

  /** The line of the failure is of the access data, read where the request is authenticated. */
  function expectOfTheAccessData(answered: Awaited<ReturnType<typeof failed>>): void {
    expect(answered.of.find((line) => line.msg === 'request failed')?.err?.type).toBe(
      'AccessError',
    );
    expect(answered.response.body).not.toContain(adminId);
  }

  describe.each(FAILURE_NAMES)('%s', (name) => {
    // The storage fails while the request's user is read, in the hook that authenticates it and
    // before any route runs: the same answer as the failure in a route, not a 500 as a defect.
    it.each<[string, () => InjectOptions]>([
      ['a read', () => ({ method: 'GET', url: '/api/models/m1', headers })],
      ['the models', () => ({ method: 'GET', url: '/api/models', headers })],
      ['the session', () => ({ method: 'GET', url: '/api/session', headers })],
      [
        'an edit',
        () => ({
          method: 'POST',
          url: '/api/models/m1/operations',
          headers,
          payload: {
            operation: {
              type: 'rename',
              target: { kind: 'concept', id: client },
              name: 'Renamed',
              expected: 'any',
            },
          },
        }),
      ],
    ])(
      'the read of the user of a signed-in request fails: %s (authentication.ts)',
      async (_what, request) => {
        const stored = app.built.healthyData.stored().length;
        app.built.access.authentication.forget({ id: adminId, credentialVersion: 0 });

        const answered = await failed(app, name, request());

        expectStorageFailure(answered, name, 503, 'StorageUnavailable');
        expectOfTheAccessData(answered);
        expect(app.built.healthyData.stored()).toHaveLength(stored);
      },
    );

    it('the read of the role of a signed-in user fails (authorization.ts)', async () => {
      // The user is known from a request before; the role on this model was never read.
      const warm = await app.built.app.inject({ url: '/api/session', headers });
      expect(warm.statusCode).toBe(200);
      const never = `never-read-${String(FAILURE_NAMES.indexOf(name))}`;

      const answered = await failed(app, name, {
        method: 'GET',
        url: `/api/models/${never}`,
        headers,
      });

      expectStorageFailure(answered, name, 503, 'StorageUnavailable');
      expectOfTheAccessData(answered);
    });

    it('the write of a user and of a grant fails (users.ts, access.ts)', async () => {
      // The routes of users and grants answer the storage's failure as every route does: the
      // codes of the access data (a refused request is `StorageUnavailable` there).
      const [statusCode, code] =
        name === 'a refusal 403 of the client'
          ? ([503, 'WritesDisabled'] as const)
          : ([503, 'StorageUnavailable'] as const);
      const index = String(FAILURE_NAMES.indexOf(name));

      const user = await failed(
        app,
        name,
        {
          method: 'POST',
          url: '/api/users',
          headers,
          payload: {
            email: `noor-${index}@example.org`,
            displayName: 'Noor',
            level: 'user',
            password: PASSWORD,
            mustChangePassword: false,
          },
        },
        isWrite,
      );
      const grant = await failed(
        app,
        name,
        {
          method: 'PUT',
          url: `/api/models/m1/access/${milaId}`,
          headers,
          payload: { role: 'reader' },
        },
        isWrite,
      );

      expectRouteFailure(user, name, statusCode, code);
      expect(user.of.filter((line) => line.raw.includes(`noor-${index}@example.org`))).toEqual([]);
      expectRouteFailure(grant, name, statusCode, code);
    });

    it('the sign-in fails without the address it asked for (session.ts)', async () => {
      const answered = await failed(app, name, {
        method: 'POST',
        url: '/api/session',
        payload: { email: ADMIN_EMAIL, password: PASSWORD },
      });

      expectRouteFailure(answered, name, 503, 'StorageUnavailable');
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
        payload: { email: ADMIN_EMAIL, code: '12345678' },
      });

      expectRouteFailure(answered, name, 503, 'StorageUnavailable');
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

  // The storage answers, with a stored value that the mapping of a user cannot read (a write by
  // another client): the error is the app-api's own, a RangeError, and no retry cures it. It is a
  // 500 at `error`, not the 503 of a storage that is down (review round 2 of #308).
  it.each<[string, () => string, () => InjectOptions]>([
    [
      'in the hook that authenticates the request (authentication.ts)',
      () => adminId,
      () => ({ url: '/api/session', headers }),
    ],
    [
      'in a route that reads a user (users.ts)',
      () => milaId,
      () => ({ url: `/api/users/${milaId}`, headers }),
    ],
  ])(
    'answers a defect in the read of a user as a defect, not as a failure of the storage: %s',
    async (_where, user, request) => {
      const memory = app.built.healthyData;
      const isCreatedAt = (triple: { subject: string; predicate: string }) =>
        triple.subject.endsWith(`/${user()}`) && triple.predicate.endsWith('createdAt');
      const original = memory.stored().find((item) => isCreatedAt(item.triple))?.triple;
      if (original === undefined) {
        throw new Error('no createdAt of the user');
      }
      const warm = await app.built.app.inject({ url: '/api/session', headers });
      expect(warm.statusCode, warm.body).toBe(200);
      memory.remove(isCreatedAt);
      memory.insert([{ ...original, object: { ...original.object, value: 'no date at all' } }]);
      app.built.access.authentication.forget({ id: user(), credentialVersion: 0 });
      const from = app.lines.length;
      let response;
      try {
        response = await app.built.app.inject(request());
      } finally {
        memory.remove(isCreatedAt);
        memory.insert([original]);
        app.built.access.authentication.forget({ id: user(), credentialVersion: 0 });
      }

      await vi.waitFor(() => {
        expect(app.lines.slice(from).map((line) => line.msg)).toContain('request completed');
      });
      expect(response.statusCode, response.body).toBe(500);
      expect(response.json()).toMatchObject({
        code: 'InternalError',
        message: 'Internal server error',
      });
      expect(app.lines.slice(from).filter((line) => line.msg === 'request failed')).toMatchObject([
        { level: ERROR, code: 'InternalError', statusCode: 500, err: { type: 'RangeError' } },
      ]);
      const again = await app.built.app.inject(request());
      expect(again.statusCode, again.body).toBe(200);
    },
  );
});

describe('the health route and the metamodel route, which name no reason', () => {
  const DETAIL =
    'Trilibre does not accept the client certificate /run/secrets/app-api.crt (HTTP 401)';
  const LOAD = 'Trilibre POST /triples/subjects/search: fetch failed: connect ECONNREFUSED';
  let probe: HealthyDataProbe = { status: 'up', durationMs: 1 };
  let metamodel: MetamodelStatus = { status: 'loaded', durationMs: 4 };
  const lines: LogLine[] = [];
  let app: OperationsApp['app'];

  beforeAll(async () => {
    const built = await operationsApp([], {
      log: {
        level: 'info',
        stream: { write: (raw) => lines.push({ ...(JSON.parse(raw) as LogLine), raw }) },
      },
      metamodel: {
        ...createMetamodelService(() => Promise.reject(new Error('unused'))),
        status: () => metamodel,
        current: () => undefined,
      },
    });
    vi.spyOn(built.client, 'probeHealth').mockImplementation(() => Promise.resolve(probe));
    ({ app } = built);
    // A route of the test only, which fails as a route does that catches nothing.
    app.get('/test/throws', { schema: { 'x-access': { public: true } } }, () => {
      throw new HealthyDataError('Trilibre GET /triples: fetch failed: connect ECONNREFUSED');
    });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  async function get(url: string, headers: Record<string, string> = {}) {
    const from = lines.length;
    const response = await app.inject({ method: 'GET', url, headers });
    await vi.waitFor(() => {
      expect(lines.slice(from).map((line) => line.msg)).toContain('request completed');
    });
    return { response, of: lines.slice(from) };
  }

  it('answers an anonymous caller how the dependencies stand, and logs why', async () => {
    probe = { status: 'down', durationMs: 5, detail: DETAIL };
    metamodel = { status: 'failed', durationMs: 2, code: 'MetamodelUnavailable', detail: LOAD };

    const { response, of } = await get('/api/health', ANONYMOUS);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      status: 'degraded',
      service: 'webarchi-app-api',
      revision: 'test',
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

  it('answers a metamodel that Trilibre did not give without what Trilibre said', async () => {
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

describe('a mail that the transport refuses', () => {
  // The real SMTP mailer against a server that refuses the recipient and quotes the address as it
  // received it, and the mailbox alone, as mail servers do; the routes log its error with the real
  // logger.
  const MILA = 'Mila.Typed@example.org';
  let server: Server;
  let app: OperationsApp;
  let dir: string;
  let headers: { authorization: string };
  const lines: LogLine[] = [];
  /** The recipients as the server received them, which is not always as they are stored. */
  const received: string[] = [];

  beforeAll(async () => {
    server = createServer((socket) => {
      let buffer = '';
      socket.write('220 mail.test ESMTP\r\n');
      socket.on('data', (chunk) => {
        buffer += String(chunk);
        for (let end = buffer.indexOf('\r\n'); end >= 0; end = buffer.indexOf('\r\n')) {
          const line = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const address = /^RCPT TO:<([^>]*)>/i.exec(line)?.[1];
          if (address === undefined) {
            socket.write('250 OK\r\n');
          } else {
            received.push(address);
            socket.write(
              `550 5.1.1 <${address}>: Recipient address rejected at relay mx7.internal, ` +
                `mailbox ${address.split('@')[0] ?? ''} unknown\r\n`,
            );
          }
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    dir = mkdtempSync(join(tmpdir(), 'webarchi-failure-answers-mail-'));
    writeFileSync(join(dir, 'admin-password'), `${PASSWORD}\n`);
    app = await operationsApp([], {
      log: {
        level: 'info',
        stream: { write: (raw) => lines.push({ ...(JSON.parse(raw) as LogLine), raw }) },
      },
      access: {
        mailer: createSmtpMailer({
          transport: 'smtp',
          smtpUrl: new URL(`smtp://127.0.0.1:${String(port)}`),
          allowPlaintext: true,
          user: undefined,
          passwordFile: undefined,
          from: 'WebArchi <webarchi@example.org>',
          publicWebUrl: new URL('https://web.example:5274'),
        }),
      },
    });
    await bootstrapAccess({
      store: app.access.store,
      grants: app.access.grants,
      systemActor: SYSTEM_ACTOR,
      passwordFile: join(dir, 'admin-password'),
      email: ADMIN_EMAIL,
      reset: false,
      mustChangePassword: false,
      log: silentLog,
    });
    const signedIn = await app.app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: ADMIN_EMAIL, password: PASSWORD, bearer: true },
    });
    headers = { authorization: `Bearer ${signedIn.json<{ token: string }>().token}` };
  }, 60_000);

  afterAll(async () => {
    await app.app.close();
    await new Promise((resolve) => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  });

  /** No line of the log holds a part of an address, however the line writes it. */
  function expectNone(of: readonly LogLine[], parts: readonly string[]): void {
    for (const part of parts) {
      expect(part).not.toBe('');
      expect(of.filter((line) => line.raw.toLowerCase().includes(part.toLowerCase()))).toEqual([]);
    }
  }

  // The address as it is stored, and the forms in which the transport sends another one than the
  // stored: a domain outside ASCII goes out in its ASCII form, a quoted local part without its
  // quotes (review round 2 of #308).
  it.each([
    ['as it is stored', MILA, 'mila.typed@example.org', ['mila.typed']],
    [
      'with a domain outside ASCII',
      'Noor.Typed@bücher.example',
      'noor.typed@xn--bcher-kva.example',
      ['noor.typed', 'bücher', 'xn--bcher'],
    ],
    [
      'with a quoted local part',
      '"sam.quoted"@example.org',
      'sam.quoted@example.org',
      ['sam.quoted'],
    ],
  ])(
    'logs the refusal of a code to verify an address without the address, %s (session.ts)',
    async (_form, email, sent, parts) => {
      const created = await app.app.inject({
        method: 'POST',
        url: '/api/users',
        headers,
        payload: {
          email,
          displayName: 'A user',
          level: 'user',
          password: PASSWORD,
          mustChangePassword: false,
        },
      });
      expect(created.statusCode, created.body).toBe(201);
      const userId = created.json<{ user: { id: string } }>().user.id;
      const from = lines.length;
      received.length = 0;

      // The right password of an address that is not verified yet: a code is mailed, and refused.
      // The answer is made at a millisecond 550, so that its timestamp holds the server's status
      // code, which the test must not take for the server's answer (#384).
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(Math.floor(Date.now() / 1000) * 1000 + 550);
      const response = await app.app
        .inject({ method: 'POST', url: '/api/session', payload: { email, password: PASSWORD } })
        .finally(() => vi.useRealTimers());
      await vi.waitFor(() => {
        expect(lines.slice(from).map((line) => line.msg)).toContain('request completed');
      });
      const of = lines.slice(from);

      expect(response.statusCode, response.body).toBe(503);
      expect(response.json()).toMatchObject({
        code: 'MailUnavailable',
        message: 'The code could not be mailed',
      });
      // Nothing of the server's answer, also not its status code, outside the timestamp.
      const { timestamp, ...answer } = response.json<Record<string, unknown>>();
      expect(timestamp).toMatch(/\.550Z$/);
      expect(JSON.stringify(answer)).not.toContain('550');
      expect(response.body).not.toContain('mx7.internal');
      // The server did get the address, in the form the transport sends.
      expect(received.map((address) => address.toLowerCase())).toEqual([sent]);
      const refused = of.filter((line) => line.msg === 'the code could not be mailed');
      expect(refused).toHaveLength(1);
      // Which step failed and the server's numeric answer, for the administrator; the user by the
      // ID; nothing of the server's text.
      expect(refused[0]).toMatchObject({
        level: ERROR,
        userId,
        err: {
          type: 'MailTransportError',
          message:
            'The mail server refused the sender or the recipient ' +
            '(Error EENVELOPE, at RCPT TO, answer 550 5.1.1)',
          code: 'EENVELOPE',
          command: 'RCPT TO',
          responseCode: 550,
          enhancedStatus: '5.1.1',
        },
      });
      expect(Object.keys(refused[0]?.err ?? {}).sort()).toEqual([
        'code',
        'command',
        'enhancedStatus',
        'message',
        'name',
        'responseCode',
        'stack',
        'type',
      ]);
      expectNone(of, [...parts, ...received, 'mx7.internal', 'rejected', 'unknown']);
    },
  );

  it('logs the refusal of a sign-in code without the address (session.ts)', async () => {
    const from = lines.length;

    const response = await app.app.inject({
      method: 'POST',
      url: '/api/session/code',
      payload: { email: ADMIN_EMAIL },
    });

    expect(response.statusCode, response.body).toBe(202);
    await vi.waitFor(() => {
      expect(lines.slice(from).map((line) => line.msg)).toContain(
        'a sign-in code could not be mailed',
      );
    });
    const of = lines.slice(from);
    expect(of.find((line) => line.msg === 'a sign-in code could not be mailed')).toMatchObject({
      level: ERROR,
      err: { type: 'MailTransportError', code: 'EENVELOPE', responseCode: 550 },
    });
    expectNone(of, ['admin@', 'mx7.internal']);
  });
});

describe('the sources of the app-api', () => {
  const SRC = new URL('../src/', import.meta.url);
  /** Every source file of the app-api, by its path under `src/`. */
  const all = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts'))
    .map((name) => ({
      name: name.replaceAll('\\', '/'),
      text: readFileSync(new URL(name, SRC), 'utf8'),
    }));
  const sources = all.filter(
    ({ name }) => name.startsWith('routes/') || name === 'access/route-guards.ts',
  );

  it('answer from 500 up through the one function that logs, never by hand', () => {
    // Every file that can answer: the routes, the hooks that authenticate and authorise, and the
    // app. `errors.ts` holds the one function itself.
    const answering = all.filter(({ name }) => name !== 'errors.ts');
    expect(answering.length).toBeGreaterThan(60);
    expect(answering.map(({ name }) => name)).toEqual(
      expect.arrayContaining([
        'app.ts',
        'access/authentication.ts',
        'access/authorization.ts',
        'access/route-guards.ts',
        'routes/users.ts',
      ]),
    );
    for (const { name, text } of answering) {
      // An error body made by hand has its status written out, below 500; a status that is
      // looked up, in a table or of an error, goes through `sendDomainError`.
      const statuses = [...text.matchAll(/errorBody\(\s*request,\s*([^,]+),/g)].map(
        ([, status]) => status,
      );
      for (const status of statuses) {
        expect(status, `${name}: errorBody(request, ${status ?? ''}, …)`).toMatch(/^4\d\d$/);
      }
      // The status of a reply is set with `.code(…)` and written out, below 500: no `.code(…)`
      // with a status that is looked up, no `.status(…)`, and no `statusCode` that is assigned.
      const codes = [...text.matchAll(/\.code\(\s*([^)]*?)\s*\)/g)].map(([, status]) => status);
      for (const status of codes) {
        expect(status, `${name}: .code(${status ?? ''})`).toMatch(/^[1-4]\d\d$/);
      }
      expect(text, name).not.toMatch(/\.status\(\s*[^)\s]/);
      expect(text, name).not.toMatch(/\.statusCode\s*=(?!=)/);
      // Node's own `writeHead`, as a stream of events uses it, takes a status written out too.
      const heads = [...text.matchAll(/\.writeHead\(\s*([^,)]*?)\s*[,)]/g)].map(
        ([, status]) => status,
      );
      for (const status of heads) {
        expect(status, `${name}: .writeHead(${status ?? ''}, …)`).toMatch(/^[1-4]\d\d$/);
      }
    }
  });

  it("write a status line of their own only in the parser's answer, whose statuses are below 500", () => {
    // The answer to a request that the HTTP parser cannot read goes on the connection by hand,
    // without the line that `errors.ts` logs from 500 up: it looks its status up in a table of its
    // own, which holds none from 500 up (development agreements §7, #373). Every `HTTP/` of the
    // sources counts, in quotes, in backticks, as a part of a text that is joined, or in a comment:
    // there is one, the line of that answer, whose status is the one that it looked up.
    const named = all.flatMap(({ name, text }) =>
      text
        .split('\n')
        .flatMap((line) => [...line.matchAll(/HTTP\//gi)].map(() => ({ name, line: line.trim() }))),
    );
    expect(named.map(({ name }) => name)).toEqual(['framework-answers.ts']);
    expect(named[0]?.line).toMatch(/^`HTTP\/1\.1 \$\{String\(statusCode\)\} /);
    for (const [code, { statusCode }] of [
      ...PARSER_REFUSALS,
      ['HPE_OF_NO_TABLE', UNREADABLE_REQUEST] as const,
    ]) {
      expect(statusCode, code).toBeLessThan(500);
      expect(parserAnswer(code).split('\r\n')[0], code).toMatch(
        new RegExp(`^HTTP/1\\.1 ${String(statusCode)} `),
      );
    }
  });

  it('refuse a body that is no file in one place', () => {
    const refusing = sources.filter(({ text }) => text.includes("'The request holds no file'"));
    expect(refusing.map(({ name }) => name)).toEqual(['routes/file-body.ts']);
    const taking = sources.filter(({ text }) => text.includes('await fileBody(request, reply)'));
    expect(taking.map(({ name }) => name).sort()).toEqual([
      'routes/models.ts',
      'routes/operations.ts',
      'routes/templates.ts',
    ]);
  });
});
