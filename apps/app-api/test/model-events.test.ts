// The changes of the models as they happen and the event stream of an open model (ADR-0019): what
// the editor, the grants, and the templates announce, and what the stream tells whom: `hello`
// with the stream's ID and the last change, `change` for another tab's operation and never for
// the tab's own, `access` when the caller's grant changes, `deleted` with the model, the refusals,
// the end of a stream whose session or grant is gone, the heartbeat, the limit per user, the
// headers that hooks set, and the end of every stream when the app-api stops. Over HealthyData in
// memory, with the app listening, as a stream does not end by itself.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { modelIri } from '@webarchi/model-rdf';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { bootstrapAccess } from '../src/access/bootstrap.ts';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import Fastify from 'fastify';
import { buildApp } from '../src/app.ts';
import { createMetamodelService } from '../src/metamodel/service.ts';
import type { ModelReader } from '../src/models/reader.ts';
import { createModelChanges, operationTypes, type ModelChange } from '../src/models/changes.ts';
import { memoryClient } from './memory-client.ts';
import { codeFor } from './mail-codes.ts';
import { BASE_IRI, SYSTEM_ACTOR, operationsApp, type OperationsApp } from './operations-app.ts';
import { registerModelEventRoutes } from '../src/routes/model-events.ts';
import { UNUSED_EDITOR, UNUSED_IMPORTER, UNUSED_TEMPLATES } from './unused-editor.ts';

const ARCHISURANCE = new URL(
  '../../../packages/semantic-install/assets/generated/Archisurance.archimate',
  import.meta.url,
);
const archisurance = () => loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

const PASSWORD = 'a password of twelve or more';
const USERS = ['owner', 'editor', 'reader', 'nobody', 'leaver'] as const;
type Name = (typeof USERS)[number] | 'admin';
const RECHECK_MS = 100;
const HEARTBEAT_MS = 50;
const MAX_STREAMS = 4;

let built: OperationsApp | undefined;
let dir: string;
let base: string;
const tokens = new Map<Name, string>();
const ids = new Map<Name, string>();
const silentLog = { info: () => undefined, warn: () => undefined, error: () => undefined };

function appOf(): OperationsApp & { access: NonNullable<OperationsApp['access']> } {
  if (built?.access === undefined) {
    throw new Error('the app was not built');
  }
  return built as OperationsApp & { access: NonNullable<OperationsApp['access']> };
}

const emailOf = (name: Name) => `${name}@example.org`;
const userIri = (name: Name) => `${BASE_IRI}user/${ids.get(name) ?? ''}`;

async function tokenOf(name: Name): Promise<string> {
  const cached = tokens.get(name);
  if (cached !== undefined) {
    return cached;
  }
  let response = await appOf().app.inject({
    method: 'POST',
    url: '/api/session',
    payload: { email: emailOf(name), password: PASSWORD, bearer: true },
  });
  if (response.statusCode === 403) {
    response = await appOf().app.inject({
      method: 'POST',
      url: '/api/session/code/verify',
      payload: {
        email: emailOf(name),
        code: await codeFor(appOf().access.mailer, emailOf(name)),
        bearer: true,
      },
    });
  }
  expect(response.statusCode, `the sign-in of ${name}`).toBe(200);
  const token = response.json<{ token: string }>().token;
  tokens.set(name, token);
  return token;
}

async function call(
  name: Name,
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  payload?: unknown,
  headers: Record<string, string> = {},
) {
  return appOf().app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${await tokenOf(name)}`, ...headers },
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
}

async function versionOf(modelId = 'm1'): Promise<string> {
  const response = await call('owner', 'GET', `/api/models/${modelId}`);
  expect(response.statusCode).toBe(200);
  return response.json<{ version: string }>().version;
}

/** Renames the model as `name`, from the tab of `stream` when given. */
async function rename(name: Name, text: string, stream?: string, modelId = 'm1') {
  const response = await call(
    name,
    'POST',
    `/api/models/${modelId}/operations`,
    {
      operation: {
        type: 'rename',
        target: { kind: 'model' },
        name: text,
        expected: await versionOf(modelId),
      },
    },
    stream === undefined ? {} : { 'x-webarchi-stream': stream },
  );
  expect(response.statusCode, response.body).toBe(200);
}

interface Message {
  readonly event: string;
  readonly data: Record<string, unknown>;
}

/** A stream as a client reads it: its messages in order, the comments counted, and its end. */
interface Stream {
  readonly status: number;
  readonly contentType: string | null;
  /** The next message, or `end` when the server ended the stream; fails after `ms`. */
  next(ms?: number): Promise<Message | 'end'>;
  /** Whether a message comes within `ms`. */
  quiet(ms: number): Promise<boolean>;
  comments(): number;
  close(): void;
}

async function open(name: Name | undefined, modelId = 'm1'): Promise<Stream> {
  const controller = new AbortController();
  const response = await fetch(`${base}/api/models/${modelId}/events`, {
    headers: name === undefined ? {} : { authorization: `Bearer ${await tokenOf(name)}` },
    signal: controller.signal,
  });
  const queue: (Message | 'end')[] = [];
  const waiters: ((item: Message | 'end') => void)[] = [];
  let comments = 0;
  const deliver = (item: Message | 'end') => {
    const waiter = waiters.shift();
    if (waiter === undefined) {
      queue.push(item);
    } else {
      waiter(item);
    }
  };
  if (response.status === 200 && response.body !== null) {
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    void (async () => {
      let buffer = '';
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }
          buffer += value;
          let at = buffer.indexOf('\n\n');
          while (at >= 0) {
            const block = buffer.slice(0, at);
            buffer = buffer.slice(at + 2);
            let event: string | undefined;
            let data = '';
            for (const line of block.split('\n')) {
              if (line.startsWith(':')) {
                comments += 1;
              } else if (line.startsWith('event: ')) {
                event = line.slice('event: '.length);
              } else if (line.startsWith('data: ')) {
                data += line.slice('data: '.length);
              }
            }
            if (event !== undefined) {
              deliver({ event, data: JSON.parse(data) as Record<string, unknown> });
            }
            at = buffer.indexOf('\n\n');
          }
        }
      } catch {
        // Closed by the test.
      }
      deliver('end');
    })();
  } else {
    await response.arrayBuffer();
  }
  const next = (ms = 2000) => {
    const queued = queue.shift();
    if (queued !== undefined) {
      return Promise.resolve(queued);
    }
    return new Promise<Message | 'end'>((resolve, reject) => {
      const timer = setTimeout(() => {
        const index = waiters.indexOf(take);
        if (index >= 0) {
          waiters.splice(index, 1);
        }
        reject(new Error(`no message within ${String(ms)} ms`));
      }, ms);
      const take = (item: Message | 'end') => {
        clearTimeout(timer);
        resolve(item);
      };
      waiters.push(take);
    });
  };
  return {
    status: response.status,
    contentType: response.headers.get('content-type'),
    next,
    quiet: async (ms) => {
      if (queue.length > 0) {
        return false;
      }
      try {
        const item = await next(ms);
        queue.unshift(item);
        return false;
      } catch {
        return true;
      }
    },
    comments: () => comments,
    close: () => {
      controller.abort();
    },
  };
}

/** The `hello` of a stream that just opened. */
async function hello(stream: Stream): Promise<{ stream: string; lastChange: unknown }> {
  const first = await stream.next();
  expect(first).not.toBe('end');
  const message = first as Message;
  expect(message.event).toBe('hello');
  return message.data as { stream: string; lastChange: unknown };
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'webarchi-model-events-'));
  writeFileSync(join(dir, 'admin-password'), `${PASSWORD}\n`);
  built = await operationsApp(
    [
      ['m1', archisurance()],
      ['m2', archisurance()],
      ['m3', archisurance()],
    ],
    {
      access: {},
      events: { recheckMs: RECHECK_MS, heartbeatMs: HEARTBEAT_MS, maxStreamsPerUser: MAX_STREAMS },
    },
  );
  const { access } = appOf();
  await bootstrapAccess({
    store: access.store,
    grants: access.grants,
    systemActor: SYSTEM_ACTOR,
    passwordFile: join(dir, 'admin-password'),
    email: emailOf('admin'),
    reset: false,
    mustChangePassword: false,
    log: silentLog,
  });
  for (const name of USERS) {
    const created = await call('admin', 'POST', '/api/users', {
      email: emailOf(name),
      displayName: name,
      level: 'user',
      password: PASSWORD,
      mustChangePassword: false,
    });
    expect(created.statusCode, `the creation of ${name}`).toBe(201);
    ids.set(name, created.json<{ user: { id: string } }>().user.id);
  }
  for (const modelId of ['m1', 'm2', 'm3']) {
    for (const [name, role] of [
      ['owner', 'owner'],
      ['editor', 'editor'],
      ['reader', 'reader'],
      ['leaver', 'reader'],
    ] as const) {
      const given = await call(
        'admin',
        'PUT',
        `/api/models/${modelId}/access/${ids.get(name) ?? ''}`,
        { role },
      );
      expect(given.statusCode, `the grant of ${name} on ${modelId}`).toBe(200);
    }
  }
  base = await appOf().app.listen({ host: '127.0.0.1', port: 0 });
}, 60_000);

afterAll(async () => {
  // The test's HTTP client may hold a connection it opened and never sent a request on, which the
  // server waits for; every stream ended in the tests already.
  const closing = built?.app.close();
  built?.app.server.closeAllConnections();
  await closing;
  rmSync(dir, { recursive: true, force: true });
});

describe('the changes in memory', () => {
  it('tells the listeners of the model only, until they stop, and past a listener that fails', () => {
    const failures: unknown[] = [];
    const changes = createModelChanges({ onListenerError: (error) => failures.push(error) });
    const heard: string[] = [];
    const stop = changes.subscribe('model-a', (change) => heard.push(`a1 ${change.kind}`));
    changes.subscribe('model-a', () => {
      throw new Error('a listener that fails');
    });
    changes.subscribe('model-a', (change) => heard.push(`a3 ${change.kind}`));
    changes.subscribe('model-b', (change) => heard.push(`b ${change.kind}`));

    changes.publish({ kind: 'deleted', model: 'model-a' });
    stop();
    changes.publish({ kind: 'access', model: 'model-a', user: 'someone' });

    expect(heard).toEqual(['a1 deleted', 'a3 deleted', 'a3 access']);
    expect(failures).toHaveLength(2);
  });

  it('names the parts of a compound, and an operation that is none by its own type', () => {
    expect(operationTypes({ type: 'rename' })).toEqual(['rename']);
    expect(
      operationTypes({ type: 'compound', operations: [{ type: 'setBounds' }, { type: 'rename' }] }),
    ).toEqual(['setBounds', 'rename']);
  });
});

describe('what the writes announce', () => {
  /** The changes of a model that `run` announces. */
  async function heardDuring(model: string, run: () => Promise<void>): Promise<ModelChange[]> {
    const heard: ModelChange[] = [];
    const stop = appOf().changes.subscribe(model, (change) => heard.push(change));
    try {
      await run();
    } finally {
      stop();
    }
    return heard;
  }
  const m2 = () => modelIri(BASE_IRI, 'm2');

  it('a committed operation, with its last change, its parts, and the stream that sent it', async () => {
    const stream = 'AAAAAAAAAAAAAAAAAAAAAA';
    const heard = await heardDuring(m2(), () => rename('editor', 'Announced', stream, 'm2'));
    expect(heard).toHaveLength(1);
    const [change] = heard;
    expect(change).toMatchObject({
      kind: 'change',
      model: m2(),
      operations: ['rename'],
      origin: stream,
      lastChange: { by: userIri('editor'), operation: 'rename' },
    });
    // The last change as the model's read answers it, so that a client can compare the two.
    const read = await call('reader', 'GET', '/api/models/m2');
    expect(read.json<{ lastChange: unknown }>().lastChange).toEqual(
      change?.kind === 'change' ? change.lastChange : undefined,
    );
  });

  it('a header that is no stream ID names no stream', async () => {
    const heard = await heardDuring(m2(), () => rename('editor', 'No origin', 'not an ID', 'm2'));
    expect(heard).toMatchObject([{ kind: 'change', origin: undefined }]);
  });

  it('a compound as its parts, and neither a dry run nor an operation that changes nothing', async () => {
    const version = await versionOf('m2');
    const heard = await heardDuring(m2(), async () => {
      const dry = await call('editor', 'POST', '/api/models/m2/operations', {
        operation: { type: 'rename', target: { kind: 'model' }, name: 'Dry', expected: version },
        dryRun: true,
      });
      expect(dry.statusCode).toBe(200);
      const same = await call('editor', 'POST', '/api/models/m2/operations', {
        operation: {
          type: 'rename',
          target: { kind: 'model' },
          name: 'No origin',
          expected: version,
        },
      });
      expect(same.statusCode).toBe(200);
      expect(same.json<{ changed: boolean }>().changed).toBe(false);
      // Two elements of the first top-level folder that holds two, each renamed with its version.
      const tree = await call('reader', 'GET', '/api/models/m2/tree');
      let elements: string[] = [];
      for (const { id } of tree.json<{ items: { id: string }[] }>().items) {
        const folder = await call('reader', 'GET', `/api/models/m2/tree/${id}`);
        elements = folder
          .json<{ items: { id: string; kind: string }[] }>()
          .items.filter((item) => item.kind === 'element')
          .slice(0, 2)
          .map((item) => item.id);
        if (elements.length === 2) {
          break;
        }
      }
      expect(elements).toHaveLength(2);
      const versions = await call(
        'reader',
        'GET',
        `/api/models/m2/versions?ids=${elements.join('&ids=')}`,
      );
      const items = versions.json<{ items: { target: { id: string }; version: string }[] }>().items;
      expect(items).toHaveLength(2);
      const compound = await call('editor', 'POST', '/api/models/m2/operations', {
        operation: {
          type: 'compound',
          operations: items.map((item, index) => ({
            type: 'rename',
            target: { kind: 'concept', id: item.target.id },
            name: `Renamed ${String(index)}`,
            expected: item.version,
          })),
        },
      });
      expect(compound.statusCode, compound.body).toBe(200);
    });
    expect(heard).toMatchObject([
      {
        kind: 'change',
        operations: ['rename', 'rename'],
        lastChange: { operation: 'compound' },
      },
    ]);
  });

  it('a grant given, changed, and taken away, with the user it concerns; none taken, nothing', async () => {
    const heard = await heardDuring(m2(), async () => {
      const nobody = ids.get('nobody') ?? '';
      expect(
        (await call('owner', 'PUT', `/api/models/m2/access/${nobody}`, { role: 'reader' }))
          .statusCode,
      ).toBe(200);
      expect(
        (await call('owner', 'PUT', `/api/models/m2/access/${nobody}`, { role: 'editor' }))
          .statusCode,
      ).toBe(200);
      expect((await call('owner', 'DELETE', `/api/models/m2/access/${nobody}`)).statusCode).toBe(
        204,
      );
      // Nothing to take away.
      expect((await call('owner', 'DELETE', `/api/models/m2/access/${nobody}`)).statusCode).toBe(
        204,
      );
    });
    expect(heard).toEqual([
      { kind: 'access', model: m2(), user: userIri('nobody') },
      { kind: 'access', model: m2(), user: userIri('nobody') },
      { kind: 'access', model: m2(), user: userIri('nobody') },
    ]);
  });

  it("a template's deletion", async () => {
    const saved = await call('owner', 'POST', '/api/templates', {
      modelId: 'm2',
      name: 'A template',
      description: '',
      thumbnails: [],
    });
    expect(saved.statusCode, saved.body).toBe(201);
    const templateId = saved.json<{ id: string }>().id;
    const heard = await heardDuring(modelIri(BASE_IRI, templateId), async () => {
      expect((await call('owner', 'DELETE', `/api/templates/${templateId}`)).statusCode).toBe(204);
    });
    expect(heard).toEqual([{ kind: 'deleted', model: modelIri(BASE_IRI, templateId) }]);
  });
});

/** The app with its event streams alone, over a stand-in reader, for the stream's own mechanics. */
async function standAloneApp(options: {
  readonly corsOrigins?: readonly string[];
  readonly changes?: ReturnType<typeof createModelChanges>;
  readonly lastChange?: () => Promise<undefined>;
}) {
  return buildApp({
    config: {
      logLevel: 'silent',
      revision: 'test',
      importMaxBytes: 1024,
      corsOrigins: options.corsOrigins ?? [],
    },
    models: UNUSED_IMPORTER,
    catalog: {
      list: () => Promise.reject(new Error('unused')),
      exportFile: () => Promise.reject(new Error('unused')),
      validate: () => Promise.reject(new Error('unused')),
      readModel: () => Promise.reject(new Error('unused')),
    },
    healthyData: memoryClient(),
    reader: {
      lastChange: options.lastChange ?? (() => Promise.resolve(undefined)),
    } as unknown as ModelReader,
    editor: UNUSED_EDITOR,
    templates: UNUSED_TEMPLATES,
    metamodel: createMetamodelService(() => Promise.reject(new Error('unused'))),
    events: { changes: options.changes ?? createModelChanges(), baseIri: BASE_IRI },
  });
}

describe('the event stream of a model', () => {
  it('answers 401 without a session, 403 without a grant, and 404 for a model that is not stored', async () => {
    const anonymous = await open(undefined);
    expect(anonymous.status).toBe(401);
    const nobody = await open('nobody');
    expect(nobody.status).toBe(403);
    const missing = await open('admin', 'missing');
    expect(missing.status).toBe(404);
  });

  it('opens with hello: its ID and the last change; tells another tab of a change, never the tab that made it', async () => {
    const reader = await open('reader');
    const editor = await open('editor');
    expect(reader.status).toBe(200);
    expect(reader.contentType).toBe('text/event-stream; charset=utf-8');
    const readerHello = await hello(reader);
    const editorHello = await hello(editor);
    expect(readerHello.stream).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(editorHello.stream).not.toBe(readerHello.stream);
    const details = await call('reader', 'GET', '/api/models/m1');
    expect(readerHello.lastChange).toEqual(
      details.json<{ lastChange?: unknown }>().lastChange ?? null,
    );

    await rename('editor', 'From the editor', editorHello.stream);
    await rename('owner', 'From the owner');

    const first = await reader.next();
    expect(first).toMatchObject({
      event: 'change',
      data: { operations: ['rename'], lastChange: { by: userIri('editor'), operation: 'rename' } },
    });
    expect(await reader.next()).toMatchObject({
      event: 'change',
      data: { lastChange: { by: userIri('owner') } },
    });
    // The editor's own edit is not told to its own stream: the owner's is the first it hears.
    expect(await editor.next()).toMatchObject({
      event: 'change',
      data: { lastChange: { by: userIri('owner') } },
    });
    // A new stream opens with the last change.
    const later = await open('reader');
    expect((await hello(later)).lastChange).toMatchObject({ by: userIri('owner') });
    for (const stream of [reader, editor, later]) {
      stream.close();
    }
  });

  it('keeps the connection alive with comment lines', async () => {
    const stream = await open('reader');
    await hello(stream);
    await new Promise((resolve) => setTimeout(resolve, HEARTBEAT_MS * 4));
    expect(stream.comments()).toBeGreaterThanOrEqual(2);
    stream.close();
  });

  it('tells a changed grant with access and stays; ends after access when the grant is taken away', async () => {
    const reader = await open('reader', 'm3');
    const editor = await open('editor', 'm3');
    await hello(reader);
    await hello(editor);
    const readerId = ids.get('reader') ?? '';

    expect(
      (await call('owner', 'PUT', `/api/models/m3/access/${readerId}`, { role: 'editor' }))
        .statusCode,
    ).toBe(200);
    expect(await reader.next()).toEqual({ event: 'access', data: {} });
    // Another user's grant is not the editor's concern.
    expect(await editor.quiet(RECHECK_MS * 2)).toBe(true);

    expect((await call('owner', 'DELETE', `/api/models/m3/access/${readerId}`)).statusCode).toBe(
      204,
    );
    expect(await reader.next()).toEqual({ event: 'access', data: {} });
    expect(await reader.next()).toBe('end');
    // Without the grant, the stream does not open again.
    expect((await open('reader', 'm3')).status).toBe(403);
    editor.close();
  });

  it('ends when the session ends, within the time of a recheck', async () => {
    const stream = await open('leaver');
    await hello(stream);
    const disabled = await call('admin', 'PATCH', `/api/users/${ids.get('leaver') ?? ''}`, {
      enabled: false,
    });
    expect(disabled.statusCode, disabled.body).toBe(200);
    expect(await stream.next(RECHECK_MS * 20)).toEqual({ event: 'access', data: {} });
    expect(await stream.next()).toBe('end');
  });

  it('tells deleted and ends when the model is deleted', async () => {
    const reader = await open('reader', 'm2');
    await hello(reader);
    expect((await call('owner', 'DELETE', '/api/models/m2')).statusCode).toBe(204);
    expect(await reader.next()).toEqual({ event: 'deleted', data: {} });
    expect(await reader.next()).toBe('end');
  });

  it(`holds at most ${String(MAX_STREAMS)} streams per user, also asked for at once, and frees a place when one closes`, async () => {
    await tokenOf('owner');
    // Two more than the limit at the same moment: each waits for its read of the last change.
    const asked = await Promise.all(Array.from({ length: MAX_STREAMS + 2 }, () => open('owner')));
    const streams = asked.filter((stream) => stream.status === 200);
    expect(streams).toHaveLength(MAX_STREAMS);
    expect(asked.filter((stream) => stream.status === 429)).toHaveLength(2);
    for (const stream of streams) {
      await hello(stream);
    }
    const over = await open('owner');
    expect(over.status).toBe(429);
    // Another user has places of their own.
    const reader = await open('reader');
    expect(reader.status).toBe(200);
    streams[0]?.close();
    await new Promise((resolve) => setTimeout(resolve, 100));
    const again = await open('owner');
    expect(again.status).toBe(200);
    for (const stream of [...streams.slice(1), reader, again]) {
      stream.close();
    }
  });

  it('tells a change that came while it read the last change, after hello', async () => {
    const changes = createModelChanges();
    const during = {
      by: `${BASE_IRI}user/someone`,
      at: '2026-11-17T12:00:00.000Z',
      operation: 'rename',
    };
    const app = await standAloneApp({
      changes,
      lastChange: () => {
        changes.publish({
          kind: 'change',
          model: modelIri(BASE_IRI, 'm1'),
          lastChange: during,
          operations: ['rename'],
          origin: undefined,
        });
        return Promise.resolve(undefined);
      },
    });
    const address = await app.listen({ host: '127.0.0.1', port: 0 });
    try {
      const controller = new AbortController();
      const response = await fetch(`${address}/api/models/m1/events`, {
        signal: controller.signal,
      });
      expect(response.status).toBe(200);
      const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
      let text = '';
      while (reader !== undefined && !text.includes('event: change')) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        text += value;
      }
      expect(text.indexOf('event: hello')).toBeGreaterThanOrEqual(0);
      expect(text.indexOf('event: change')).toBeGreaterThan(text.indexOf('event: hello'));
      expect(text).toContain(JSON.stringify(during));
      controller.abort();
    } finally {
      const closing = app.close();
      app.server.closeAllConnections();
      await closing;
    }
  });

  it('refuses to open when the caller may no longer read the model once it listens', async () => {
    const changes = createModelChanges();
    let checks = 0;
    const app = Fastify().withTypeProvider<TypeBoxTypeProvider>();
    registerModelEventRoutes(app, {
      changes,
      reader: { lastChange: () => Promise.resolve(undefined) },
      baseIri: BASE_IRI,
      // As if the grant was taken away after the route's authorization.
      allowed: () => {
        checks += 1;
        return Promise.resolve(false);
      },
    });
    try {
      const response = await app.inject({ url: '/api/models/m1/events' });
      expect(response.statusCode).toBe(403);
      expect(response.json<{ code: string }>().code).toBe('Forbidden');
      expect(checks).toBe(1);
      // It stopped listening: a change of the model reaches no stream.
      changes.publish({ kind: 'deleted', model: modelIri(BASE_IRI, 'm1') });
    } finally {
      await app.close();
    }
  });

  it('checks again before hello when the grant changed while it opened', async () => {
    const changes = createModelChanges();
    const model = modelIri(BASE_IRI, 'm1');
    let checks = 0;
    const app = Fastify().withTypeProvider<TypeBoxTypeProvider>();
    registerModelEventRoutes(app, {
      changes,
      // The grant is taken away after the first check, while the last change is still read.
      reader: {
        lastChange: async () => {
          await new Promise((resolve) => setTimeout(resolve, 20));
          changes.publish({ kind: 'access', model, user: 'someone' });
          return undefined;
        },
      },
      baseIri: BASE_IRI,
      allowed: () => {
        checks += 1;
        return Promise.resolve(checks === 1);
      },
    });
    try {
      const response = await app.inject({ url: '/api/models/m1/events' });
      expect(response.statusCode).toBe(403);
      expect(response.body).not.toContain('event: hello');
      expect(checks).toBe(2);
    } finally {
      await app.close();
    }
  });

  it('checks again before hello while the grant keeps changing, and tells nothing that came before a check that answers no (issue #383)', async () => {
    const changes = createModelChanges();
    const model = modelIri(BASE_IRI, 'm1');
    let checks = 0;
    const app = Fastify().withTypeProvider<TypeBoxTypeProvider>();
    registerModelEventRoutes(app, {
      changes,
      reader: {
        lastChange: async () => {
          await new Promise((resolve) => setTimeout(resolve, 20));
          changes.publish({ kind: 'access', model, user: 'someone' });
          return undefined;
        },
      },
      baseIri: BASE_IRI,
      allowed: async () => {
        checks += 1;
        if (checks === 2) {
          // The second check read the grant before it was taken away again; another tab then
          // changes and deletes the model. The check answers yes, the third no.
          changes.publish({ kind: 'access', model, user: 'someone' });
          changes.publish({
            kind: 'change',
            model,
            lastChange: { by: 'someone else', at: '2026-12-05T12:00:00.000Z', operation: 'rename' },
            operations: ['rename'],
            origin: undefined,
          });
          changes.publish({ kind: 'deleted', model });
        }
        await Promise.resolve();
        return checks < 3;
      },
    });
    try {
      const response = await app.inject({ url: '/api/models/m1/events' });
      expect(response.statusCode).toBe(403);
      expect(response.body).not.toContain('event:');
      expect(checks).toBe(3);
    } finally {
      await app.close();
    }
  });

  it('tells no change that comes while a revoked grant is checked, and ends', async () => {
    const changes = createModelChanges();
    let release: (allowed: boolean) => void = () => undefined;
    let opened = false;
    const app = Fastify().withTypeProvider<TypeBoxTypeProvider>();
    registerModelEventRoutes(app, {
      changes,
      reader: { lastChange: () => Promise.resolve(undefined) },
      baseIri: BASE_IRI,
      // The check at the opening passes; the next one waits until the test releases it.
      allowed: () =>
        opened
          ? new Promise<boolean>((resolve) => {
              release = resolve;
            })
          : Promise.resolve((opened = true)),
    });
    const address = await app.listen({ host: '127.0.0.1', port: 0 });
    try {
      const response = await fetch(`${address}/api/models/m1/events`);
      expect(response.status).toBe(200);
      const text = new Response(response.body).text();
      await new Promise((resolve) => setTimeout(resolve, 50));
      const model = modelIri(BASE_IRI, 'm1');
      changes.publish({ kind: 'access', model, user: 'someone' });
      changes.publish({
        kind: 'change',
        model,
        lastChange: { by: 'someone else', at: '2026-11-17T12:00:00.000Z', operation: 'rename' },
        operations: ['rename'],
        origin: undefined,
      });
      release(false);
      const told = await text;
      expect(told).toContain('event: hello');
      expect(told).toContain('event: access');
      expect(told).not.toContain('event: change');
    } finally {
      await app.close();
    }
  });

  it('tells the changes held during a check once the caller may still read the model', async () => {
    const changes = createModelChanges();
    let release: (allowed: boolean) => void = () => undefined;
    let opened = false;
    const app = Fastify().withTypeProvider<TypeBoxTypeProvider>();
    registerModelEventRoutes(app, {
      changes,
      reader: { lastChange: () => Promise.resolve(undefined) },
      baseIri: BASE_IRI,
      allowed: () =>
        opened
          ? new Promise<boolean>((resolve) => {
              release = resolve;
            })
          : Promise.resolve((opened = true)),
    });
    const address = await app.listen({ host: '127.0.0.1', port: 0 });
    try {
      const controller = new AbortController();
      const response = await fetch(`${address}/api/models/m1/events`, {
        signal: controller.signal,
      });
      const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();
      await new Promise((resolve) => setTimeout(resolve, 50));
      const model = modelIri(BASE_IRI, 'm1');
      changes.publish({ kind: 'access', model, user: 'someone' });
      changes.publish({
        kind: 'change',
        model,
        lastChange: { by: 'someone else', at: '2026-11-17T12:00:00.000Z', operation: 'rename' },
        operations: ['rename'],
        origin: undefined,
      });
      release(true);
      let text = '';
      while (reader !== undefined && !text.includes('event: change')) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        text += value;
      }
      expect(text.indexOf('event: change')).toBeGreaterThan(text.indexOf('event: access'));
      controller.abort();
    } finally {
      const closing = app.close();
      app.server.closeAllConnections();
      await closing;
    }
  });

  it('keeps the headers that hooks set, such as CORS for another shell', async () => {
    const shell = 'https://shell.example';
    const app = await standAloneApp({ corsOrigins: [shell] });
    const address = await app.listen({ host: '127.0.0.1', port: 0 });
    try {
      const controller = new AbortController();
      const response = await fetch(`${address}/api/models/m1/events`, {
        headers: { origin: shell },
        signal: controller.signal,
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('access-control-allow-origin')).toBe(shell);
      expect(response.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
      controller.abort();
    } finally {
      const closing = app.close();
      app.server.closeAllConnections();
      await closing;
    }
  });

  it('ends every open stream when the app-api stops', async () => {
    const own = await operationsApp([['m1', archisurance()]]);
    const address = await own.app.listen({ host: '127.0.0.1', port: 0 });
    const response = await fetch(`${address}/api/models/m1/events`);
    expect(response.status).toBe(200);
    const body = response.body;
    expect(body).not.toBeNull();
    const reading = new Response(body).text();
    await own.app.close();
    const text = await reading;
    expect(text).toContain('event: hello');
  });
});
