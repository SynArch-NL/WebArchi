// The sessions of the app-api (ADR-0016, iteration 20 workset 4a): the smoke stack's first admin
// signs in by the bearer form; the actor of a change in the model and in Trilibre's audit line; the
// refusals; and signing out everywhere.

import { request as httpRequest } from 'node:http';

import { SMOKE_ADMIN_EMAIL, SMOKE_ADMIN_PASSWORD } from '../../../scripts/lib/app-api-secrets.mjs';
import {
  parseAuditLines,
  readHealthyDataLog,
} from '../../../scripts/lib/healthydata-certificates.mjs';
import { assert, withCleanUp } from '../../../scripts/lib/smoke-runner.mjs';
import { JSON_HEADERS } from './clients.mjs';

/**
 * The status and the `Connection` header of the answer to a POST of JSON to the app-api, over plain
 * HTTP as it listens, that announces `length` bytes and sends 14 of them, without a credential: it
 * rejects when no answer comes within the read budget, as when the app-api waits for the rest. The
 * rest is never sent. No client makes this call, as `fetch` sends the whole body.
 * @param {string} url
 * @param {number} length
 * @param {number} readBudgetMs
 * @returns {Promise<{ status: number | undefined, connection: string | undefined }>}
 */
function answerBeforeBody(url, length, readBudgetMs) {
  return new Promise((resolve, reject) => {
    const request = httpRequest(new URL(url), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': String(length),
        accept: 'application/json',
      },
      timeout: readBudgetMs,
    });
    request.on('response', (response) => {
      response.resume();
      resolve({ status: response.statusCode, connection: response.headers.connection });
      request.destroy();
    });
    request.on('timeout', () => {
      request.destroy(new Error(`no answer within ${readBudgetMs} ms before the body came`));
    });
    request.on('error', reject);
    request.write('{"operation": ');
  });
}

/**
 * The steps of the sessions.
 * @param {import('./context.mjs').SmokeContext} context
 */
export async function sessionSteps({
  step,
  appApiUrl,
  webUrl,
  readBudgetMs,
  writeBudgetMs,
  clientCertificatesApply,
  clients: { anonymous, admin },
  roles,
  shared,
  withToken,
  withCookie,
}) {
  await step("app-api signs in the smoke stack's first admin by the bearer form", async () => {
    // The first admin is created after the app-api listens, retried every 30 s while HealthyData
    // is not ready yet; the suite waits for it a little.
    const deadline = Date.now() + 90_000;
    let login;
    for (;;) {
      login = await anonymous.postJson(`${appApiUrl}/api/session`, {
        email: SMOKE_ADMIN_EMAIL,
        password: SMOKE_ADMIN_PASSWORD,
        bearer: true,
      });
      if (login.response.status === 503 && login.json.code === 'NoUsers' && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 5_000));
        continue;
      }
      break;
    }
    const { response, json } = login;
    assert(
      response.status === 200,
      `the login answered HTTP ${response.status}: ${json.code ?? ''}`,
    );
    assert(
      typeof json.token === 'string' && json.token.startsWith('v1.'),
      'the login gave no bearer token',
    );
    assert(response.headers.get('set-cookie') === null, 'the bearer login set a cookie');
    assert(
      json.user.email === SMOKE_ADMIN_EMAIL &&
        json.user.emailVerified === true &&
        json.user.level === 'admin',
      `the session is ${json.user.email} (${json.user.level}, verified: ${json.user.emailVerified})`,
    );
    assert(
      json.user.mustChangePassword === false,
      'the smoke admin must change its password (WEBARCHI_BOOTSTRAP_ADMIN_MUST_CHANGE)',
    );
    assert(/\/user\/[0-9a-f-]{36}$/.test(json.user.iri), `the user's IRI is ${json.user.iri}`);
    const { json: read } = await withToken('the admin of this step', json.token).getJson(
      `${appApiUrl}/api/session`,
    );
    assert(read.user.id === json.user.id, 'GET /api/session names another user');
    shared.give('firstAdmin', { token: json.token, user: json.user });
    return `${json.user.email} (${json.user.level}) until ${json.expiresAt}`;
  });

  await step(
    'app-api attributes a change to the signed-in user, and refuses a create without a session',
    async () => {
      const { token, user } = shared.need('firstAdmin');
      const signedIn = withToken('the admin that signed in', token);
      const stepStarted = Date.now();
      const refused = await anonymous.fetch(`${appApiUrl}/api/models`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ name: 'Smoke model without a session' }),
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      const refusal = /** @type {any} */ (await refused.json());
      assert(
        refused.status === 401 && refusal.code === 'Unauthenticated',
        `a create without a session answered HTTP ${refused.status} ${refusal.code ?? ''}`,
      );
      const response = await signedIn.fetch(`${appApiUrl}/api/models`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ name: 'Smoke model of the admin' }),
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      const created = /** @type {any} */ (await response.json());
      assert(
        response.status === 201,
        `the create answered HTTP ${response.status}: ${created.code ?? ''}`,
      );
      return withCleanUp(
        async () => {
          // A new model carries its creator as provenance; the last change comes with the first edit.
          const { json: model } = await signedIn.getJson(`${appApiUrl}/api/models/${created.id}`);
          const renamed = await signedIn.fetch(`${appApiUrl}/api/models/${created.id}/operations`, {
            method: 'POST',
            headers: JSON_HEADERS,
            body: JSON.stringify({
              operation: {
                type: 'rename',
                target: { kind: 'model' },
                name: 'Smoke model of the admin, renamed',
                expected: model.version,
              },
            }),
            signal: AbortSignal.timeout(writeBudgetMs),
          });
          const renamedJson = /** @type {any} */ (await renamed.json());
          assert(
            renamed.status === 200 && renamedJson.lastChange?.by === user.iri,
            `the rename answered HTTP ${renamed.status}; the model was last changed by ${renamedJson.lastChange?.by}, not by the admin`,
          );
          const applies = clientCertificatesApply();
          if (applies !== true) {
            return `the model names the actor; the audit log is not checked: ${applies}`;
          }
          const entries = parseAuditLines(readHealthyDataLog('test')).filter(
            (entry) =>
              entry.event === 'request' &&
              entry.client === 'webarchi-app-api' &&
              (entry.time === undefined || entry.time >= stepStarted - 1_000),
          );
          assert(
            entries.some((entry) => entry.onBehalfOf === user.iri),
            `no audit line of the app-api since this step names ${user.iri} as onBehalfOf`,
          );
          return 'the model and the audit log name the actor; the create without a session answered 401';
        },
        async () => {
          const deleted = await signedIn.fetch(`${appApiUrl}/api/models/${created.id}`, {
            method: 'DELETE',
            signal: AbortSignal.timeout(writeBudgetMs),
          });
          if (deleted.status !== 204) {
            console.warn(`warning: the delete of ${created.id} answered HTTP ${deleted.status}`);
          }
        },
      );
    },
  );

  await step(
    'app-api refuses a forged token, a request without a session (the health route and the OpenAPI document excepted), a wrong password, and a cross-origin cookie mutation',
    async () => {
      const forged = withToken('nobody, with a forged token', 'v1.Zm9yZ2Vk.Zm9yZ2Vk');
      for (const path of ['/api/session', '/api/models']) {
        const response = await forged.fetch(`${appApiUrl}${path}`, {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(readBudgetMs),
        });
        const json = /** @type {any} */ (await response.json());
        assert(
          response.status === 401 && json.code === 'Unauthenticated',
          `${path} with a forged token answered HTTP ${response.status} ${json.code ?? ''}`,
        );
        assert(
          (response.headers.get('www-authenticate') ?? '').startsWith('Bearer'),
          `${path} answered without WWW-Authenticate: Bearer`,
        );
      }
      for (const path of ['/api/session', '/api/models', '/api/metamodel']) {
        const response = await anonymous.fetch(`${appApiUrl}${path}`, {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(readBudgetMs),
        });
        assert(
          response.status === 401 &&
            (response.headers.get('www-authenticate') ?? '').startsWith('Bearer'),
          `${path} without a session answered HTTP ${response.status}`,
        );
      }
      for (const path of ['/api/health', '/api/docs/openapi.json']) {
        const response = await anonymous.fetch(`${appApiUrl}${path}`, {
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(readBudgetMs),
        });
        assert(
          response.status === 200,
          `the public ${path} without a session answered HTTP ${response.status}`,
        );
      }
      const wrong = await anonymous.postJson(`${appApiUrl}/api/session`, {
        email: SMOKE_ADMIN_EMAIL,
        password: 'not the password',
        bearer: true,
      });
      assert(
        wrong.response.status === 401 && wrong.json.code === 'InvalidCredentials',
        `a wrong password answered HTTP ${wrong.response.status} ${wrong.json.code ?? ''}`,
      );

      // The cookie through the web, as a browser carries it: a mutation from another origin is
      // refused; one from the web's own origin, port included, passes with nginx's forwarded host.
      const origin = new URL(webUrl).origin;
      const login = await anonymous.postJson(
        `${webUrl}/api/session`,
        { email: SMOKE_ADMIN_EMAIL, password: SMOKE_ADMIN_PASSWORD },
        { origin },
      );
      assert(
        login.response.status === 200,
        `the cookie login through the web answered HTTP ${login.response.status}: ${login.json?.code ?? ''}`,
      );
      assert(login.json.token === undefined, 'the cookie login answered a token in the body');
      const cookie = login.response.headers.get('set-cookie') ?? '';
      assert(cookie.startsWith('webarchi_session_smoke='), `the cookie is ${cookie.split('=')[0]}`);
      for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/api']) {
        assert(cookie.includes(attribute), `the cookie lacks ${attribute}: ${cookie}`);
      }
      const browser = withCookie('the browser signed in', cookie.split(';')[0] ?? '');
      const foreign = await browser.fetch(`${webUrl}/api/session`, {
        method: 'DELETE',
        headers: { accept: 'application/json', origin: 'https://evil.example' },
        signal: AbortSignal.timeout(readBudgetMs),
      });
      const foreignJson = /** @type {any} */ (await foreign.json());
      assert(
        foreign.status === 403 && foreignJson.code === 'CrossOrigin',
        `the logout from another origin answered HTTP ${foreign.status} ${foreignJson.code ?? ''}`,
      );
      // Neither an Origin nor Sec-Fetch-Site, as a client that is no browser sends the cookie, and
      // Sec-Fetch-Site of another site without an Origin: refused too, so the logout below is still
      // the session's (#323). `fetch` adds neither header by itself.
      /** @type {[string, Record<string, string>][]} */
      const others = [
        ['without an Origin and without Sec-Fetch-Site', {}],
        [
          'without an Origin and with Sec-Fetch-Site: cross-site',
          { 'sec-fetch-site': 'cross-site' },
        ],
        ['without an Origin and with Sec-Fetch-Site: same-site', { 'sec-fetch-site': 'same-site' }],
      ];
      for (const [what, headers] of others) {
        const bare = await browser.fetch(`${webUrl}/api/session`, {
          method: 'DELETE',
          headers: { accept: 'application/json', ...headers },
          signal: AbortSignal.timeout(readBudgetMs),
        });
        const bareJson = /** @type {any} */ (await bare.json());
        assert(
          bare.status === 403 && bareJson.code === 'CrossOrigin',
          `the logout ${what} answered HTTP ${bare.status} ${bareJson.code ?? ''}`,
        );
      }
      const own = await browser.fetch(`${webUrl}/api/session`, {
        method: 'DELETE',
        headers: { accept: 'application/json', origin },
        signal: AbortSignal.timeout(readBudgetMs),
      });
      assert(
        own.status === 204,
        `the logout from the web's own origin answered HTTP ${own.status}`,
      );
      const cleared = own.headers.get('set-cookie') ?? '';
      assert(
        cleared.startsWith('webarchi_session_smoke=') && /Max-Age=0|Expires=/.test(cleared),
        `the logout did not clear the cookie: ${cleared}`,
      );
      return 'forged: 401 twice; without a session: 401 three times, 200 twice; 401 InvalidCredentials; 403 CrossOrigin four times; 204';
    },
  );

  // The authentication needs only the headers and runs before the body is read (ADR-0016, #298): a
  // request without a session answers 401 whatever its body, before the body has even arrived, and
  // the app-api closes the connection rather than read and discard the rest.
  await step(
    'app-api refuses a request without a session before it reads the body, and the sign-in still validates its body',
    async () => {
      const url = `${appApiUrl}/api/models/smoke-no-model/operations`;
      /** @type {[string, string, string][]} */
      const unread = [
        ['broken JSON', 'application/json', '{"operation": '],
        ['a body of a type the route does not take', 'application/x-not-supported', 'x'],
      ];
      for (const [kind, type, body] of unread) {
        const response = await anonymous.fetch(url, {
          method: 'POST',
          headers: { 'content-type': type, accept: 'application/json' },
          body,
          signal: AbortSignal.timeout(readBudgetMs),
        });
        const json = /** @type {any} */ (await response.json());
        assert(
          response.status === 401 && json.code === 'Unauthenticated',
          `${kind} without a session answered HTTP ${response.status} ${json.code ?? ''}`,
        );
      }
      const announced = 24 * 1024 * 1024;
      const started = performance.now();
      const early = await answerBeforeBody(url, announced, readBudgetMs);
      const earlyMs = Math.round(performance.now() - started);
      assert(
        early.status === 401 && early.connection === 'close',
        `a body that had not arrived answered HTTP ${early.status} with connection ${early.connection}`,
      );
      const signIn = await anonymous.fetch(`${appApiUrl}/api/session`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: '{"email": ',
        signal: AbortSignal.timeout(readBudgetMs),
      });
      const signInJson = /** @type {any} */ (await signIn.json());
      assert(
        signIn.status === 400 && signInJson.code === 'InvalidRequest',
        `broken JSON to the sign-in answered HTTP ${signIn.status} ${signInJson.code ?? ''}`,
      );
      return `401 twice; 401 with connection close in ${earlyMs} ms for 24 MiB announced and 14 bytes sent; the sign-in 400`;
    },
  );

  await step(
    'app-api answers a request for which no route exists 404 NotFound, without a session and signed in',
    async () => {
      // Under /api and outside it, and a route's path with a method it does not have (#295). A body
      // that does not parse: the answer comes at the headers, before the body (#298), which would
      // otherwise answer 400.
      /** @type {[string, string][]} */
      const requests = [
        ['GET', '/api/no-such-route'],
        ['POST', '/api/no-such-route'],
        ['GET', '/no-such-route'],
        ['PUT', '/api/health'],
      ];
      // The signed-in calls send the admin's token, also outside /api. The token signs in.
      const own = await admin.fetch(`${appApiUrl}/api/session`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(readBudgetMs),
      });
      assert(
        own.status === 200,
        `GET /api/session with the admin's token answered HTTP ${own.status}`,
      );
      for (const [method, path] of requests) {
        for (const signedIn of [false, true]) {
          const response = await (signedIn ? admin : anonymous).fetch(`${appApiUrl}${path}`, {
            method,
            headers: method === 'GET' ? { accept: 'application/json' } : JSON_HEADERS,
            ...(method === 'GET' ? {} : { body: '{"broken' }),
            signal: AbortSignal.timeout(readBudgetMs),
          });
          const json = /** @type {any} */ (await response.json());
          assert(
            response.status === 404 && json.code === 'NotFound' && json.path === path,
            `${method} ${path} ${signedIn ? 'signed in' : 'without a session'} answered HTTP ${response.status} ${json.code ?? ''}`,
          );
        }
      }
      return `${requests.length * 2} answers 404 NotFound, half of them with the admin's token`;
    },
  );

  await step(
    'app-api ends every session of the user on request, after which the token is refused',
    async () => {
      const signedIn = withToken('the admin that signed in', shared.need('firstAdmin').token);
      return withCleanUp(
        async () => {
          const ended = await signedIn.fetch(`${appApiUrl}/api/session/end-all`, {
            method: 'POST',
            headers: { accept: 'application/json' },
            signal: AbortSignal.timeout(readBudgetMs),
          });
          assert(ended.status === 204, `end-all answered HTTP ${ended.status}`);
          const after = await signedIn.fetch(`${appApiUrl}/api/session`, {
            headers: { accept: 'application/json' },
            signal: AbortSignal.timeout(readBudgetMs),
          });
          assert(after.status === 401, `the ended token still answered HTTP ${after.status}`);
          return 'the credential version moved on; the suite signed in again';
        },
        async () => {
          // The suite's own session was the same user's, and may have ended whatever the call
          // answered: it signs in again for the steps that follow.
          shared.withdraw('firstAdmin');
          await roles.signInAgain('admin');
        },
      );
    },
  );
}
