// A request without a session is refused before its body is read (ADR-0016, issue #298): the
// authentication needs only the headers and runs in Fastify's `onRequest` hook, so an anonymous
// request answers 401 on every route that is not public, whatever its body (malformed, over the
// route's limit, or of a media type the route does not take); a request for which no route exists
// answers 404 to every caller, also before its body (#295); and a
// large body is not taken in: over a real connection the refusal closes it, so that Node does not
// read and discard the rest. A public route still reads and validates its body; a signed-in
// request behaves as before, with the authentication's HealthyData calls in its Server-Timing and
// its user as the actor, a session that ends while its body arrives still stops it, and one that
// nothing changed meanwhile looks its user up once; within the time limit of a write of users and
// grants that failed (#256), a request with a body reads its user once the body has come; and the
// CORS hook still answers a preflight before the authentication. Over HealthyData in memory.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Agent, request as httpRequest } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { loadArchimateFile } from '@webarchi/archimate-io';
import type { InjectOptions, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi, type MockInstance } from 'vitest';

import { UNKNOWN_OUTCOME_HOLD_MS } from '../src/access/access-data.ts';
import { USER_CACHE_SECONDS } from '../src/access/authentication.ts';
import { bootstrapAccess } from '../src/access/bootstrap.ts';
import type { AccessStore } from '../src/access/store.ts';
import { codeFor } from './mail-codes.ts';
import {
  IMPORT_MAX_BYTES,
  SYSTEM_ACTOR,
  operationsApp,
  type OperationsApp,
} from './operations-app.ts';

const ARCHISURANCE = new URL(
  '../../../packages/semantic-install/assets/generated/Archisurance.archimate',
  import.meta.url,
);
const archisurance = () => loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;

const PASSWORD = 'a password of twelve or more';
const ADMIN_EMAIL = 'admin@example.org';
const NOBODY_EMAIL = 'nobody@example.org';
/** Another shell's origin (`WEBARCHI_APP_API_CORS_ORIGINS`). */
const SHELL = 'https://shell.example';
const JSON_TYPE = 'application/json';

/** The bodies that a route refuses before its handler, each with its media type. */
const BAD_BODIES = {
  malformed: { type: JSON_TYPE, payload: '{"operation": ' },
  /** One byte over the largest limit of any route, so over the limit of every route. */
  oversized: { type: JSON_TYPE, payload: Buffer.alloc(IMPORT_MAX_BYTES + 1, 0x20) },
  'of an unsupported type': { type: 'application/x-not-supported', payload: 'x' },
} as const;

/**
 * Requests for which no route exists: every caller gets the not-found handler's 404 (#295), and
 * it comes at the headers, before the body.
 */
const UNKNOWN_ROUTES = [
  { method: 'POST', url: '/api/no-such-route' },
  { method: 'PUT', url: '/nothing' },
  { method: 'POST', url: '/api/models/m1/nope' },
] as const;

let built: OperationsApp | undefined;
/** The clock of the tokens and of the cache of users, in seconds; moved by the tests alone. */
let clock = Math.floor(Date.now() / 1000);
let dir: string;
let adminToken: string;
let adminIri: string;
let adminId: string;
let nobodyToken: string;
const silentLog = { info: () => undefined, warn: () => undefined, error: () => undefined };

function appOf(): OperationsApp & { access: NonNullable<OperationsApp['access']> } {
  if (built?.access === undefined) {
    throw new Error('the app was not built');
  }
  return built as OperationsApp & { access: NonNullable<OperationsApp['access']> };
}

/** Signs in by the bearer form; a made user's first sign-in verifies its address by the code. */
async function signIn(email: string): Promise<string> {
  const { app, access } = appOf();
  let response = await app.inject({
    method: 'POST',
    url: '/api/session',
    payload: { email, password: PASSWORD, bearer: true },
  });
  if (response.statusCode === 403) {
    response = await app.inject({
      method: 'POST',
      url: '/api/session/code/verify',
      payload: { email, code: await codeFor(access.mailer, email), bearer: true },
    });
  }
  expect(response.statusCode, `the sign-in of ${email}`).toBe(200);
  return response.json<{ token: string }>().token;
}

function send(
  method: NonNullable<InjectOptions['method']>,
  url: string,
  body: { readonly type: string; readonly payload: string | Buffer },
  headers: Record<string, string> = {},
): Promise<LightMyRequestResponse> {
  return appOf().app.inject({
    method,
    url,
    headers: { 'content-type': body.type, ...headers },
    payload: body.payload,
  });
}

/** Every operation of the OpenAPI document with its declaration, its path's IDs filled in. */
function operations(): { method: string; url: string; isPublic: boolean }[] {
  const document = appOf().app.swagger() as unknown as {
    paths: Record<string, Record<string, { 'x-access'?: Record<string, unknown> }>>;
  };
  return Object.entries(document.paths).flatMap(([path, methods]) =>
    Object.entries(methods).map(([method, operation]) => ({
      method: method.toUpperCase(),
      url: path.replace(/\{[^}]+\}/g, 'm1'),
      isPublic: operation['x-access']?.public === true,
    })),
  );
}

/** A body of `size` bytes, made as it is read, that counts how much of it was read. */
function countedBody(size: number): { stream: Readable; read: () => number } {
  const chunk = Buffer.alloc(64 * 1024, 0x20);
  let made = 0;
  const stream = new Readable({
    read() {
      if (made >= size) {
        this.push(null);
        return;
      }
      made += chunk.length;
      this.push(chunk);
    },
  });
  return { stream, read: () => made };
}

/** The number of HealthyData calls that a Server-Timing header reports. */
function reportedCalls(header: unknown): number {
  const match = /healthydata;dur=[\d.]+;desc="(\d+) calls"/.exec(String(header));
  return match === null ? Number.NaN : Number(match[1]);
}

const rename = (name: string, version: string) => ({
  operation: { type: 'rename', target: { kind: 'model' }, name, expected: version },
});

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'webarchi-auth-before-body-'));
  writeFileSync(join(dir, 'admin-password'), `${PASSWORD}\n`);
  built = await operationsApp([['m1', archisurance()]], {
    access: { nowSeconds: () => clock },
    corsOrigins: [SHELL],
  });
  const { app, access } = appOf();
  await bootstrapAccess({
    store: access.store,
    grants: access.grants,
    systemActor: SYSTEM_ACTOR,
    passwordFile: join(dir, 'admin-password'),
    email: ADMIN_EMAIL,
    reset: false,
    mustChangePassword: false,
    log: silentLog,
  });
  adminToken = await signIn(ADMIN_EMAIL);
  const me = await app.inject({
    url: '/api/session',
    headers: { authorization: `Bearer ${adminToken}` },
  });
  ({ iri: adminIri, id: adminId } = me.json<{ user: { iri: string; id: string } }>().user);
  const created = await app.inject({
    method: 'POST',
    url: '/api/users',
    headers: { authorization: `Bearer ${adminToken}` },
    payload: {
      email: NOBODY_EMAIL,
      displayName: 'Nobody',
      level: 'user',
      password: PASSWORD,
      mustChangePassword: false,
    },
  });
  expect(created.statusCode, 'the creation of a user without a grant').toBe(201);
  nobodyToken = await signIn(NOBODY_EMAIL);
}, 120_000);

afterAll(async () => {
  // A connection of the tests over a real socket that the server still keeps.
  const closing = built?.app.close();
  built?.app.server.closeAllConnections();
  await closing;
  rmSync(dir, { recursive: true, force: true });
});

describe('a request without a session', () => {
  it('answers 401 on every route that is not public, whatever its body', async () => {
    const failures: string[] = [];
    const refused = operations().filter((operation) => !operation.isPublic);
    expect(refused.length).toBeGreaterThan(50);
    for (const { method, url } of refused) {
      for (const [kind, body] of Object.entries(BAD_BODIES)) {
        const response = await send(method, url, body);
        const code =
          response.statusCode === 401 && response.body.length > 0
            ? response.json<{ code?: string }>().code
            : undefined;
        if (
          response.statusCode !== 401 ||
          (method !== 'HEAD' && code !== 'Unauthenticated') ||
          !String(response.headers['www-authenticate']).startsWith('Bearer')
        ) {
          failures.push(
            `${method} ${url} with a body ${kind}: HTTP ${String(response.statusCode)}`,
          );
        }
      }
    }
    expect(failures).toEqual([]);
  }, 60_000);

  it('answers 404 for a route that does not exist, whatever its body, also signed in (#295)', async () => {
    // The not-found handler's answer, given at the headers: for every caller, with or without a
    // token, and before the body, which is not parsed or read to its end.
    const failures: string[] = [];
    for (const [caller, headers] of [
      ['no token', {}],
      ['a valid token', { authorization: `Bearer ${nobodyToken}` }],
      ['a token that is not valid', { authorization: 'Bearer v1.not.valid' }],
    ] as const) {
      for (const { method, url } of UNKNOWN_ROUTES) {
        for (const [kind, body] of Object.entries(BAD_BODIES)) {
          const response = await send(method, url, body, headers);
          if (
            response.statusCode !== 404 ||
            response.json<{ code?: string; message?: string }>().code !== 'NotFound' ||
            response.json<{ message?: string }>().message !== `No route ${method} ${url}`
          ) {
            failures.push(
              `${method} ${url} with a body ${kind} (${caller}): HTTP ${String(response.statusCode)}`,
            );
          }
        }
      }
    }
    expect(failures).toEqual([]);
  }, 60_000);

  it('answers 401 the same way with a token that is not valid', async () => {
    for (const body of Object.values(BAD_BODIES)) {
      const response = await send('POST', '/api/models/m1/operations', body, {
        authorization: 'Bearer v1.not.valid',
      });
      expect(response.statusCode).toBe(401);
      expect(response.json()).toMatchObject({ code: 'Unauthenticated' });
    }
  });

  it('is answered before its body is read: nothing of a large body is taken in', async () => {
    // Under `inject`, which has no socket; over a real connection, below.
    const size = 24 * 1024 * 1024;
    for (const [url, type] of [
      ['/api/models/m1/operations', JSON_TYPE],
      ['/api/models/import', 'application/octet-stream'],
      ['/api/templates/import', 'application/octet-stream'],
      [UNKNOWN_ROUTES[0].url, JSON_TYPE],
    ] as const) {
      const body = countedBody(size);
      const response = await appOf().app.inject({
        method: 'POST',
        url,
        headers: { 'content-type': type, 'content-length': String(size) },
        payload: body.stream,
      });
      expect(response.statusCode, url).toBe(url === UNKNOWN_ROUTES[0].url ? 404 : 401);
      expect(body.read(), `the bytes of ${url} read`).toBeLessThan(1024 * 1024);
      expect(body.stream.readableEnded, `the body of ${url} read to its end`).toBe(false);
      body.stream.destroy();
    }
  }, 60_000);
});

describe('a public route', () => {
  it('still reads and validates its body: the sign-in', async () => {
    for (const [kind, status, code] of [
      ['malformed', 400, 'InvalidRequest'],
      ['oversized', 413, 'RequestBodyTooLarge'],
      ['of an unsupported type', 415, 'UnsupportedMediaType'],
    ] as const) {
      const response = await send('POST', '/api/session', BAD_BODIES[kind]);
      expect(response.statusCode, kind).toBe(status);
      expect(response.json(), kind).toMatchObject({ code });
    }
    const invalid = await appOf().app.inject({
      method: 'POST',
      url: '/api/session',
      payload: { email: ADMIN_EMAIL },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toMatchObject({ code: 'InvalidRequest' });
  });
});

describe('a signed-in request', () => {
  it('with the right reads, parses, and validates its body as before, and acts as its user', async () => {
    const authorization = `Bearer ${adminToken}`;
    for (const [kind, status, code] of [
      ['malformed', 400, 'InvalidRequest'],
      ['oversized', 413, 'RequestBodyTooLarge'],
      ['of an unsupported type', 415, 'UnsupportedMediaType'],
    ] as const) {
      const response = await send('POST', '/api/models/m1/operations', BAD_BODIES[kind], {
        authorization,
      });
      expect(response.statusCode, kind).toBe(status);
      expect(response.json(), kind).toMatchObject({ code });
    }
    const invalid = await appOf().app.inject({
      method: 'POST',
      url: '/api/models/m1/operations',
      headers: { authorization },
      payload: { operation: { type: 'no such operation' } },
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toMatchObject({ code: 'InvalidRequest' });
    const model = await appOf().app.inject({ url: '/api/models/m1', headers: { authorization } });
    const renamed = await appOf().app.inject({
      method: 'POST',
      url: '/api/models/m1/operations',
      headers: { authorization },
      payload: rename('Renamed by the admin', model.json<{ version: string }>().version),
    });
    expect(renamed.statusCode).toBe(200);
    expect(renamed.json()).toMatchObject({ lastChange: { by: adminIri } });
    const writes = appOf()
      .healthyData.audit()
      .filter((line) => line.route === 'POST /triples/transaction');
    expect(writes.at(-1)?.onBehalfOf).toBe(adminIri);
  }, 30_000);

  it('without the right is refused after its body is parsed, as a declaration may read the model from it', async () => {
    const authorization = `Bearer ${nobodyToken}`;
    const refused = await appOf().app.inject({
      method: 'POST',
      url: '/api/models/m1/operations',
      headers: { authorization },
      payload: rename('Renamed by nobody', 'any version'),
    });
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ code: 'Forbidden', required: { role: 'editor' } });
    const malformed = await send('POST', '/api/models/m1/operations', BAD_BODIES.malformed, {
      authorization,
    });
    expect(malformed.statusCode).toBe(400);
    const template = await send('POST', '/api/templates', BAD_BODIES.malformed, {
      authorization,
    });
    expect(template.statusCode).toBe(400);
    const named = await appOf().app.inject({
      method: 'POST',
      url: '/api/templates',
      headers: { authorization },
      payload: { modelId: 'm1', name: 'Not mine' },
    });
    expect(named.statusCode).toBe(403);
    expect(named.json()).toMatchObject({ code: 'Forbidden', required: { role: 'owner' } });
  }, 30_000);

  it('with the session cookie from another origin is refused before its body is read', async () => {
    const { access } = appOf();
    const response = await send('POST', '/api/models/m1/operations', BAD_BODIES.malformed, {
      cookie: `${access.cookieName}=${adminToken}`,
      origin: 'https://other.example',
    });
    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ code: 'CrossOrigin' });
  });

  it("reports the authentication's HealthyData calls in its Server-Timing", async () => {
    const { app, access, healthyData } = appOf();
    // The user's lookup, which the cache would otherwise answer.
    access.authentication.forget(adminId);
    const before = healthyData.audit().length;
    const response = await app.inject({
      url: '/api/session',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(response.statusCode).toBe(200);
    const calls = healthyData.audit().length - before;
    expect(calls).toBeGreaterThan(0);
    expect(reportedCalls(response.headers['server-timing'])).toBe(calls);
  });
});

describe('another shell on a configured origin', () => {
  it('gets its preflight answered before the authentication, and a refusal with the CORS headers', async () => {
    const preflight = await appOf().app.inject({
      method: 'OPTIONS',
      url: '/api/models/m1/operations',
      headers: {
        origin: SHELL,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type, authorization',
      },
    });
    expect(preflight.statusCode).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe(SHELL);
    const refused = await send('POST', '/api/models/m1/operations', BAD_BODIES.malformed, {
      origin: SHELL,
    });
    expect(refused.statusCode).toBe(401);
    expect(refused.headers['access-control-allow-origin']).toBe(SHELL);
  });
});

describe('over a real connection', () => {
  let port = 0;

  beforeAll(async () => {
    const { app } = appOf();
    await app.listen({ host: '127.0.0.1', port: 0 });
    port = (app.server.address() as AddressInfo).port;
  });

  /**
   * Sends the headers of an anonymous POST of JSON that announces `size` bytes, by its length or
   * chunked, and then the body for as long as the app takes it. Resolves with the answer's head,
   * the bytes sent, and whether the app closed the connection; one still open half a second after
   * the whole body was sent is reported open.
   */
  function upload(
    url: string,
    size: number,
    framing: 'length' | 'chunked',
  ): Promise<{ head: string; sent: number; closed: boolean }> {
    return new Promise((resolve) => {
      const socket = connect(port, '127.0.0.1');
      const chunk = Buffer.alloc(64 * 1024, 0x20);
      const framed =
        framing === 'chunked'
          ? Buffer.concat([
              Buffer.from(`${chunk.length.toString(16)}\r\n`),
              chunk,
              Buffer.from('\r\n'),
            ])
          : chunk;
      let head = '';
      let sent = 0;
      let closed = false;
      socket.on('data', (data: Buffer) => {
        head += data.toString('latin1');
      });
      // EPIPE or ECONNRESET once the app has closed the connection.
      socket.on('error', () => undefined);
      socket.on('close', () => {
        closed = true;
        resolve({ head, sent, closed });
      });
      socket.write(
        [
          `POST ${url} HTTP/1.1`,
          'host: 127.0.0.1',
          'content-type: application/json',
          framing === 'chunked' ? 'transfer-encoding: chunked' : `content-length: ${String(size)}`,
          '',
          '',
        ].join('\r\n'),
      );
      const pump = () => {
        while (!closed && sent < size) {
          sent += chunk.length;
          if (!socket.write(framed)) {
            socket.once('drain', pump);
            return;
          }
        }
        if (!closed) {
          setTimeout(() => {
            resolve({ head, sent, closed });
            socket.destroy();
          }, 500);
        }
      };
      pump();
    });
  }

  /** The status and the `Connection` header of an answer on a connection that asks to be kept. */
  function answerOf(
    method: string,
    path: string,
    headers: Record<string, string>,
    body?: string,
  ): Promise<{ status: number; connection: string | undefined }> {
    const agent = new Agent({ keepAlive: true });
    return new Promise((resolve, reject) => {
      const request = httpRequest(
        { host: '127.0.0.1', port, method, path, headers, agent },
        (response) => {
          response.resume();
          response.on('end', () => {
            agent.destroy();
            resolve({ status: response.statusCode ?? 0, connection: response.headers.connection });
          });
        },
      );
      request.on('error', reject);
      request.end(body);
    });
  }

  it('closes the connection after refusing a request with a body, so the rest is not taken in', async () => {
    const size = 64 * 1024 * 1024;
    for (const framing of ['length', 'chunked'] as const) {
      const result = await upload('/api/models/m1/operations', size, framing);
      expect(result.head, framing).toMatch(/^HTTP\/1\.1 401 /);
      expect(result.head.toLowerCase(), framing).toContain('\r\nconnection: close\r\n');
      expect(result.closed, `the connection of a ${framing} body closed`).toBe(true);
      expect(result.sent, `the bytes of a ${framing} body sent`).toBeLessThan(size);
    }
  }, 60_000);

  it('keeps the connection of a refusal without a body and of a signed-in request with one', async () => {
    const refused = await answerOf('GET', '/api/models', {});
    expect(refused).toEqual({ status: 401, connection: 'keep-alive' });
    const authorization = `Bearer ${adminToken}`;
    const model = await appOf().app.inject({ url: '/api/models/m1', headers: { authorization } });
    const renamed = await answerOf(
      'POST',
      '/api/models/m1/operations',
      { authorization, 'content-type': JSON_TYPE },
      JSON.stringify(
        rename('Renamed over a connection', model.json<{ version: string }>().version),
      ),
    );
    expect(renamed).toEqual({ status: 200, connection: 'keep-alive' });
  });
});

/**
 * Sends a rename of m1 with the admin's token whose body's second half is held back until `meanwhile`
 * has run; the app asks for it only after the `onRequest` hooks have run. Answers the response and
 * the model's version before the rename.
 */
async function renameWhileBodyArrives(
  meanwhile: () => Promise<void>,
): Promise<{ response: LightMyRequestResponse; version: string }> {
  const { app } = appOf();
  const authorization = `Bearer ${adminToken}`;
  const version = (await app.inject({ url: '/api/models/m1', headers: { authorization } })).json<{
    version: string;
  }>().version;
  const payload = JSON.stringify(rename('Renamed while the body came', version));
  const half = Math.floor(payload.length / 2);
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let halfRead: () => void = () => undefined;
  const waiting = new Promise<void>((resolve) => {
    halfRead = resolve;
  });
  let part = 0;
  const body = new Readable({
    read() {
      part += 1;
      if (part === 1) {
        this.push(payload.slice(0, half));
      } else if (part === 2) {
        halfRead();
        void released.then(() => {
          this.push(payload.slice(half));
          this.push(null);
        });
      }
    },
  });
  const pending = app.inject({
    method: 'POST',
    url: '/api/models/m1/operations',
    headers: {
      authorization,
      'content-type': JSON_TYPE,
      'content-length': String(Buffer.byteLength(payload)),
    },
    payload: body,
  });
  await waiting;
  await meanwhile();
  release();
  return { response: await pending, version };
}

/** The version of m1, read with a new sign-in of the admin. */
async function versionAfterSignIn(): Promise<string> {
  adminToken = await signIn(ADMIN_EMAIL);
  const read = await appOf().app.inject({
    url: '/api/models/m1',
    headers: { authorization: `Bearer ${adminToken}` },
  });
  return read.json<{ version: string }>().version;
}

/** When the admin's token expires, in seconds. */
async function adminTokenExpiry(): Promise<number> {
  const session = await appOf().app.inject({
    url: '/api/session',
    headers: { authorization: `Bearer ${adminToken}` },
  });
  return Date.parse(session.json<{ expiresAt: string }>().expiresAt) / 1000;
}

/**
 * Removes the admin, the last owner of m1, from it: the write fails in the queue of writes of
 * users and grants, after which no user is kept for the write's time limit (#256).
 */
async function failLastOwnerRemoval(): Promise<void> {
  const refused = await appOf().app.inject({
    method: 'DELETE',
    url: `/api/models/m1/access/${adminId}`,
    headers: { authorization: `Bearer ${adminToken}` },
  });
  expect(refused.json()).toMatchObject({ code: 'LastOwner' });
}

describe('a session that ends while the body of its request arrives', () => {
  it('stops the request, as when the authentication ran after the body alone', async () => {
    const { app } = appOf();
    const authorization = `Bearer ${adminToken}`;
    const { response, version } = await renameWhileBodyArrives(async () => {
      const endAll = await app.inject({
        method: 'POST',
        url: '/api/session/end-all',
        headers: { authorization },
      });
      expect(endAll.statusCode).toBe(204);
    });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      code: 'Unauthenticated',
      message: 'The session has ended',
    });
    expect(await versionAfterSignIn()).toBe(version);
  });

  it('reads the user again once the cache would, and refuses a token that expired meanwhile', async () => {
    const lookups = vi.spyOn(appOf().access.store, 'userById');
    try {
      const { response } = await renameWhileBodyArrives(() => {
        clock += USER_CACHE_SECONDS;
        return Promise.resolve();
      });
      expect(response.statusCode).toBe(200);
      expect(lookups.mock.calls).toEqual([[adminId]]);
    } finally {
      lookups.mockRestore();
    }
    // A token with 10 s left whose user was just read, and is kept for 30 s: while the body
    // arrives, the token expires before the cache would read the user again.
    clock = (await adminTokenExpiry()) - 10;
    const { response, version } = await renameWhileBodyArrives(() => {
      clock += 15;
      return Promise.resolve();
    });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      code: 'Unauthenticated',
      message: 'The session has expired',
    });
    expect(await versionAfterSignIn()).toBe(version);
  });

  it('reads the user again when a write of users and grants fails while the body arrives', async () => {
    // Past the time limit of any write that failed earlier, the user read at the headers is the one
    // the cache keeps.
    clock += UNKNOWN_OUTCOME_HOLD_MS / 1000 + 2;
    let lookups: MockInstance<AccessStore['userById']> | undefined;
    try {
      const { response } = await renameWhileBodyArrives(async () => {
        await failLastOwnerRemoval();
        lookups = vi.spyOn(appOf().access.store, 'userById');
      });
      expect(response.statusCode).toBe(200);
      expect(lookups?.mock.calls).toEqual([[adminId]]);
    } finally {
      lookups?.mockRestore();
    }
  });
});

describe('a signed-in request with a body, while a write that failed may still be committed', () => {
  it('looks its user up once, once its body has come', async () => {
    const { app, access } = appOf();
    const authorization = `Bearer ${adminToken}`;
    // No user is kept now, so that every request looks its user up.
    await failLastOwnerRemoval();
    const version = (await app.inject({ url: '/api/models/m1', headers: { authorization } })).json<{
      version: string;
    }>().version;
    const lookups = vi.spyOn(access.store, 'userById');
    try {
      const renamed = await app.inject({
        method: 'POST',
        url: '/api/models/m1/operations',
        headers: { authorization },
        payload: rename('Renamed while no user is kept', version),
      });
      expect(renamed.statusCode).toBe(200);
      expect(lookups.mock.calls).toEqual([[adminId]]);
    } finally {
      lookups.mockRestore();
    }
  });

  it('reads its user once its body has come, so that a write committed meanwhile stops it', async () => {
    const { access } = appOf();
    await failLastOwnerRemoval();
    // A request without a session is still refused before its body.
    const anonymous = await send('POST', '/api/models/m1/operations', BAD_BODIES.malformed);
    expect(anonymous.statusCode).toBe(401);
    // HealthyData commits a write that ends the admin's sessions while the body arrives, as it may
    // commit the write that failed: the authentication does not hear of it.
    const { response, version } = await renameWhileBodyArrives(async () => {
      await access.store.endSessions(adminId, SYSTEM_ACTOR);
    });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({
      code: 'Unauthenticated',
      message: 'The session has ended',
    });
    expect(await versionAfterSignIn()).toBe(version);
  });
});
