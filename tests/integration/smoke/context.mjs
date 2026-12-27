// What the modules of the smoke suite work with (#322): smoke-suite.mjs makes one context and hands
// it to each of them. It holds the addresses and the limits of the run, a client per caller, and what
// one step gives to a later one, which goes through `shared`, by name, and never through a variable
// of a module.

import { codeFor, mailMark, mailsTo } from '../../../scripts/lib/mailpit.mjs';
import { createShared } from '../../../scripts/lib/smoke-runner.mjs';
import { createClient } from './clients.mjs';
import { createModels } from './models.mjs';
import { createRoles } from './roles.mjs';

/**
 * What steps give to later ones.
 * @typedef {object} SharedValues
 * @property {{ token: string, user: { iri: string } }} firstAdmin a session of the smoke stack's
 *   first admin beside the suite's own, until the step that ends every session of the admin
 * @property {{ id: string, email: string, password: string }} user the user that the admin creates
 * @property {{ id: string }} archisurance the model imported from Archisurance
 * @property {{ id: string }} kitchenSink the model imported from the kitchen sink
 * @property {{ id: string }} matrixModel the owner's model that the access matrix calls the routes on
 * @property {{ id: string }} matrixTemplate the owner's template of that model
 * @property {{ id: string }} eventsModel the owner's model whose event streams the steps read
 * @property {EventStream} readerStream the reader's event stream of that model
 * @property {EventStream} editorStream the editor's
 */

/** @typedef {import('./model-events.mjs').EventStream} EventStream */
/** @typedef {ReturnType<typeof createContext>} SmokeContext */

/**
 * @param {object} options
 * @param {import('../../../scripts/lib/smoke-runner.mjs').Step} options.step
 * @param {typeof fetch} options.fetch the `fetch` of the process, without a session in it
 * @param {string} options.appApiUrl
 * @param {string} options.webUrl
 * @param {number} options.readBudgetMs the hard limit of a read
 * @param {number} options.writeBudgetMs the hard limit of a write, with its validation
 * @param {string} options.caFile the root certificate of the stack, which signs what the web serves
 * @param {import('./roles.mjs').AdminSession} options.adminSession
 * @param {() => true | string} options.clientCertificatesApply whether Trilibre requires client
 *   certificates, and so writes who called into its audit log; else why not
 */
export function createContext({
  step,
  fetch,
  appApiUrl,
  webUrl,
  readBudgetMs,
  writeBudgetMs,
  caFile,
  adminSession,
  clientCertificatesApply,
}) {
  /** Where a credential of the suite may go. */
  const origins = [appApiUrl, webUrl].map((url) => new URL(url).origin);
  /**
   * @param {string} who
   * @param {() => Record<string, string> | Promise<Record<string, string>>} credential
   */
  const client = (who, credential) =>
    createClient({ who, fetch, origins, readBudgetMs, writeBudgetMs, credential });
  /** A caller without a session, such as a person at the sign-in screen. */
  const anonymous = client('a caller without a session', () => ({}));
  /** The mails of the smoke stack's Mailpit. */
  const mail = {
    /** @param {string} to the address whose mails of now are set aside */
    mark: (to) => mailMark({ to, fetch }),
    /** @param {{ to: string, after: number, except: readonly string[] }} options */
    codeFor: (options) => codeFor({ ...options, fetch }),
    /** @param {{ to: string, after: number }} options */
    sentTo: (options) => mailsTo({ ...options, fetch }),
  };

  /**
   * Signs in by e-mail address with the bearer form (ADR-0017); the first sign-in of a user an admin
   * made answers 403 EmailNotVerified, and is completed with the code read from the smoke stack's
   * Mailpit, as the user would read it from the mail: the newest mail that came after the ones the
   * address held before the sign-in.
   * @param {string} email
   * @param {string} password
   */
  async function signIn(email, password) {
    const before = await mail.mark(email);
    const asked = Date.now();
    const login = await anonymous.postJson(`${appApiUrl}/api/session`, {
      email,
      password,
      bearer: true,
    });
    if (login.response.status !== 403 || login.json.code !== 'EmailNotVerified') {
      return login;
    }
    const code = await mail.codeFor({ to: email, after: asked, except: before });
    return anonymous.postJson(`${appApiUrl}/api/session/code/verify`, {
      email,
      code,
      bearer: true,
    });
  }

  const roles = createRoles({ client, adminSession, signIn });
  return {
    step,
    appApiUrl,
    webUrl,
    readBudgetMs,
    writeBudgetMs,
    caFile,
    adminSession,
    clientCertificatesApply,
    clients: { anonymous, ...roles.clients },
    roles,
    signIn,
    mail,
    models: createModels({ appApiUrl, readBudgetMs, writeBudgetMs }),
    /**
     * The client of a user who is no role of the suite, or of a role by an earlier token.
     * @param {string} who
     * @param {string} token
     */
    withToken: (who, token) => client(who, () => ({ authorization: `Bearer ${token}` })),
    /**
     * The client of a browser that holds this cookie.
     * @param {string} who
     * @param {string} cookie as `name=value`
     */
    withCookie: (who, cookie) => client(who, () => ({ cookie })),
    /** @type {import('../../../scripts/lib/smoke-runner.mjs').Shared<SharedValues>} */
    shared: createShared({
      firstAdmin: "the session of the smoke stack's first admin",
      user: 'the user that the admin creates',
      archisurance: 'the model imported from Archisurance',
      kitchenSink: 'the model imported from the kitchen sink',
      matrixModel: 'the model of the access matrix',
      matrixTemplate: 'the template of the access matrix',
      eventsModel: 'the model of the event streams',
      readerStream: "the reader's event stream",
      editorStream: "the editor's event stream",
    }),
  };
}
