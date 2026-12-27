// The roles of the smoke suite (ADR-0016, iteration 20 workset 6b): five users with one fixed,
// documented password, created once (a later run finds them) and signed in with the bearer form, and
// the smoke stack's first admin. Each is a client of its own (clients.mjs), so that a step reads
// `reader.fetch(...)` where the reader calls. The read smoke runs as the reader and the operations
// smoke as the editor; the access matrix calls every route as every role.

import {
  SMOKE_ROLE_PASSWORD,
  SMOKE_ROLE_USERS,
  smokeRoleEmail,
} from '../../../scripts/lib/app-api-secrets.mjs';
import { NotGiven, assert } from '../../../scripts/lib/smoke-runner.mjs';
import { JSON_HEADERS } from './clients.mjs';

/** @typedef {import('./clients.mjs').Client} Client */
/** @typedef {'nobody' | 'reader' | 'editor' | 'owner' | 'modeladmin' | 'admin'} RoleName */

/**
 * The client of a role, with the ID and the IRI of its user and the token that it holds now. A role
 * that is not signed in, as after a failed step, has none of the three, cannot call, and says so
 * (`NotGiven`).
 * @typedef {Client & { readonly id: string, readonly iri: string, readonly token: string }} RoleClient
 */

/**
 * The suite's session as the smoke stack's first admin: `current` signs in at the first call, and
 * `renew` signs in again after "sign out everywhere".
 * @typedef {object} AdminSession
 * @property {() => Promise<{ token: string }>} current
 * @property {() => Promise<{ token: string }>} renew
 */

/**
 * The roles, before any of them is signed in.
 * @param {object} options
 * @param {(who: string, credential: () => Promise<Record<string, string>>) => Client} options.client
 * @param {AdminSession} options.adminSession
 * @param {(email: string, password: string) => Promise<{ response: Response, json: any }>} options.signIn
 */
export function createRoles({ client, adminSession, signIn }) {
  /**
   * What the suite holds of each role; `anonymous` holds no token. The parts of the suite that take
   * a token by the name of a role read them here.
   * @type {{ tokens: Record<string, string | undefined>, ids: Record<string, string>,
   *   iris: Record<string, string> }}
   */
  const held = { tokens: { anonymous: undefined }, ids: {}, iris: {} };

  /**
   * @param {'tokens' | 'ids' | 'iris'} what
   * @param {RoleName} role
   */
  function of(what, role) {
    const value = held[what][role];
    if (value === undefined) {
      throw new NotGiven(`the ${role} of the suite is not signed in`);
    }
    return value;
  }

  /**
   * @param {RoleName} role
   * @param {() => Promise<string>} token
   * @returns {RoleClient}
   */
  const roleClient = (role, token) => ({
    ...client(`the ${role} of the suite`, async () => ({
      authorization: `Bearer ${await token()}`,
    })),
    get id() {
      return of('ids', role);
    },
    get iri() {
      return of('iris', role);
    },
    get token() {
      return of('tokens', role);
    },
  });
  /** @param {Exclude<RoleName, 'admin'>} role */
  const roleUser = (role) => roleClient(role, async () => of('tokens', role));

  /**
   * A new token of a role whose sessions ended, as the steps after it call with it.
   * @param {string} role
   */
  async function signInAgain(role) {
    if (role === 'admin') {
      held.tokens.admin = (await adminSession.renew()).token;
      return;
    }
    const email = smokeRoleEmail(`smoke-${role}`);
    const login = await signIn(email, SMOKE_ROLE_PASSWORD);
    assert(
      login.response.status === 200,
      `the new sign-in of ${email} answered HTTP ${login.response.status}: ${login.json.code ?? ''}`,
    );
    held.tokens[role] = login.json.token;
  }

  return {
    /** The token of each role, as its last sign-in gave it. */
    tokens: held.tokens,
    clients: {
      nobody: roleUser('nobody'),
      reader: roleUser('reader'),
      editor: roleUser('editor'),
      owner: roleUser('owner'),
      modeladmin: roleUser('modeladmin'),
      // The first admin is there from the start: it calls before the step that signs the roles in.
      admin: roleClient('admin', async () => (await adminSession.current()).token),
    },
    /**
     * Keeps what a sign-in of a role gave.
     * @param {string} role
     * @param {{ token: string, user: { id: string, iri: string } }} session
     */
    keep(role, { token, user }) {
      held.tokens[role] = token;
      held.ids[role] = user.id;
      held.iris[role] = user.iri;
    },
    signInAgain,
    /**
     * The same for a user by its ID: an unlink of an identity ends every session of its user (#327),
     * and so do two calls of the access matrix. Nothing for a user that is no role of the suite.
     * @param {string} userId
     */
    async signUserInAgain(userId) {
      const role = Object.keys(held.ids).find(
        (name) => name !== 'admin' && held.ids[name] === userId,
      );
      if (role !== undefined) {
        await signInAgain(role);
      }
    },
  };
}

/**
 * The step that makes the users of the roles and signs them in.
 * @param {import('./context.mjs').SmokeContext} context
 */
export async function roleSteps({
  step,
  appApiUrl,
  writeBudgetMs,
  adminSession,
  clients: { admin },
  roles,
  signIn,
}) {
  await step('app-api has the role users of the suite, created once and signed in', async () => {
    for (const name of SMOKE_ROLE_USERS) {
      const role = name.replace(/^smoke-/, '');
      const email = smokeRoleEmail(name);
      const created = await admin.fetch(`${appApiUrl}/api/users`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          email,
          displayName: `Smoke ${role}`,
          level: role === 'modeladmin' ? 'model-admin' : 'user',
          password: SMOKE_ROLE_PASSWORD,
          mustChangePassword: false,
        }),
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      const json = /** @type {any} */ (await created.json());
      assert(
        created.status === 201 || (created.status === 409 && json.code === 'EmailTaken'),
        `the create of ${email} answered HTTP ${created.status}: ${json.code ?? ''}`,
      );
      // A new role user verifies its address with the code mailed at its first sign-in.
      const login = await signIn(email, SMOKE_ROLE_PASSWORD);
      assert(
        login.response.status === 200,
        `the sign-in of ${email} answered HTTP ${login.response.status}: ${login.json.code ?? ''}`,
      );
      roles.keep(role, login.json);
    }
    const { json: me } = await admin.getJson(`${appApiUrl}/api/session`);
    roles.keep('admin', { token: (await adminSession.current()).token, user: me.user });
    return `${SMOKE_ROLE_USERS.join(', ')}, and the admin`;
  });
}
