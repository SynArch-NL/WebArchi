// The end users (ADR-0016, iteration 20 workset 5): the admin creates a user, who signs in, sees the
// directory without levels, is refused the admin routes, and creates a model of their own; the
// one-time codes by mail (ADR-0017); the admin disables the user, sets a generated password, deletes
// the user as a tombstone, and is refused to set the password of their own account (#561) and to
// delete it; the ways to sign in to an admin's own account; and two creates of one address at once.

import {
  SMOKE_ADMIN_EMAIL,
  SMOKE_ADMIN_PASSWORD,
  SMOKE_MAIL_DOMAIN,
  SMOKE_OIDC_ISSUER,
} from '../../../scripts/lib/app-api-secrets.mjs';
import { assert, withCleanUp } from '../../../scripts/lib/smoke-runner.mjs';
import { JSON_HEADERS } from './clients.mjs';
import { SESSION_COOKIE, linkIdentity, signInThroughProvider } from './single-sign-on.mjs';

/** @typedef {import('./context.mjs').SmokeContext} SmokeContext */

/**
 * The steps of the users: what the admin and the user do, and the codes by mail.
 * @param {SmokeContext} context
 */
export async function userSteps({
  step,
  appApiUrl,
  readBudgetMs,
  writeBudgetMs,
  clients: { anonymous, admin },
  mail,
  shared,
  signIn,
  withToken,
}) {
  await step(
    'app-api lets the admin create a user, who signs in, sees the directory without levels, and creates a model',
    async () => {
      const email = `smoke-user-${Date.now().toString(36)}@${SMOKE_MAIL_DOMAIN}`;
      const password = 'a smoke password for the user';
      const created = await admin.fetch(`${appApiUrl}/api/users`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          email,
          displayName: 'Smoke user',
          level: 'user',
          password,
          mustChangePassword: false,
        }),
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      const createdJson = /** @type {any} */ (await created.json());
      assert(
        created.status === 201 && createdJson.password === undefined,
        `the create of the user answered HTTP ${created.status}: ${createdJson.code ?? ''}`,
      );
      shared.give('user', { id: createdJson.user.id, email, password });
      // The first sign-in asks for the code mailed to the address, which verifies it (ADR-0017).
      const asked = await anonymous.postJson(`${appApiUrl}/api/session`, {
        email,
        password,
        bearer: true,
      });
      assert(
        asked.response.status === 403 && asked.json.code === 'EmailNotVerified',
        `the first sign-in of the user answered HTTP ${asked.response.status} ${asked.json.code ?? ''}`,
      );
      const login = await signIn(email, password);
      assert(
        login.response.status === 200 &&
          login.json.user.level === 'user' &&
          login.json.user.mustChangePassword === false,
        `the login of the user answered HTTP ${login.response.status}: ${login.json.code ?? ''}`,
      );
      const user = withToken('the user that the admin created', login.json.token);
      const { json: directory } = await user.getJson(`${appApiUrl}/api/users`);
      const listed = directory.items.find(
        (/** @type {any} */ item) => item.email === SMOKE_ADMIN_EMAIL,
      );
      assert(listed !== undefined, 'the directory does not name the admin by its address');
      assert(
        listed.level === undefined &&
          listed.enabled === undefined &&
          listed.emailVerified === undefined,
        'the directory shows a user more than the IDs, the names, and the address',
      );
      const forbidden = await user.fetch(`${appApiUrl}/api/users`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          email: `smoke-intruder@${SMOKE_MAIL_DOMAIN}`,
          displayName: 'x',
          level: 'admin',
        }),
        signal: AbortSignal.timeout(readBudgetMs),
      });
      const forbiddenJson = /** @type {any} */ (await forbidden.json());
      assert(
        forbidden.status === 403 && forbiddenJson.code === 'Forbidden',
        `a create of a user by a user answered HTTP ${forbidden.status} ${forbiddenJson.code ?? ''}`,
      );
      // Every signed-in user may create a model (decision 5.3); the change names the user.
      const model = await user.fetch(`${appApiUrl}/api/models`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ name: 'Smoke model of the user' }),
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      const modelJson = /** @type {any} */ (await model.json());
      assert(
        model.status === 201,
        `the create of a model by the user answered HTTP ${model.status}: ${modelJson.code ?? ''}`,
      );
      await withCleanUp(
        async () => {
          const { json: stored } = await user.getJson(`${appApiUrl}/api/models/${modelJson.id}`);
          assert(
            stored.access.role === 'owner' && stored.access.manage === true,
            `the user's model is theirs as ${JSON.stringify(stored.access)}`,
          );
          const renamed = await user.fetch(`${appApiUrl}/api/models/${modelJson.id}/operations`, {
            method: 'POST',
            headers: JSON_HEADERS,
            body: JSON.stringify({
              operation: {
                type: 'rename',
                target: { kind: 'model' },
                name: 'Smoke model of the user, renamed',
                expected: stored.version,
              },
            }),
            signal: AbortSignal.timeout(writeBudgetMs),
          });
          const renamedJson = /** @type {any} */ (await renamed.json());
          assert(
            renamed.status === 200 && renamedJson.lastChange?.by === login.json.user.iri,
            `the rename answered HTTP ${renamed.status}; the user's model was last changed by ${renamedJson.lastChange?.by}`,
          );
        },
        async () => {
          const deleted = await user.fetch(`${appApiUrl}/api/models/${modelJson.id}`, {
            method: 'DELETE',
            signal: AbortSignal.timeout(writeBudgetMs),
          });
          assert(
            deleted.status === 204,
            `the delete of the user's model answered HTTP ${deleted.status}`,
          );
        },
      );
      return `${email} created, verified at the first sign-in, refused as an admin, and owner of a change`;
    },
  );

  // The one-time code by mail (ADR-0017, iteration 20c): the request answers every address alike and
  // mails only a known one, the code signs in once, and a wrong code is refused as InvalidCode.
  await step(
    'app-api mails a one-time code to a known address only, answers every address alike, and signs in once with it',
    async () => {
      const user = shared.need('user');
      const post = (/** @type {string} */ path, /** @type {unknown} */ body) =>
        anonymous.postJson(`${appApiUrl}${path}`, body);
      const unknown = `smoke-nobody-${Date.now().toString(36)}@${SMOKE_MAIL_DOMAIN}`;
      // The code comes after the 202, so the mails the user already has are set aside first.
      const before = await mail.mark(user.email);
      const asked = Date.now();
      const toUnknown = await post('/api/session/code', { email: unknown });
      // The address in another case: the app-api finds the user by its lower-case form.
      const toUser = await post('/api/session/code', { email: user.email.toUpperCase() });
      assert(
        toUnknown.response.status === 202 && toUser.response.status === 202,
        `the code requests answered HTTP ${toUnknown.response.status} and ${toUser.response.status}`,
      );
      assert(
        JSON.stringify(toUnknown.json) === JSON.stringify(toUser.json),
        'the code requests for an unknown and a known address answered differently',
      );
      const code = await mail.codeFor({ to: user.email, after: asked, except: before });
      const strays = await mail.sentTo({ to: unknown, after: asked });
      assert(strays.length === 0, `${strays.length} mail(s) went to the unknown address`);

      const wrongCode = String((Number(code) + 1) % 100_000_000).padStart(8, '0');
      const wrong = await post('/api/session/code/verify', {
        email: user.email,
        code: wrongCode,
        bearer: true,
      });
      assert(
        wrong.response.status === 401 && wrong.json.code === 'InvalidCode',
        `a wrong code answered HTTP ${wrong.response.status} ${wrong.json.code ?? ''}`,
      );
      const signedIn = await post('/api/session/code/verify', {
        email: user.email,
        code: ` ${code} `,
        bearer: true,
      });
      assert(
        signedIn.response.status === 200 &&
          signedIn.json.user.id === user.id &&
          signedIn.json.user.emailVerified === true &&
          typeof signedIn.json.token === 'string',
        `the code sign-in answered HTTP ${signedIn.response.status} ${signedIn.json.code ?? ''}`,
      );
      const byCode = withToken('the user signed in by the code', signedIn.json.token);
      const session = await byCode.fetch(`${appApiUrl}/api/session`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(readBudgetMs),
      });
      assert(session.status === 200, `the code's session answered HTTP ${session.status}`);
      const again = await post('/api/session/code/verify', {
        email: user.email,
        code,
        bearer: true,
      });
      assert(
        again.response.status === 401 && again.json.code === 'InvalidCode',
        `the code's second use answered HTTP ${again.response.status} ${again.json.code ?? ''}`,
      );
      return '202 alike for an unknown and a known address, one mail, 401 InvalidCode for a wrong code, 200 once, 401 InvalidCode again';
    },
  );

  await step(
    "app-api answers one client's fourth code request for an address in fifteen minutes with 429, and mails nothing for an unknown one",
    async () => {
      const email = `smoke-many-codes-${Date.now().toString(36)}@${SMOKE_MAIL_DOMAIN}`;
      const asked = Date.now();
      const request = () =>
        anonymous.fetch(`${appApiUrl}/api/session/code`, {
          method: 'POST',
          headers: JSON_HEADERS,
          // The case differs per request: the limit counts the address, not its spelling.
          body: JSON.stringify({ email: email.toUpperCase() }),
          signal: AbortSignal.timeout(readBudgetMs),
        });
      for (let count = 1; count <= 3; count++) {
        const response = await request();
        assert(response.status === 202, `request ${count} answered HTTP ${response.status}`);
      }
      const fourth = await request();
      const fourthJson = /** @type {any} */ (await fourth.json());
      const retryAfter = Number(fourth.headers.get('retry-after'));
      assert(
        fourth.status === 429 && fourthJson.code === 'TooManyAttempts' && retryAfter >= 1,
        `the fourth request answered HTTP ${fourth.status} ${fourthJson.code ?? ''} (Retry-After ${fourth.headers.get('retry-after')})`,
      );
      const mails = await mail.sentTo({ to: email, after: asked });
      assert(mails.length === 0, `${mails.length} mail(s) went to the unknown address`);
      return `3 x 202, then 429 TooManyAttempts with Retry-After ${String(retryAfter)}; no mail`;
    },
  );

  await step(
    'app-api disables the user, sets a generated password, deletes the user as a tombstone, and keeps the admin',
    async () => {
      const user = shared.need('user');
      const base = `${appApiUrl}/api/users/${user.id}`;
      const login = (/** @type {string} */ password) =>
        anonymous.postJson(`${appApiUrl}/api/session`, {
          email: user.email,
          password,
          bearer: true,
        });
      const patch = async (/** @type {{ enabled: boolean }} */ body) => {
        const response = await admin.fetch(base, {
          method: 'PATCH',
          headers: JSON_HEADERS,
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(writeBudgetMs),
        });
        const json = /** @type {any} */ (await response.json());
        assert(
          response.status === 200,
          `the change ${JSON.stringify(body)} answered HTTP ${response.status}: ${json.code ?? ''}`,
        );
        return json;
      };
      assert((await patch({ enabled: false })).enabled === false, 'the user is not disabled');
      const refused = await login(user.password);
      assert(
        refused.response.status === 401 && refused.json.code === 'InvalidCredentials',
        `the login of the disabled user answered HTTP ${refused.response.status}`,
      );
      assert((await patch({ enabled: true })).enabled === true, 'the user is not enabled again');
      const reset = await admin.fetch(`${base}/password`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({}),
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      const resetJson = /** @type {any} */ (await reset.json());
      assert(
        reset.status === 200 && typeof resetJson.password === 'string',
        `the new password answered HTTP ${reset.status}: ${resetJson.code ?? ''}`,
      );
      const forced = await login(resetJson.password);
      assert(
        forced.response.status === 200 && forced.json.user.mustChangePassword === true,
        `the login with the generated password answered HTTP ${forced.response.status}`,
      );
      const beforeChange = withToken('the user who has to change it', forced.json.token);
      const blocked = await beforeChange.fetch(`${appApiUrl}/api/models`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(readBudgetMs),
      });
      const blockedJson = /** @type {any} */ (await blocked.json());
      assert(
        blocked.status === 403 && blockedJson.code === 'PasswordChangeRequired',
        `a read before the forced change answered HTTP ${blocked.status}`,
      );
      const deleted = await admin.fetch(base, {
        method: 'DELETE',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      assert(deleted.status === 204, `the delete of the user answered HTTP ${deleted.status}`);
      const afterDelete = await login(resetJson.password);
      assert(
        afterDelete.response.status === 401,
        `the login of the deleted user answered HTTP ${afterDelete.response.status}`,
      );
      const { json: tombstone } = await admin.getJson(base);
      assert(
        typeof tombstone.deletedAt === 'string' && tombstone.enabled === false,
        'the tombstone is not marked deleted',
      );
      const { json: hidden } = await admin.getJson(`${appApiUrl}/api/users`);
      assert(
        !hidden.items.some((/** @type {any} */ item) => item.id === user.id),
        'the directory still lists the deleted user',
      );
      const { json: shown } = await admin.getJson(`${appApiUrl}/api/users?includeDeleted=true`);
      assert(
        shown.items.some(
          (/** @type {any} */ item) => item.id === user.id && item.deletedAt !== undefined,
        ),
        'the directory does not show the tombstone on request',
      );
      const { json: me } = await admin.getJson(`${appApiUrl}/api/session`);
      // The password that the admin has, so that the suite and the GUI tests can still sign in when
      // the refusal is lost. A password that is set ends the admin's session all the same, so the
      // steps after this one that use it then fail too.
      const ownPassword = await admin.fetch(`${appApiUrl}/api/users/${me.user.id}/password`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ password: SMOKE_ADMIN_PASSWORD, mustChangePassword: false }),
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      const ownPasswordJson = /** @type {any} */ (await ownPassword.json());
      assert(
        ownPassword.status === 400 && ownPasswordJson.code === 'OwnAccount',
        `the password of the admin's own account answered HTTP ${ownPassword.status} ${ownPasswordJson.code ?? ''}`,
      );
      const own = await admin.fetch(`${appApiUrl}/api/users/${me.user.id}`, {
        method: 'DELETE',
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(readBudgetMs),
      });
      const ownJson = /** @type {any} */ (await own.json());
      assert(
        own.status === 400 && ownJson.code === 'OwnAccount',
        `the delete of the admin's own account answered HTTP ${own.status} ${ownJson.code ?? ''}`,
      );
      return 'disabled (401), enabled, a generated password with the forced change (403), deleted (401, the tombstone), OwnAccount for the own password and the own delete';
    },
  );
}

/**
 * The step of an admin's own account.
 * @param {SmokeContext} context
 */
export async function ownAccountStep(context) {
  const { step, appApiUrl, webUrl, writeBudgetMs, mail, signIn, withToken, withCookie } = context;
  const { anonymous, admin } = context.clients;

  // The confirmation of a change of a way to sign in to an admin's own account (ADR-0017), by an admin
  // of this step alone, as a new address of the suite's admin would lock the suite and the GUI tests
  // out: a first password that a session begun with a code sets, and none begun through the provider;
  // the refusals; and the sessions that a new address ends, but for the one that made it. A wrong
  // password is given twice, as the fifth ends every session of the user.
  await step(
    "app-api asks for the current password before an admin's own address changes or an identity is linked to it",
    async () => {
      const stamp = Date.now().toString(36);
      const email = `smoke-own-${stamp}@${SMOKE_MAIL_DOMAIN}`;
      const moved = `smoke-own-moved-${stamp}@${SMOKE_MAIL_DOMAIN}`;
      const password = 'a smoke password of their own';
      const created = await admin.fetch(`${appApiUrl}/api/users`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ email, displayName: 'Smoke admin of one step', level: 'admin' }),
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      const createdJson = /** @type {any} */ (await created.json());
      assert(
        created.status === 201,
        `the create of the admin answered HTTP ${created.status}: ${createdJson.code ?? ''}`,
      );
      const own = `${appApiUrl}/api/users/${createdJson.user.id}`;
      return withCleanUp(
        async () => {
          /** A call as this admin, whose token a new password and a new address replace. */
          let token = '';
          const call = async (
            /** @type {string} */ method,
            /** @type {string} */ url,
            /** @type {unknown} */ body = undefined,
          ) => {
            const response = await withToken('the admin of this step', token).fetch(url, {
              method,
              headers: body === undefined ? { accept: 'application/json' } : JSON_HEADERS,
              ...(body === undefined ? {} : { body: JSON.stringify(body) }),
              signal: AbortSignal.timeout(writeBudgetMs),
            });
            const text = await response.text();
            return {
              status: response.status,
              json: text === '' ? {} : JSON.parse(text),
              reissued: response.headers.get('x-webarchi-session'),
            };
          };
          /**
           * @param {string} what
           * @param {Awaited<ReturnType<typeof call>>} answer
           * @param {number} expected
           * @param {string} [code]
           */
          const answers = (what, { status, json }, expected, code) => {
            assert(
              status === expected && (code === undefined || json.code === code),
              `${what} answered HTTP ${status} ${json.code ?? ''}`,
            );
          };
          const move = (more = {}) => call('PATCH', own, { email: moved, ...more });
          const link = (more = {}) =>
            call('POST', `${own}/identities`, {
              issuer: SMOKE_OIDC_ISSUER,
              subject: `smoke-own-${stamp}`,
              ...more,
            });

          // Through the provider, by an identity that the suite's admin links: no first password.
          const subject = `smoke-own-provided-${stamp}`;
          const provided = await linkIdentity(context, createdJson.user.id, subject);
          const { session } = await signInThroughProvider(context, { subject, claims: { email } });
          assert(session !== undefined, 'the sign-in through the provider set no session cookie');
          const browser = withCookie('the browser signed in', `${SESSION_COOKIE}=${session}`);
          const through = await browser.postJson(
            `${webUrl}/api/session/password`,
            { newPassword: password },
            { origin: new URL(webUrl).origin },
          );
          assert(
            through.response.status === 403 && through.json.code === 'PasswordNotSet',
            `a first password through the provider answered HTTP ${through.response.status} ${through.json.code ?? ''}`,
          );
          const taken = await provided.unlink();
          assert(taken.status === 204, `the unlink answered HTTP ${taken.status}`);

          // Without a password the admin signs in by a code: neither change is made.
          const before = await mail.mark(email);
          const asked = Date.now();
          const requested = await anonymous.postJson(`${appApiUrl}/api/session/code`, { email });
          assert(requested.response.status === 202, 'the request for a code was refused');
          const code = await mail.codeFor({ to: email, after: asked, except: before });
          const login = await anonymous.postJson(`${appApiUrl}/api/session/code/verify`, {
            email,
            code,
            bearer: true,
          });
          assert(login.response.status === 200, 'the sign-in with the code was refused');
          token = login.json.token;
          answers('an address without a password', await move(), 403, 'PasswordNotSet');
          answers('a link without a password', await link(), 403, 'PasswordNotSet');

          // The session begun with a code sets a first one, which both changes then ask for.
          const set = await call('POST', `${appApiUrl}/api/session/password`, {
            newPassword: password,
          });
          answers('the first password', set, 200);
          token = set.json.token;
          answers('an address without the password', await move(), 401, 'InvalidCredentials');
          answers('a link without the password', await link(), 401, 'InvalidCredentials');
          const wrong = { currentPassword: 'not the password' };
          answers('an address with a wrong password', await move(wrong), 401, 'InvalidCredentials');
          answers('a link with a wrong password', await link(wrong), 401, 'InvalidCredentials');
          const named = await call('PATCH', own, { displayName: 'Smoke admin, renamed' });
          answers('the own display name', named, 200);
          assert(named.json.email === email, 'the address changed without the password');

          // The new address ends the other sessions; this one goes on with the token of the answer.
          const elsewhere = await signIn(email, password);
          assert(elsewhere.response.status === 200, 'the second sign-in was refused');
          const done = await move({ currentPassword: password });
          answers('an address with the password', done, 200);
          assert(
            done.json.email === moved && done.json.emailVerified === false,
            `the address is ${JSON.stringify(done.json.email)}, verified: ${done.json.emailVerified}`,
          );
          const me = () => call('GET', `${appApiUrl}/api/session`);
          for (const [what, before] of [
            ['the token of before the new address', token],
            ['the other session', elsewhere.json.token],
          ]) {
            token = before;
            answers(what, await me(), 401, 'Unauthenticated');
          }
          assert(done.reissued !== null, 'the new address answered no new token');
          token = done.reissued;
          const goesOn = await me();
          answers('the session that goes on', goesOn, 200);
          assert(goesOn.json.user.email === moved, 'the session names another address');
          const linked = await link({ currentPassword: password });
          answers('a link with the password', linked, 201);
          // The unlink gives no way to sign in: it asks for none, and ends the sessions.
          const unlinked = await call('DELETE', `${own}/identities/${linked.json.index}`);
          answers('the unlink', unlinked, 204);
          answers('the session after the unlink', await me(), 401, 'Unauthenticated');
          return '403 PasswordNotSet three times without a password; 401 InvalidCredentials without the current one and with a wrong one; 200 and 201 with it; the other session ended by the new address; the display name and the unlink without it';
        },
        async () => {
          const deleted = await admin.fetch(own, {
            method: 'DELETE',
            headers: { accept: 'application/json' },
            signal: AbortSignal.timeout(writeBudgetMs),
          });
          assert(deleted.status === 204, `the delete of the admin answered HTTP ${deleted.status}`);
        },
      );
    },
  );
}

/**
 * The step of two creates at once.
 * @param {SmokeContext} context
 */
export async function concurrentCreateStep({ step, appApiUrl, writeBudgetMs, clients: { admin } }) {
  await step('two concurrent creates of one address give one user and one EmailTaken', async () => {
    const email = `smoke-twice-${Date.now().toString(36)}@${SMOKE_MAIL_DOMAIN}`;
    const create = () =>
      admin.fetch(`${appApiUrl}/api/users`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          email,
          displayName: 'Twice',
          level: 'user',
          password: 'a twice password 1234',
        }),
        signal: AbortSignal.timeout(writeBudgetMs),
      });
    const answers = await Promise.all([create(), create()]);
    const bodies = await Promise.all(
      answers.map(async (answer) => /** @type {any} */ (await answer.json())),
    );
    const statuses = answers.map((answer) => answer.status).sort();
    assert(
      statuses.join(',') === '201,409' && bodies.some((body) => body.code === 'EmailTaken'),
      `the two creates answered HTTP ${statuses.join(' and ')}: ${bodies.map((body) => body.code ?? 'ok').join(', ')}`,
    );
    const created = bodies.find((body) => body.user !== undefined);
    const deleted = await admin.fetch(`${appApiUrl}/api/users/${created.user.id}`, {
      method: 'DELETE',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(writeBudgetMs),
    });
    assert(deleted.status === 204, `the delete of the user answered HTTP ${deleted.status}`);
    return `201 and 409 ${bodies.find((body) => body.code)?.code}`;
  });
}
