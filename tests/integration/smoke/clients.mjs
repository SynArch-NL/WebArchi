// The callers of the app-api and of Trilibre in the smoke suite (#322). A step names who calls at the
// call: `anonymous.fetch(...)`, `admin.getJson(...)`, `reader.fetch(...)`, `scripts.getJson(...)`. A
// client adds the credential of its caller and nothing else, and refuses a call that brings one of its
// own, so that no call is made as somebody else than it says. The credential of a user goes to the
// app-api and the web only, and the certificate of the test scripts to Trilibre only. A client sends
// through the `fetch` that it is given, never the global one.

import { withinBudget } from '../../../scripts/lib/smoke-runner.mjs';

/** The headers of a JSON request to the app-api. */
export const JSON_HEADERS = Object.freeze({
  'content-type': 'application/json',
  accept: 'application/json',
});

/**
 * One caller of the app-api or of Trilibre. `getText` and `getJson` read within the budget of a read
 * and fail on an answer that is not 2xx; `postJson` sends JSON within the same budget, and parses the
 * answer whatever its status; `callJson` makes any call that JSON answers within the budget of a write,
 * and parses the answer whatever its status.
 * @typedef {object} Client
 * @property {(url: string | URL, init?: RequestInit) => Promise<Response>} fetch
 * @property {(url: string, accept: string) => Promise<{ response: Response, body: string }>} getText
 * @property {(url: string) => Promise<{ response: Response, json: any }>} getJson
 * @property {(url: string, body: unknown, headers?: Record<string, string>) =>
 *   Promise<{ response: Response, json: any }>} postJson
 * @property {(url: string, init?: Omit<RequestInit, 'headers'> & {
 *   headers?: Record<string, string> }) => Promise<{ response: Response, json: any }>} callJson
 */

/**
 * The JSON of an answer, whatever its status; nothing of one without content. An answer that is no
 * JSON, such as the page with which the web's nginx answers for an app-api that does not, is told by
 * its status.
 * @param {Response} response
 * @param {string} call
 */
async function jsonOf(response, call) {
  if (response.status === 204) {
    return undefined;
  }
  const body = await response.text();
  try {
    return JSON.parse(body);
  } catch (cause) {
    throw new Error(`${call} answered HTTP ${response.status} without JSON`, { cause });
  }
}

/** The headers that say who calls, which only a client writes. */
const CREDENTIALS = Object.freeze(['authorization', 'cookie']);

/**
 * What says who calls: a header, or the client certificate of the connection, which the `dispatcher`
 * presents (ADR-0015). Nothing for a caller without a session.
 * @typedef {{ authorization?: string, cookie?: string, dispatcher?: RequestInit['dispatcher'] }} Credential
 */

/**
 * A client that adds what `credential` answers to every call, asked anew at each one, as a role that
 * signs in again has another token, and a certificate is renewed while the suite runs.
 * @param {object} options
 * @param {string} options.who the caller, for the errors
 * @param {typeof fetch} options.fetch
 * @param {readonly string[]} options.origins where a credential may go. A call without one, as a person
 *   at the sign-in screen makes it, may go anywhere, such as to the provider
 * @param {string} options.place what those origins are, for the errors
 * @param {number} options.readBudgetMs the hard limit of a read
 * @param {number} options.writeBudgetMs the hard limit of a write, with its validation
 * @param {() => Credential | Promise<Credential>} options.credential
 * @returns {Client}
 */
export function createClient({
  who,
  fetch: send,
  origins,
  place,
  readBudgetMs,
  writeBudgetMs,
  credential,
}) {
  /** @type {Client['fetch']} */
  async function call(url, init = {}) {
    const headers = new Headers(init.headers);
    const own =
      CREDENTIALS.find((name) => headers.has(name)) ??
      (init.dispatcher === undefined ? undefined : 'certificate');
    if (own !== undefined) {
      throw new Error(`a call as ${who} brings its own ${own}; use the client of that caller`);
    }
    const { origin } = new URL(url);
    const { dispatcher, ...named } = await credential();
    const [taken] = [...Object.keys(named), ...(dispatcher === undefined ? [] : ['certificate'])];
    if (taken !== undefined && !origins.includes(origin)) {
      throw new Error(`a call as ${who} takes its ${taken} to ${origin}, not ${place}`);
    }
    for (const [name, value] of Object.entries(named)) {
      headers.set(name, value);
    }
    return send(url, { ...init, headers, ...(dispatcher === undefined ? {} : { dispatcher }) });
  }
  /** @type {Client['getText']} */
  async function getText(url, accept) {
    const { response, body } = await withinBudget(`GET ${url}`, readBudgetMs, async (signal) => {
      const response = await call(url, { headers: { accept }, signal });
      return { response, body: await response.text() };
    });
    if (!response.ok) {
      throw new Error(`GET ${url} answered HTTP ${response.status}`);
    }
    return { response, body };
  }
  return {
    fetch: call,
    getText,
    async getJson(url) {
      const { response, body } = await getText(url, 'application/json');
      return { response, json: JSON.parse(body) };
    },
    async postJson(url, body, headers = {}) {
      const response = await call(url, {
        method: 'POST',
        headers: { ...JSON_HEADERS, ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(readBudgetMs),
      });
      return { response, json: await jsonOf(response, `POST ${url}`) };
    },
    async callJson(url, { headers = {}, ...init } = {}) {
      const response = await call(url, {
        ...init,
        headers: { accept: 'application/json', ...headers },
        signal: AbortSignal.timeout(writeBudgetMs),
      });
      return { response, json: await jsonOf(response, `${init.method ?? 'GET'} ${url}`) };
    },
  };
}
