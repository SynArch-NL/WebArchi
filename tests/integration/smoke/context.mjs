// What the modules of the smoke suite work with (#322): smoke-suite.mjs makes one context and hands
// it to each of them. It holds the addresses and the limits of the run, a client per caller, and what
// one step gives to a later one, which goes through `shared`, by name, and never through a variable
// of a module.

import { codeFor, mailMark, mailsTo } from '../../../scripts/lib/mailpit.mjs';
import { createShared } from '../../../scripts/lib/smoke-runner.mjs';
import { createClient } from './clients.mjs';
import { clientCertificatesApply, createScripts } from './healthydata.mjs';
import { createModels } from './models.mjs';
import { createRoles } from './roles.mjs';

/**
 * What steps give to later ones.
 * @typedef {object} SharedValues
 * @property {Awaited<ReturnType<HealthyDataEnforcement>>} enforcement what Trilibre reports
 *   that it enforces
 * @property {string} foreignCertificate the fingerprint of the suite's own certificate of another CA,
 *   which Trilibre refuses on purpose
 * @property {{ token: string, user: { iri: string } }} firstAdmin a session of the smoke stack's
 *   first admin beside the suite's own, until the step that ends every session of the admin
 * @property {{ id: string, email: string, password: string }} user the user that the admin creates
 * @property {ImportedModel} archisurance the model imported from Archisurance
 * @property {ImportedModel} kitchenSink the model imported from the kitchen sink
 * @property {DatasetFingerprint} fingerprint the dataset before the read smoke
 * @property {VersionsById} folderVersions the version of every folder of the model that the read smoke
 *   is reading, as its read model answered it
 * @property {VersionsById} conceptVersions those of its concepts
 * @property {VersionsById} viewVersions those of its views
 * @property {{ before: string, version: string, inverse: unknown }} rename the rename of the
 *   operations smoke: the versions of the concept before it and after it, and what undoes it
 * @property {{ id: string }} matrixModel the owner's model that the access matrix calls the routes on
 * @property {{ id: string }} matrixTemplate the owner's template of that model
 * @property {{ id: string }} eventsModel the owner's model whose event streams the steps read
 * @property {EventStream} readerStream the reader's event stream of that model
 * @property {EventStream} editorStream the editor's
 */

/** @typedef {import('./model-events.mjs').EventStream} EventStream */
/** @typedef {{ id: string, counts: { images: number } }} ImportedModel what the import answers */
/** @typedef {ReadonlyMap<string, string>} VersionsById */
/** @typedef {Awaited<ReturnType<typeof import('./read-smoke.mjs').datasetFingerprint>>} DatasetFingerprint */
/** @typedef {import('../../../scripts/lib/healthydata-access.mjs').healthyDataEnforcement} HealthyDataEnforcement */
/** @typedef {ReturnType<typeof createContext>} SmokeContext */

/**
 * @param {object} options
 * @param {import('../../../scripts/lib/smoke-runner.mjs').Step} options.step
 * @param {typeof fetch} options.fetch the `fetch` of the process, without a session in it
 * @param {string} options.appApiUrl
 * @param {string} options.webUrl
 * @param {string} options.healthyDataUrl
 * @param {number} options.readBudgetMs the hard limit of a read
 * @param {number} options.writeBudgetMs the hard limit of a write, with its validation
 * @param {string} options.caFile the root certificate of the stack, which signs what the web and
 *   Trilibre serve
 * @param {boolean} options.rootTrusted whether this process trusts that root
 * @param {import('../../../packages/healthydata-client/src/index.ts').ClientCertificate | undefined
 *   } options.scriptsCertificate the client certificate of the test scripts
 * @param {string} [options.certificateProblem] why the scripts have none
 * @param {import('./roles.mjs').AdminSession} options.adminSession
 */
export function createContext({
  step,
  fetch,
  appApiUrl,
  webUrl,
  healthyDataUrl,
  readBudgetMs,
  writeBudgetMs,
  caFile,
  rootTrusted,
  scriptsCertificate,
  certificateProblem,
  adminSession,
}) {
  /**
   * Makes the clients whose credential may go to these addresses only.
   * @param {string} place what they are
   * @param {readonly string[]} urls
   */
  const clientsOf = (place, urls) => {
    const origins = urls.map((url) => new URL(url).origin);
    /**
     * @param {string} who
     * @param {Parameters<typeof createClient>[0]['credential']} credential
     */
    return (who, credential) =>
      createClient({ who, fetch, origins, place, readBudgetMs, writeBudgetMs, credential });
  };
  const client = clientsOf('the app-api or the web', [appApiUrl, webUrl]);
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

  /** @type {import('../../../scripts/lib/smoke-runner.mjs').Shared<SharedValues>} */
  const shared = createShared({
    enforcement: 'what Trilibre says that it enforces',
    foreignCertificate: 'the certificate of another CA',
    firstAdmin: "the session of the smoke stack's first admin",
    user: 'the user that the admin creates',
    archisurance: 'the model imported from Archisurance',
    kitchenSink: 'the model imported from the kitchen sink',
    fingerprint: 'the fingerprint of the dataset before the read smoke',
    folderVersions: 'what the read smoke read of the versions of the folders',
    conceptVersions: 'what the read smoke read of the versions of the concepts',
    viewVersions: 'what the read smoke read of the versions of the views',
    rename: 'the rename of the operations smoke',
    matrixModel: 'the model of the access matrix',
    matrixTemplate: 'the template of the access matrix',
    eventsModel: 'the model of the event streams',
    readerStream: "the reader's event stream",
    editorStream: "the editor's event stream",
  });
  const roles = createRoles({ client, adminSession, signIn });
  const scripts = createScripts({
    client: clientsOf('Trilibre', [healthyDataUrl]),
    certificate: scriptsCertificate,
    problem: certificateProblem,
  });
  return {
    /** When the suite began: the steps on Trilibre's audit log look at the writes from here. */
    startedAt: Date.now(),
    step,
    appApiUrl,
    webUrl,
    healthyDataUrl,
    readBudgetMs,
    writeBudgetMs,
    caFile,
    rootTrusted,
    adminSession,
    /** Whether Trilibre requires client certificates, and so writes who called into its audit log. */
    clientCertificatesApply: () => clientCertificatesApply(shared),
    clients: { anonymous, ...roles.clients, scripts },
    /**
     * A call to Trilibre with the credentials that the call itself brings, for the checks of which
     * ones it takes, and for the installer's own client. It goes to Trilibre only.
     * @type {typeof fetch}
     */
    fetchWithOwnCredentials: async (input, init) => {
      const { origin } = new URL(input instanceof Request ? input.url : input);
      if (origin !== new URL(healthyDataUrl).origin) {
        throw new Error(`a call with credentials of its own goes to ${origin}, not Trilibre`);
      }
      return fetch(input, init);
    },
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
    shared,
  };
}
