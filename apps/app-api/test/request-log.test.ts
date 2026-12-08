// What the app-api logs of a request (#299): its path without the query, as the web's nginx logs
// it. The app is built with the real logger at `info` and a stream that the test reads, so the
// lines are the ones a running stack writes: Fastify's own line of every request, the lines of the
// routes, the error handler's, and the line that ends a request. The requests carry what a query
// may hold: the code and the state of a sign-in through the provider (against the mock provider in
// process), the text of a search of the users and of a model, and the route to return to. Every
// line written while a request runs is read, also one that carries no `reqId` because the
// instance's logger wrote it.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { startMockProvider, type StartedMockProvider } from '@webarchi/oidc-mock';
import { errorCodes, type FastifyLogFn, type LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { bootstrapAccess } from '../src/access/bootstrap.ts';
import { loggedRequest, pathOf, withoutQueryOfReplySentTwice } from '../src/request-log.ts';
import { SYSTEM_ACTOR, operationsApp, type OperationsApp } from './operations-app.ts';

const PASSWORD = 'a password of twelve or more';
const ADMIN_EMAIL = 'admin@example.org';
const CLIENT_ID = 'webarchi-test';
const CLIENT_SECRET = 'the client secret';
const WEB = 'https://web.test';
const silentLog = { info: () => undefined, warn: () => undefined, error: () => undefined };

/** A line of the log, as the logger wrote it. */
interface LogLine {
  readonly level: number;
  readonly msg?: string;
  readonly reqId?: string;
  readonly req?: Record<string, unknown>;
  readonly res?: Record<string, unknown>;
  readonly err?: Record<string, unknown>;
  /** The line as it was written, to look for what it must not hold. */
  readonly raw: string;
  readonly [key: string]: unknown;
}

const WARN = 40;
const ERROR = 50;

let mock: StartedMockProvider;
let dir: string;
let built: (OperationsApp & { access: NonNullable<OperationsApp['access']> }) | undefined;
let token = '';
const lines: LogLine[] = [];
/** The requests whose first line is written and whose last line is not: none between requests. */
const open = new Set<string>();

/** Takes a line of the logger: keeps it, and keeps count of the requests that have not ended. */
function take(raw: string): void {
  const line = { ...(JSON.parse(raw) as LogLine), raw };
  if (line.reqId !== undefined && line.msg === 'incoming request') {
    open.add(line.reqId);
  }
  if (line.reqId !== undefined && line.msg === 'request completed') {
    open.delete(line.reqId);
  }
  lines.push(line);
}

function appOf() {
  if (built === undefined) {
    throw new Error('the app was not built');
  }
  return built;
}

/**
 * Sends a request and returns its answer with every line that the log got from the moment it was
 * sent until Fastify's line that ends it, which is written once the response is out: Fastify's
 * line of the request, whatever the route and the error handler logged, and also a line without
 * the request's `reqId`, as the instance's logger writes it. The requests go one after another,
 * and every earlier one has ended before the next is sent, so the lines are of this request alone.
 */
async function loggedOf<T>(
  url: string,
  send: () => Promise<T>,
): Promise<{ response: T; of: LogLine[]; incoming: LogLine }> {
  await vi.waitFor(() => {
    expect([...open]).toEqual([]);
  });
  const from = lines.length;
  const response = await send();
  await vi.waitFor(() => {
    expect(lines.slice(from).map((line) => line.msg)).toContain('request completed');
  });
  const of = lines.slice(from);
  const incoming = of.find((line) => line.msg === 'incoming request');
  if (incoming?.reqId === undefined) {
    throw new Error(`the log holds no line of the request ${url}`);
  }
  return { response, of, incoming };
}

let listening: Promise<string> | undefined;

/** The app's address over a connection, on a port of the loopback interface, opened once. */
function addressOf(): Promise<string> {
  listening ??= appOf().app.listen({ host: '127.0.0.1', port: 0 });
  return listening;
}

/** A GET in process, as most of the tests send it, with the lines of the log it left. */
function logged(url: string, headers: Record<string, string> = {}) {
  return loggedOf(url, () => appOf().app.inject({ method: 'GET', url, headers }));
}

/** Expects that no line holds any of the texts, in the form it was sent or decoded. */
function expectNoneHolds(of: readonly LogLine[], texts: readonly string[]): void {
  expect(texts.every((text) => text.length >= 8)).toBe(true);
  for (const line of of) {
    for (const text of texts) {
      expect(line.raw, `the line "${line.msg ?? ''}"`).not.toContain(text);
      expect(line.raw, `the line "${line.msg ?? ''}"`).not.toContain(encodeURIComponent(text));
    }
  }
}

/** The cookies that a response sets, as the browser would send them back. */
function cookieHeaderOf(response: LightMyRequestResponse): string {
  const raw = response.headers['set-cookie'];
  const list = Array.isArray(raw) ? raw : raw === undefined ? [] : [raw];
  return list.map((header) => header.split(';')[0]).join('; ');
}

/** Starts a sign-in: the provider's address to send the browser to, and the state cookie. */
async function start(returnTo?: string) {
  const sent = await logged(
    `/api/session/oidc/start${returnTo === undefined ? '' : `?return=${encodeURIComponent(returnTo)}`}`,
  );
  expect(sent.response.statusCode).toBe(303);
  const location = new URL(sent.response.headers.location ?? '');
  return { ...sent, location, cookie: cookieHeaderOf(sent.response) };
}

/** The browser at the provider, which sends it back to the callback with a code and the state. */
async function authorize(location: URL, subject: string): Promise<URLSearchParams> {
  location.searchParams.set('sub', subject);
  const response = await fetch(location, { redirect: 'manual' });
  expect(response.status).toBe(302);
  return new URL(response.headers.get('location') ?? '').searchParams;
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'webarchi-request-log-'));
  writeFileSync(join(dir, 'admin-password'), `${PASSWORD}\n`);
  mock = await startMockProvider({ clients: { [CLIENT_ID]: CLIENT_SECRET } });
  const app = await operationsApp([], {
    log: {
      level: 'info',
      stream: { write: take },
    },
    access: {
      oidc: {
        issuer: mock.url,
        discoveryUrl: `${mock.url}/.well-known/openid-configuration`,
        clientId: CLIENT_ID,
        clientSecret: CLIENT_SECRET,
        provision: 'none',
        publicWebUrl: WEB,
      },
    },
  });
  if (app.access === undefined) {
    throw new Error('no access');
  }
  built = { ...app, access: app.access };
  // A route of the test only, which fails as a route does when HealthyData cannot be reached.
  app.app.get('/test/fails', { schema: { 'x-access': { public: true } } }, () => {
    throw new Error('the route failed');
  });
  // And one that logs through the instance's logger, whose lines carry no `reqId`.
  app.app.get('/test/instance', { schema: { 'x-access': { public: true } } }, (request) => {
    app.app.log.info({ query: request.query }, 'a line of the instance');
    return { done: true };
  });
  // Two with the defect of a route that answers twice (#352): one sends again once its answer is
  // out, the other answers while the headers that it wrote itself are out.
  app.app.get('/test/twice', { schema: { 'x-access': { public: true } } }, (_request, reply) => {
    reply.raw.once('finish', () => {
      void reply.send({ again: true });
    });
    return reply.send({ first: true });
  });
  app.app.get(
    '/test/headers-out',
    { schema: { 'x-access': { public: true } } },
    (_request, reply) => {
      reply.raw.writeHead(200, { 'content-type': 'text/plain' });
      reply.raw.write('first');
      return Promise.resolve('second');
    },
  );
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
  expect(signedIn.statusCode).toBe(200);
  token = signedIn.json<{ token: string }>().token;
  const admin = await app.access.store.userByEmail(ADMIN_EMAIL);
  if (admin === undefined) {
    throw new Error('the first admin was not created');
  }
  await app.access.store.linkIdentity(
    admin.id,
    { issuer: mock.url, subject: 'sub-admin' },
    SYSTEM_ACTOR,
  );
}, 120_000);

afterAll(async () => {
  await built?.app.close();
  await mock.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  lines.length = 0;
});

describe('the path of a request, as the log holds it', () => {
  it('ends where the router ends it: at the query or at a fragment', () => {
    expect(pathOf('/api/users')).toBe('/api/users');
    expect(pathOf('/api/users?query=noor')).toBe('/api/users');
    expect(pathOf('/api/users?')).toBe('/api/users');
    expect(pathOf('/api/users?query=a?b#c')).toBe('/api/users');
    // A fragment that a client sent after all: the router takes what follows it for the query.
    expect(pathOf('/api/session/oidc/callback#code=abc')).toBe('/api/session/oidc/callback');
    expect(pathOf('/api/models/m%201/tree')).toBe('/api/models/m%201/tree');
    expect(pathOf('')).toBe('');
  });
});

describe("the app-api's log of a request", { timeout: 60_000 }, () => {
  it('holds the path of a search without its text, and nothing of the session', async () => {
    const users = await logged('/api/users?query=Text-of-the-search&includeDeleted=true', {
      authorization: `Bearer ${token}`,
    });
    expect(users.response.statusCode).toBe(200);
    // Fastify's fields of a request, with the path where it has the address with its query; a
    // request in process has no port.
    expect(users.incoming.req).toEqual({
      method: 'GET',
      url: '/api/users',
      host: 'localhost:80',
      remoteAddress: '127.0.0.1',
    });
    expect(users.of.map((line) => line.msg)).toEqual(['incoming request', 'request completed']);
    // The line that ends the request names the status and the time, and no address at all.
    expect(users.of[1]?.res).toEqual({ statusCode: 200 });
    expect(users.of[1]?.responseTime).toEqual(expect.any(Number));
    expectNoneHolds(users.of, ['Text-of-the-search', 'includeDeleted', token]);

    const created = await appOf().app.inject({
      method: 'POST',
      url: '/api/models',
      headers: { authorization: `Bearer ${token}` },
      payload: { name: 'A model to search' },
    });
    expect(created.statusCode).toBe(201);
    const { id } = created.json<{ id: string }>();
    const model = await logged(
      `/api/models/${id}/search?text=Text-of-the-search&in=name,documentation`,
      { authorization: `Bearer ${token}`, referer: `${WEB}/?from=Text-of-the-referer` },
    );
    expect(model.response.statusCode).toBe(200);
    expect(model.incoming.req?.url).toBe(`/api/models/${id}/search`);
    // No header but the host is logged: not the token, and not the page the request came from.
    expectNoneHolds(model.of, [
      'Text-of-the-search',
      'documentation',
      'Text-of-the-referer',
      token,
    ]);
  });

  it('holds neither the code nor the state of a sign-in through the provider', async () => {
    // The way out: the route to return to is in the query of the start.
    const flow = await start('#/models/Route-to-return-to');
    expect(flow.incoming.req?.url).toBe('/api/session/oidc/start');
    expectNoneHolds(flow.of, ['Route-to-return-to']);
    const state = flow.location.searchParams.get('state') ?? '';

    // The way back, as the provider sends the browser: with the code and the state.
    const back = await authorize(flow.location, 'sub-admin');
    const code = back.get('code') ?? '';
    expect(back.get('state')).toBe(state);
    const signedIn = await logged(`/api/session/oidc/callback?${back.toString()}`, {
      cookie: flow.cookie,
    });
    expect(signedIn.response.statusCode).toBe(303);
    expect(signedIn.response.headers.location).toBe(`${WEB}/#/models/Route-to-return-to`);
    expect(signedIn.incoming.req?.url).toBe('/api/session/oidc/callback');
    expect(signedIn.of.map((line) => line.msg)).toEqual([
      'incoming request',
      'signed in through the provider',
      'request completed',
    ]);
    // Nor the session that the answer set, or the state cookie that the request carried.
    const session = /webarchi_session_test=([^;]+)/.exec(cookieHeaderOf(signedIn.response))?.[1];
    const stateCookie = flow.cookie.slice(flow.cookie.indexOf('=') + 1);
    expectNoneHolds(signedIn.of, [code, state, session ?? '', stateCookie]);

    // A code that the provider does not take: the exchange fails, and the route logs the error.
    const second = await start();
    const secondState = second.location.searchParams.get('state') ?? '';
    const refusedCode = 'A-code-the-provider-never-issued';
    const failed = await logged(
      `/api/session/oidc/callback?code=${refusedCode}&state=${encodeURIComponent(secondState)}`,
      { cookie: second.cookie },
    );
    expect(failed.response.headers.location).toBe(`${WEB}/#/?sso=failed`);
    const failure = failed.of.find((line) => line.msg === 'a sign-in through the provider failed');
    expect(failure?.level).toBe(WARN);
    expect(failure?.err).toMatchObject({ type: 'OidcError' });
    expect(failed.incoming.req?.url).toBe('/api/session/oidc/callback');
    expectNoneHolds(failed.of, [refusedCode, secondState]);

    // The provider's refusal: its error and description are logged by name, as the route chooses
    // (the reason an operator looks for), and the state beside them in the query is not.
    const third = await start();
    const thirdState = third.location.searchParams.get('state') ?? '';
    const refused = await logged(
      `/api/session/oidc/callback?error=access_denied&error_description=The+user+said+no&state=${encodeURIComponent(thirdState)}`,
      { cookie: third.cookie },
    );
    expect(refused.response.headers.location).toBe(`${WEB}/#/?sso=failed`);
    expect(refused.of.find((line) => line.msg === 'the provider refused a sign-in')).toMatchObject({
      level: WARN,
      error: 'access_denied',
      description: 'The user said no',
    });
    expect(refused.incoming.req?.url).toBe('/api/session/oidc/callback');
    expectNoneHolds(refused.of, [thirdState]);
  });

  it('holds no query in the lines of a request that fails or finds no route', async () => {
    const failing = await logged('/test/fails?secret=Text-of-the-failure');
    expect(failing.response.statusCode).toBe(500);
    expect(failing.of.map((line) => line.msg)).toEqual([
      'incoming request',
      'request failed',
      'request completed',
    ]);
    expect(failing.of[1]).toMatchObject({ level: ERROR, err: { message: 'the route failed' } });
    expect(failing.incoming.req?.url).toBe('/test/fails');
    expectNoneHolds(failing.of, ['Text-of-the-failure']);

    // The answer itself names the address as the client sent it (the error shape's `path`, and
    // the message of an unknown route): it goes to the client that sent it, not into the log.
    const unknown = await logged('/api/no-such-route?secret=Text-of-the-unknown', {
      authorization: `Bearer ${token}`,
    });
    expect(unknown.response.statusCode).toBe(404);
    expect(unknown.response.json()).toMatchObject({
      message: 'No route GET /api/no-such-route?secret=Text-of-the-unknown',
      path: '/api/no-such-route?secret=Text-of-the-unknown',
    });
    expect(unknown.of.map((line) => line.msg)).toEqual(['incoming request', 'request completed']);
    expect(unknown.incoming.req?.url).toBe('/api/no-such-route');
    expectNoneHolds(unknown.of, ['Text-of-the-unknown', token]);
  });

  it('holds of a request over a connection five fields, and no header but the host', async () => {
    const address = await addressOf();
    const sent = await loggedOf('/api/health', () =>
      fetch(`${address}/api/health?probe=Text-of-the-probe`, {
        headers: {
          // Fastify's own serialiser logs this header as `version`; no route reads it.
          'accept-version': 'Text-of-the-version',
          // Not taken for the host: the app trusts no proxy here.
          'x-forwarded-host': 'text-of-the-forwarded-host.example.org',
          'x-forwarded-for': '203.0.113.10',
          authorization: `Bearer ${token}`,
          cookie: 'webarchi_session_test=Text-of-the-cookie',
          referer: `${WEB}/?from=Text-of-the-referer`,
          'user-agent': 'Text-of-the-user-agent',
        },
      }),
    );
    expect(sent.response.status).toBe(200);
    await sent.response.arrayBuffer();
    expect(sent.incoming.req).toEqual({
      method: 'GET',
      url: '/api/health',
      host: new URL(address).host,
      remoteAddress: '127.0.0.1',
      remotePort: expect.any(Number) as number,
    });
    expect(sent.incoming.req?.remotePort).toBeGreaterThan(0);
    expect(sent.of.map((line) => line.msg)).toEqual(['incoming request', 'request completed']);
    expectNoneHolds(sent.of, [
      'Text-of-the-probe',
      'Text-of-the-version',
      'text-of-the-forwarded-host',
      '203.0.113.10',
      'Text-of-the-cookie',
      'Text-of-the-referer',
      'Text-of-the-user-agent',
      token,
    ]);
  });

  it('reads a line that the instance wrote during a request, which has no `reqId`', async () => {
    // The net of the tests above: a line outside the request's own logger is read as well, so a
    // route that logged a query that way would not pass them.
    const sent = await logged('/test/instance?secret=Text-of-the-instance');
    expect(sent.response.statusCode).toBe(200);
    expect(sent.of.map((line) => line.msg)).toEqual([
      'incoming request',
      'a line of the instance',
      'request completed',
    ]);
    expect(sent.of[1]?.reqId).toBeUndefined();
    expect(sent.of[1]?.raw).toContain('Text-of-the-instance');
    expect(() => {
      expectNoneHolds(sent.of, ['Text-of-the-instance']);
    }).toThrow();
  });

  it("holds the path alone in Fastify's warning for a reply sent twice, in both its forms", async () => {
    const address = await addressOf();
    const query = 'secret=Text-of-the-reply';
    /** The lines written from `from` on, once one of them is Fastify's warning. */
    const warnedFrom = async (from: number) => {
      await vi.waitFor(() => {
        expect(
          lines.slice(from).some((line) => line.msg?.startsWith('Reply was already sent')),
        ).toBe(true);
      });
      return lines.slice(from);
    };

    // A second `reply.send` once the answer is out: the error FST_ERR_REP_ALREADY_SENT as `err`,
    // whose message pino writes as the line's `msg` too.
    const from = lines.length;
    const twice = await fetch(`${address}/test/twice?${query}`);
    expect(twice.status).toBe(200);
    expect(await twice.json()).toEqual({ first: true });
    const of = await warnedFrom(from);
    const warning = of.find((line) => line.err?.code === 'FST_ERR_REP_ALREADY_SENT');
    const text = 'Reply was already sent, did you forget to "return reply" in "/test/twice" (GET)?';
    expect(warning).toMatchObject({
      level: WARN,
      msg: text,
      err: { type: 'FastifyError', message: text },
    });
    expect(String(warning?.err?.stack)).toMatch(
      /^FastifyError: Reply was already sent, did you forget to "return reply" in "\/test\/twice" \(GET\)\?\n {4}at /,
    );
    expectNoneHolds(of, ['Text-of-the-reply']);

    // An answer while the headers are out: a plain message, logged before the write fails; the
    // error handler then cuts the connection, and Fastify writes no line that ends the request.
    const second = lines.length;
    await expect(
      fetch(`${address}/test/headers-out?${query}`).then((r) => r.text()),
    ).rejects.toThrow();
    const headersOut = await warnedFrom(second);
    expect(headersOut.find((line) => line.msg?.startsWith('Reply was already sent'))).toMatchObject(
      {
        level: WARN,
        msg: 'Reply was already sent, did you forget to "return reply" in the "/test/headers-out" (GET) route?',
      },
    );
    expectNoneHolds(headersOut, ['Text-of-the-reply']);
    for (const line of headersOut) {
      if (line.reqId !== undefined) {
        open.delete(line.reqId);
      }
    }
  });
});

describe("the logger's hook for a reply sent twice", () => {
  /** The arguments that the hook passes on to the log method. */
  const passed = (args: Parameters<FastifyLogFn>) => {
    const method = vi.fn<FastifyLogFn>();
    withoutQueryOfReplySentTwice.call(undefined, args, method);
    return method.mock.calls[0];
  };

  it('cuts the query from both forms, and passes every other call as it came', () => {
    const error = new errorCodes.FST_ERR_REP_ALREADY_SENT('/api/users?query=a"b" (GET', 'GET');
    // A stack that was read already holds the address: V8 writes it at its first read.
    expect(error.stack).toContain('?query=');
    const [first] = passed([{ err: error }]) ?? [];
    expect(first).toEqual({ err: error });
    expect(error.message).toBe(
      'Reply was already sent, did you forget to "return reply" in "/api/users" (GET)?',
    );
    expect(error.stack?.split('\n')[0]).toBe(`FastifyError: ${error.message}`);
    expect(
      passed([
        'Reply was already sent, did you forget to "return reply" in the "/a?code=c#f" (POST) route?',
      ]),
    ).toEqual([
      'Reply was already sent, did you forget to "return reply" in the "/a" (POST) route?',
    ]);
    const other = new Error('a failure in "/a?b" (GET)?');
    const others: Parameters<FastifyLogFn>[] = [
      ['a line with "/a?b"'],
      [{ err: other }, 'a failure'],
      [{ url: '/a?b' }],
      [null],
      [undefined, 'text'],
    ];
    for (const args of others) {
      expect(passed(args)).toEqual(args);
    }
    expect(other.message).toBe('a failure in "/a?b" (GET)?');
  });
});

describe('the serialiser of a request', () => {
  it('writes the fields it has, and nothing of the headers', () => {
    // As Fastify's request has them, with the headers, of which the serialiser reads none.
    const request = {
      method: 'GET',
      url: '/api/users?query=Text-of-the-search#fragment',
      host: 'web.test',
      ip: '203.0.113.10',
      socket: { remotePort: 40_000 },
      headers: { 'accept-version': 'Text-of-the-version', cookie: 'a=b' },
    };
    expect(loggedRequest(request)).toEqual({
      method: 'GET',
      url: '/api/users',
      host: 'web.test',
      remoteAddress: '203.0.113.10',
      remotePort: 40_000,
    });
    // Node's own request in a line of Fastify's has no host or address of the client.
    expect(loggedRequest({ method: 'GET', url: '/a?b', socket: null })).toEqual({
      method: 'GET',
      url: '/a',
    });
    expect(loggedRequest({})).toEqual({});
  });
});
