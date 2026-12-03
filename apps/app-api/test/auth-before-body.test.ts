// A request without a session is refused before its body is read (ADR-0016, issue #298): the
// authentication needs only the headers and runs in Fastify's `onRequest` hook, so an anonymous
// request answers 401 on every route that is not public whatever its body (malformed, over the
// route's limit, or of a media type the route does not take), and a large body is not taken in.
// A public route still reads and validates its body; a signed-in request behaves as before, with
// the authentication's HealthyData calls in its Server-Timing and its user as the actor; and the
// CORS hook still answers a preflight before the authentication. Over HealthyData in memory.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { loadArchimateFile } from '@webarchi/archimate-io';
import type { InjectOptions, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { bootstrapAccess } from '../src/access/bootstrap.ts';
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

let built: OperationsApp | undefined;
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
  built = await operationsApp([['m1', archisurance()]], { access: {}, corsOrigins: [SHELL] });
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
  await built?.app.close();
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
    const size = 24 * 1024 * 1024;
    for (const [url, type] of [
      ['/api/models/m1/operations', JSON_TYPE],
      ['/api/models/import', 'application/octet-stream'],
      ['/api/templates/import', 'application/octet-stream'],
    ] as const) {
      const body = countedBody(size);
      const response = await appOf().app.inject({
        method: 'POST',
        url,
        headers: { 'content-type': type, 'content-length': String(size) },
        payload: body.stream,
      });
      expect(response.statusCode, url).toBe(401);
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
