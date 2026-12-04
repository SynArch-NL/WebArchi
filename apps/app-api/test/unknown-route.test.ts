// A request for which no route exists, in the app with end users (ADR-0016, #295, #298): the hook
// that authenticates answers it with the not-found handler's 404 NotFound in the error shape, to
// every caller, anonymous or signed in, whatever its token, before its body, and logs no error;
// the web's editing takes its code for a refusal. A route that exists without a declaration still fails closed (500
// UndeclaredRoute, logged). Over HealthyData in memory.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { REFUSAL_CODES } from '@webarchi/editing';
import type { InjectOptions, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { bootstrapAccess } from '../src/access/bootstrap.ts';
import { SESSION_HEADER } from '../src/access/authentication.ts';
import { SESSION_REISSUE_AFTER_SECONDS } from '../src/access/session-token.ts';
import { SYSTEM_ACTOR, operationsApp, type OperationsApp } from './operations-app.ts';

const PASSWORD = 'a password of twelve or more';
const ADMIN_EMAIL = 'admin@example.org';
const BOUND_EMAIL = 'bound@example.org';

let built: OperationsApp | undefined;
/**
 * The clock of the tokens: moved past a day once every caller has signed in, so that every token
 * is due for a reissue and a request that reissued one would show it.
 */
let clock = 1_800_000_000;
let dir: string;
let adminToken = '';
let boundToken = '';
/** What the requests logged as an error, by the request's own logger. */
const errors: unknown[][] = [];
const silentLog = { info: () => undefined, warn: () => undefined, error: () => undefined };

function appOf(): OperationsApp & { access: NonNullable<OperationsApp['access']> } {
  if (built?.access === undefined) {
    throw new Error('the app was not built');
  }
  return built as OperationsApp & { access: NonNullable<OperationsApp['access']> };
}

async function signIn(email: string): Promise<string> {
  const response = await appOf().app.inject({
    method: 'POST',
    url: '/api/session',
    payload: { email, password: PASSWORD, bearer: true },
  });
  expect(response.statusCode, `the sign-in of ${email}`).toBe(200);
  return response.json<{ token: string }>().token;
}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

/** The callers: by their headers, for one request. */
const CALLERS = {
  anonymous: () => ({}),
  'signed in': () => ({ authorization: `Bearer ${adminToken}` }),
  'with a token that is not valid': () => ({ authorization: 'Bearer not-a-token' }),
  'bound to a password change': () => ({ authorization: `Bearer ${boundToken}` }),
  // A mutation with the session cookie from another origin is refused on a route (CrossOrigin).
  'with the cookie from another origin': () => ({
    cookie: `${appOf().access.cookieName}=${adminToken}`,
    host: 'web.example',
    origin: 'https://other.example',
  }),
} as const satisfies Readonly<Record<string, () => Record<string, string>>>;

/** The requests for which no route exists, under `/api` and outside it, and by another method. */
const UNKNOWN: readonly (readonly [Method, string])[] = [
  ['GET', '/api/no-such-route'],
  ['POST', '/api/no-such-route'],
  ['GET', '/api/models/m1/nope'],
  ['GET', '/nothing'],
  ['POST', '/nothing'],
  // Routes that exist, with another method: GET and DELETE of a model, GET of the health.
  ['PUT', '/api/models/m1'],
  ['POST', '/api/health'],
];

async function call(
  method: Method,
  url: string,
  headers: Record<string, string>,
  payload?: Record<string, unknown>,
): Promise<LightMyRequestResponse> {
  const options: InjectOptions = { method, url, headers };
  if (payload !== undefined) {
    options.payload = payload;
  }
  return appOf().app.inject(options);
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'webarchi-unknown-route-'));
  writeFileSync(join(dir, 'admin-password'), `${PASSWORD}\n`);
  built = await operationsApp([], { access: { nowSeconds: () => clock } });
  const { app, access } = appOf();
  // Every error that a request logs, whatever the level the app logs at (the test app's is silent):
  // each request's logger is a child of the app's, so the children are made to collect. A hook
  // added here would run after the one that answers an unknown route, and Fastify skips the hooks
  // after a reply is sent; a factory of children set now would reach the routes registered later
  // only.
  const childOf = app.log.child.bind(app.log);
  app.log.child = (bindings, options) => {
    const child = childOf(bindings, options);
    child.error = (...args: unknown[]) => {
      errors.push(args);
    };
    return child;
  };
  // A route outside /api, which the app does not refuse to register without a declaration.
  app.get('/undeclared', () => ({ reached: true }));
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
  const admin = await access.store.userByEmail(ADMIN_EMAIL);
  const credential = admin === undefined ? undefined : await access.store.credentialOf(admin);
  if (admin === undefined || credential === undefined) {
    throw new Error('the first admin was not created');
  }
  await access.store.createUser(
    {
      email: BOUND_EMAIL,
      emailVerified: true,
      displayName: 'Bound',
      level: 'user',
      passwordHash: credential.passwordHash,
      mustChangePassword: true,
    },
    admin.iri,
  );
  boundToken = await signIn(BOUND_EMAIL);
  clock += SESSION_REISSUE_AFTER_SECONDS + 1;
}, 120_000);

afterAll(async () => {
  await built?.app.close();
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  errors.length = 0;
});

describe('a request for which no route exists', () => {
  for (const [caller, headersOf] of Object.entries(CALLERS)) {
    it(`answers 404 NotFound in the error shape to a caller ${caller}, and logs no error`, async () => {
      for (const [method, url] of UNKNOWN) {
        const payload = method === 'GET' ? undefined : { name: 'anything' };
        const response = await call(method, url, headersOf(), payload);
        const what = `${method} ${url}`;
        expect(response.statusCode, what).toBe(404);
        expect(response.json(), what).toEqual({
          statusCode: 404,
          code: 'NotFound',
          message: `No route ${method} ${url}`,
          method,
          path: url,
          timestamp: expect.any(String) as unknown,
        });
        // Nothing of a session: no cookie set or cleared, no token reissued, no challenge.
        expect(response.headers['set-cookie'], what).toBeUndefined();
        expect(response.headers[SESSION_HEADER], what).toBeUndefined();
        expect(response.headers['www-authenticate'], what).toBeUndefined();
      }
      expect(errors).toEqual([]);
    }, 60_000);
  }

  it("answers with a code that the web's editing takes for a refusal: nothing was carried out", async () => {
    const response = await call('POST', '/api/models/m1/nope', CALLERS['signed in'](), {});
    expect(REFUSAL_CODES.has(response.json<{ code: string }>().code)).toBe(true);
  });

  it('leaves the routes that exist to their declarations, as before', async () => {
    // Without a session, a route that is not public is refused, and a public one is not.
    const anonymous = await call('GET', '/api/models', {});
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.json()).toMatchObject({ code: 'Unauthenticated' });
    expect((await call('GET', '/api/health', {})).statusCode).not.toBe(401);
    // The same callers on a route that exists: the signed-in one is served, the others refused.
    expect((await call('GET', '/api/models', CALLERS['signed in']())).statusCode).toBe(200);
    // Its token is a day old, so a mutation reissues it: the reissue that the answers for an
    // unknown route do not carry is one that could have come.
    const created = await call('POST', '/api/models', CALLERS['signed in'](), { name: 'Reissued' });
    expect(created.statusCode).toBe(201);
    expect(created.headers[SESSION_HEADER]).toMatch(/^v1\./);
    expect(created.headers[SESSION_HEADER]).not.toBe(adminToken);
    const invalid = await call('GET', '/api/models', CALLERS['with a token that is not valid']());
    expect(invalid.statusCode).toBe(401);
    const bound = await call('GET', '/api/models', CALLERS['bound to a password change']());
    expect(bound.statusCode).toBe(403);
    expect(bound.json()).toMatchObject({ code: 'PasswordChangeRequired' });
    const foreign = await call(
      'POST',
      '/api/models',
      CALLERS['with the cookie from another origin'](),
      {},
    );
    expect(foreign.statusCode).toBe(403);
    expect(foreign.json()).toMatchObject({ code: 'CrossOrigin' });
    expect(errors).toEqual([]);
  }, 60_000);

  it('is not a route without a declaration, which still fails closed and is logged', async () => {
    const anonymous = await call('GET', '/undeclared', {});
    expect(anonymous.statusCode).toBe(401);
    const signedIn = await call('GET', '/undeclared', CALLERS['signed in']());
    expect(signedIn.statusCode).toBe(500);
    expect(signedIn.json()).toMatchObject({ statusCode: 500, code: 'UndeclaredRoute' });
    expect(signedIn.body).not.toContain('reached');
    expect(errors).toHaveLength(1);
    // The one line of every answer from 500 up (#308), which names the route in its error.
    expect(errors[0]).toEqual([
      {
        code: 'UndeclaredRoute',
        statusCode: 500,
        err: new Error('The route GET /undeclared declares no access requirement'),
      },
      'request failed',
    ]);
  }, 60_000);
});
