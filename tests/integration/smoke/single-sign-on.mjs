// The ways to sign in, the external identities, and single sign-on through the smoke stack's mock
// provider (`oidc-mock`, the compose file) beside the local login with mail (iteration 20b, worksets
// O1 and O3; ADR-0016).

import {
  SMOKE_MAIL_DOMAIN,
  SMOKE_OIDC_ISSUER,
  SMOKE_OIDC_NAME,
  smokeRoleEmail,
} from '../../../scripts/lib/app-api-secrets.mjs';
import { assert, withCleanUp } from '../../../scripts/lib/smoke-runner.mjs';
import { JSON_HEADERS } from './clients.mjs';

/** @typedef {import('./context.mjs').SmokeContext} SmokeContext */

/**
 * `POST /api/users/:userId/identities` as the admin: the response and its JSON.
 * @param {SmokeContext} context
 * @param {string} userId
 * @param {{ issuer: string, subject: string }} body
 */
async function postIdentity({ clients: { admin }, appApiUrl, writeBudgetMs }, userId, body) {
  const response = await admin.fetch(`${appApiUrl}/api/users/${userId}/identities`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(writeBudgetMs),
  });
  return { response, json: /** @type {any} */ (await response.json()) };
}

/**
 * `DELETE /api/users/:userId/identities/:index` as the admin. A delete carries no body, so no
 * content type: with one, an empty body is refused.
 * @param {SmokeContext} context
 * @param {string} userId
 * @param {number} index
 */
function deleteIdentity({ clients: { admin }, appApiUrl, writeBudgetMs }, userId, index) {
  return admin.fetch(`${appApiUrl}/api/users/${userId}/identities/${index}`, {
    method: 'DELETE',
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(writeBudgetMs),
  });
}

/**
 * Links an identity of the mock provider to a user, as the admin, and answers how to unlink it. The
 * unlink signs a role user of the suite in again, also when it fails or gives no answer, as it may
 * have ended the sessions all the same; only one that found no identity (404) ended none.
 * @param {SmokeContext} context
 * @param {string} userId
 * @param {string} subject
 */
export async function linkIdentity(context, userId, subject) {
  const { response, json: identity } = await postIdentity(context, userId, {
    issuer: SMOKE_OIDC_ISSUER,
    subject,
  });
  assert(
    response.status === 201,
    `the link answered HTTP ${response.status}: ${identity.code ?? ''}`,
  );
  return {
    identity,
    unlink: () => {
      /** @type {number | undefined} */
      let status;
      return withCleanUp(
        async () => {
          const response = await deleteIdentity(context, userId, identity.index);
          status = response.status;
          return response;
        },
        async () => {
          if (status !== 404) {
            await context.roles.signUserInAgain(userId);
          }
        },
      );
    },
  };
}

// Single sign-on through the smoke stack's mock provider (iteration 20b, workset O3). The browser
// is played by fetch without following redirects: the start through the web (localhost), the
// mock's authorization endpoint at the issuer (127.0.0.1, so that the callback is cross-site as it
// is in life, and the SameSite=Lax state cookie must travel), and the callback through the web
// with that cookie. No call carries the admin's session: the start, the call to the mock, and a
// callback sent without its cookie are made as nobody, and the others with the browser's cookies.
const OIDC_COOKIE = 'webarchi_session_smoke_oidc';
/** The cookie of a session in the smoke stack. */
export const SESSION_COOKIE = 'webarchi_session_smoke';

/**
 * The cookies a response sets, by name, as the browser would keep them.
 * @param {Response} response
 */
function cookiesOf(response) {
  const cookies = new Map();
  for (const header of response.headers.getSetCookie()) {
    const [pair = ''] = header.split(';');
    const separator = pair.indexOf('=');
    cookies.set(pair.slice(0, separator).trim(), pair.slice(separator + 1).trim());
  }
  return cookies;
}

/**
 * A sign-in through the provider as the browser does it: the start (303 to the mock with the
 * state cookie), the mock's authorization as `subject` with `claims` (302 back to the callback),
 * and the callback with the cookie (303), whose answer says where the browser lands (`landed`) and
 * may set the session cookie (`session`). `tamper` changes the callback's query, and
 * `withoutCookie` sends the callback bare, for the refusals.
 * @param {SmokeContext} context
 * @param {{ subject: string, claims?: Record<string, string>, returnTo?: string,
 *   tamper?: (query: URLSearchParams) => void, withoutCookie?: boolean }} signIn
 */
export async function signInThroughProvider(context, signIn) {
  const { webUrl, readBudgetMs, writeBudgetMs, withCookie } = context;
  const { anonymous } = context.clients;
  const { subject, claims = {}, returnTo, tamper, withoutCookie = false } = signIn;
  const startUrl = new URL(`${webUrl}/api/session/oidc/start`);
  if (returnTo !== undefined) {
    startUrl.searchParams.set('return', returnTo);
  }
  const start = await anonymous.fetch(startUrl, {
    redirect: 'manual',
    signal: AbortSignal.timeout(readBudgetMs),
  });
  assert(start.status === 303, `the start answered HTTP ${start.status}`);
  const stateCookie = cookiesOf(start).get(OIDC_COOKIE);
  assert(stateCookie !== undefined, 'the start set no state cookie');
  const authorize = new URL(start.headers.get('location') ?? '');
  assert(
    authorize.origin === SMOKE_OIDC_ISSUER && authorize.pathname === '/authorize',
    `the start sends the browser to ${authorize.href}`,
  );
  authorize.searchParams.set('sub', subject);
  for (const [key, value] of Object.entries(claims)) {
    authorize.searchParams.set(key, value);
  }
  const asserted = await anonymous.fetch(authorize, {
    redirect: 'manual',
    signal: AbortSignal.timeout(readBudgetMs),
  });
  assert(asserted.status === 302, `the mock answered HTTP ${asserted.status}`);
  const callback = new URL(asserted.headers.get('location') ?? '');
  assert(
    callback.href.startsWith(`${webUrl}/api/session/oidc/callback?`),
    `the mock sends the browser to ${callback.href}`,
  );
  tamper?.(callback.searchParams);
  const browser = withoutCookie
    ? anonymous
    : withCookie('the browser that comes back', `${OIDC_COOKIE}=${stateCookie}`);
  const back = await browser.fetch(callback, {
    redirect: 'manual',
    headers: { accept: 'text/html' },
    signal: AbortSignal.timeout(writeBudgetMs),
  });
  assert(back.status === 303, `the callback answered HTTP ${back.status}`);
  return {
    landed: back.headers.get('location') ?? '',
    session: cookiesOf(back).get(SESSION_COOKIE),
  };
}

/**
 * The session a cookie holds, read as the web's page reads it.
 * @param {SmokeContext} context
 * @param {string} cookie
 */
async function sessionOf({ webUrl, readBudgetMs, withCookie }, cookie) {
  const browser = withCookie('the browser signed in', `${SESSION_COOKIE}=${cookie}`);
  const response = await browser.fetch(`${webUrl}/api/session`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(readBudgetMs),
  });
  return { response, json: /** @type {any} */ (await response.json()) };
}

/**
 * The steps of the ways to sign in and of single sign-on.
 * @param {SmokeContext} context
 */
export async function singleSignOnSteps(context) {
  const { step, appApiUrl, webUrl, readBudgetMs, writeBudgetMs, withToken } = context;
  const { anonymous, admin, reader, editor } = context.clients;

  await step(
    'app-api tells anyone the ways to sign in: the password, the code, and the mock provider',
    async () => {
      const { response, json } = await anonymous.getJson(`${appApiUrl}/api/session/methods`);
      assert(response.status === 200, `the methods answered HTTP ${response.status}`);
      assert(
        json.password === true && json.code === true,
        `the local login is off: ${JSON.stringify(json)}`,
      );
      assert(
        json.provider?.name === SMOKE_OIDC_NAME,
        `the provider is ${JSON.stringify(json.provider)}`,
      );
      assert(json.breakGlass === false, 'the break-glass is on while the local login is');
      return `password, code, ${json.provider.name}`;
    },
  );

  await step(
    'the admin links an external identity to the reader, which no other user can take, and unlinks it',
    async () => {
      const [readerId, editorId] = [reader.id, editor.id];
      const subject = `smoke-reader-${Date.now()}`;
      // The configured provider's issuer: any other is refused (400 UnknownIssuer, below).
      const { identity, unlink } = await linkIdentity(context, readerId, subject);
      assert(
        identity.issuer === SMOKE_OIDC_ISSUER && identity.subject === subject,
        'the identity differs',
      );
      const taken = await postIdentity(context, editorId, { issuer: SMOKE_OIDC_ISSUER, subject });
      assert(
        taken.response.status === 409 && taken.json.code === 'IdentityTaken',
        `a second user took the identity: HTTP ${taken.response.status} ${taken.json.code ?? ''}`,
      );
      const { json: listed } = await admin.getJson(`${appApiUrl}/api/users/${readerId}/identities`);
      assert(
        listed.items.some(
          (/** @type {any} */ each) => each.index === identity.index && each.subject === subject,
        ),
        'the identity is not listed',
      );
      const unlinked = await unlink();
      assert(unlinked.status === 204, `the unlink answered HTTP ${unlinked.status}`);
      const again = await unlink();
      assert(again.status === 404, `a second unlink answered HTTP ${again.status}`);
      const other = await postIdentity(context, readerId, {
        issuer: 'https://issuer.webarchi-smoke.test',
        subject,
      });
      assert(
        other.response.status === 400 && other.json.code === 'UnknownIssuer',
        `another issuer than the provider's: HTTP ${other.response.status} ${other.json.code ?? ''}`,
      );
      return `identity ${identity.index} of the reader; another issuer refused`;
    },
  );

  await step(
    'the reader signs in through the mock provider, cross-site, and lands on the route it asked for',
    async () => {
      const readerId = reader.id;
      const subject = `smoke-sso-reader-${Date.now().toString(36)}`;
      const { identity, unlink } = await linkIdentity(context, readerId, subject);
      return withCleanUp(
        async () => {
          const { landed, session } = await signInThroughProvider(context, {
            subject,
            claims: { email: smokeRoleEmail('smoke-reader') },
            returnTo: '#/models',
          });
          assert(landed === `${webUrl}/#/models`, `the browser lands on ${landed}`);
          assert(session !== undefined, 'the callback set no session cookie');
          const me = await sessionOf(context, session);
          assert(
            me.response.status === 200 && me.json.user?.id === readerId,
            `the session is ${me.json.user?.email ?? `HTTP ${me.response.status}`}`,
          );
          // The unlink ends the session that began through the identity, at once (#327); the
          // reader's password still signs in (`signUserInAgain`).
          const before = reader.token;
          const unlinked = await unlink();
          assert(unlinked.status === 204, `the unlink answered HTTP ${unlinked.status}`);
          const ended = await sessionOf(context, session);
          assert(
            ended.response.status === 401 && ended.json.code === 'Unauthenticated',
            `after the unlink the session answered HTTP ${ended.response.status} ${ended.json.code ?? ''}`,
          );
          const earlier = await withToken('the reader of before the unlink', before).fetch(
            `${appApiUrl}/api/session`,
            {
              headers: { accept: 'application/json' },
              signal: AbortSignal.timeout(readBudgetMs),
            },
          );
          assert(
            earlier.status === 401 && reader.token !== before,
            `the reader's token of before the unlink answered HTTP ${earlier.status}`,
          );
          return `identity ${identity.index} of the reader; the session is the reader's, and ends at the unlink`;
        },
        async () => {
          // Again after a failure above; a second unlink finds nothing (404) and changes nothing.
          const { status } = await unlink();
          assert(status === 204 || status === 404, `the unlink answered HTTP ${status}`);
        },
      );
    },
  );

  await step(
    'an identity no user holds is kept for the admin, who links it to the editor, who then signs in through it',
    async () => {
      const editorId = editor.id;
      const subject = `smoke-sso-new-${Date.now().toString(36)}`;
      const email = `${subject}@${SMOKE_MAIL_DOMAIN}`;
      const first = await signInThroughProvider(context, {
        subject,
        claims: { email, name: 'Smoke newcomer', email_verified: 'true' },
      });
      assert(
        first.landed === `${webUrl}/#/?sso=unlinked` && first.session === undefined,
        `the first sign-in landed on ${first.landed}${first.session === undefined ? '' : ' with a session'}`,
      );
      const attempts = () => admin.getJson(`${appApiUrl}/api/session/oidc/attempts`);
      const { json: kept } = await attempts();
      const attempt = kept.items.find((/** @type {any} */ each) => each.subject === subject);
      assert(
        attempt !== undefined &&
          attempt.issuer === SMOKE_OIDC_ISSUER &&
          attempt.email === email &&
          attempt.emailVerified === true &&
          attempt.name === 'Smoke newcomer',
        `the attempt is ${JSON.stringify(attempt)}`,
      );
      const { unlink } = await linkIdentity(context, editorId, subject);
      return withCleanUp(
        async () => {
          const { json: after } = await attempts();
          assert(
            !after.items.some((/** @type {any} */ each) => each.subject === subject),
            'the attempt is still listed after the link',
          );
          const second = await signInThroughProvider(context, { subject, claims: { email } });
          assert(
            second.landed === `${webUrl}/#/` && second.session !== undefined,
            `the second sign-in landed on ${second.landed}`,
          );
          const me = await sessionOf(context, second.session);
          assert(
            me.json.user?.id === editorId,
            `the session is ${me.json.user?.email ?? `HTTP ${me.response.status}`}`,
          );
          return 'kept (?sso=unlinked), listed with its address, linked, signed in as the editor';
        },
        async () => {
          const { status } = await unlink();
          assert(status === 204, `the unlink answered HTTP ${status}`);
        },
      );
    },
  );

  await step(
    'a wrong state, a wrong nonce, and a callback without its cookie return to the sign-in screen with ?sso=failed',
    async () => {
      const readerId = reader.id;
      const subject = `smoke-sso-refused-${Date.now().toString(36)}`;
      const { unlink } = await linkIdentity(context, readerId, subject);
      return withCleanUp(
        async () => {
          const failed = `${webUrl}/#/?sso=failed`;
          /** @type {[string, Omit<Parameters<typeof signInThroughProvider>[1], 'subject'>][]} */
          const refusals = [
            ['a wrong state', { tamper: (query) => query.set('state', 'another') }],
            ['a wrong nonce', { claims: { nonce_override: 'another' } }],
            ['no cookie', { withoutCookie: true }],
          ];
          for (const [name, options] of refusals) {
            const { landed, session } = await signInThroughProvider(context, {
              subject,
              ...options,
            });
            assert(
              landed === failed && session === undefined,
              `${name} landed on ${landed}${session === undefined ? '' : ' with a session'}`,
            );
          }
          // The identity itself is fine: the flow untouched signs the reader in.
          const { landed, session } = await signInThroughProvider(context, { subject });
          assert(
            landed === `${webUrl}/#/` && session !== undefined,
            `the flow untouched landed on ${landed}`,
          );
          return refusals.map(([name]) => name).join(', ');
        },
        async () => {
          const { status } = await unlink();
          assert(status === 204, `the unlink answered HTTP ${status}`);
        },
      );
    },
  );

  await step(
    'a disabled user is refused by the sign-in through the provider with ?sso=disabled',
    async () => {
      const stamp = Date.now().toString(36);
      const email = `smoke-sso-disabled-${stamp}@${SMOKE_MAIL_DOMAIN}`;
      const subject = `smoke-sso-disabled-${stamp}`;
      const created = await admin.fetch(`${appApiUrl}/api/users`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          email,
          displayName: 'Smoke disabled',
          level: 'user',
          password: 'a smoke password for the disabled',
          mustChangePassword: false,
        }),
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      const createdJson = /** @type {any} */ (await created.json());
      assert(
        created.status === 201,
        `the create of the user answered HTTP ${created.status}: ${createdJson.code ?? ''}`,
      );
      const base = `${appApiUrl}/api/users/${createdJson.user.id}`;
      return withCleanUp(
        async () => {
          await linkIdentity(context, createdJson.user.id, subject);
          const disabled = await admin.fetch(base, {
            method: 'PATCH',
            headers: JSON_HEADERS,
            body: JSON.stringify({ enabled: false }),
            signal: AbortSignal.timeout(writeBudgetMs),
          });
          const disabledJson = /** @type {any} */ (await disabled.json());
          assert(
            disabled.status === 200 && disabledJson.enabled === false,
            `the disable answered HTTP ${disabled.status}: ${disabledJson.code ?? ''}`,
          );
          const { landed, session } = await signInThroughProvider(context, {
            subject,
            claims: { email },
          });
          assert(
            landed === `${webUrl}/#/?sso=disabled` && session === undefined,
            `the disabled user landed on ${landed}${session === undefined ? '' : ' with a session'}`,
          );
          return `${email}: ?sso=disabled`;
        },
        async () => {
          // The tombstone (204): the identity goes with the user.
          const deleted = await admin.fetch(base, {
            method: 'DELETE',
            headers: { accept: 'application/json' },
            signal: AbortSignal.timeout(writeBudgetMs),
          });
          assert(deleted.status === 204, `the delete of the user answered HTTP ${deleted.status}`);
        },
      );
    },
  );
}
