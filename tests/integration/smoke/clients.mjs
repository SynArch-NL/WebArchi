// The callers of the app-api in the smoke suite (#322). A step names who calls at the call:
// `anonymous.fetch(...)`, `admin.getJson(...)`, `reader.fetch(...)`. A client adds the credential of
// its caller and nothing else, and refuses a call that brings one of its own, so that no call is made
// as somebody else than it says. The credential goes to the app-api and the web only. A client sends
// through the `fetch` that it is given, never the global one.

import { withinBudget } from '../../../scripts/lib/smoke-runner.mjs';

/** The headers of a JSON request to the app-api. */
export const JSON_HEADERS = Object.freeze({
  'content-type': 'application/json',
  accept: 'application/json',
});

/**
 * One caller of the app-api. `getJson` reads JSON within the budget of a read and fails on an answer
 * that is not 2xx; `postJson` sends JSON within the same budget, and parses the answer whatever its
 * status.
 * @typedef {object} Client
 * @property {(url: string | URL, init?: RequestInit) => Promise<Response>} fetch
 * @property {(url: string) => Promise<{ response: Response, json: any }>} getJson
 * @property {(url: string, body: unknown, headers?: Record<string, string>) =>
 *   Promise<{ response: Response, json: any }>} postJson
 */

/** The headers that say who calls, which only a client writes. */
const CREDENTIALS = Object.freeze(['authorization', 'cookie']);

/**
 * A client that adds what `credential` answers to every call, asked anew at each one, as a role that
 * signs in again has another token.
 * @param {object} options
 * @param {string} options.who the caller, for the errors
 * @param {typeof fetch} options.fetch
 * @param {readonly string[]} options.origins where a credential may go: the app-api and the web. A call
 *   without one, as a person at the sign-in screen makes it, may go anywhere, such as to the provider
 * @param {number} options.readBudgetMs the hard limit of a read
 * @param {() => Record<string, string> | Promise<Record<string, string>>} options.credential
 * @returns {Client}
 */
export function createClient({ who, fetch: send, origins, readBudgetMs, credential }) {
  /** @type {Client['fetch']} */
  async function call(url, init = {}) {
    const headers = new Headers(init.headers);
    const own = CREDENTIALS.find((name) => headers.has(name));
    if (own !== undefined) {
      throw new Error(`a call as ${who} brings its own ${own}; use the client of that caller`);
    }
    const { origin } = new URL(url);
    for (const [name, value] of Object.entries(await credential())) {
      if (!origins.includes(origin)) {
        throw new Error(
          `a call as ${who} takes its ${name} to ${origin}, not the app-api or the web`,
        );
      }
      headers.set(name, value);
    }
    return send(url, { ...init, headers });
  }
  return {
    fetch: call,
    async getJson(url) {
      const { response, body } = await withinBudget(`GET ${url}`, readBudgetMs, async (signal) => {
        const response = await call(url, { headers: { accept: 'application/json' }, signal });
        return { response, body: await response.text() };
      });
      if (!response.ok) {
        throw new Error(`GET ${url} answered HTTP ${response.status}`);
      }
      return { response, json: JSON.parse(body) };
    },
    async postJson(url, body, headers = {}) {
      const response = await call(url, {
        method: 'POST',
        headers: { ...JSON_HEADERS, ...headers },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(readBudgetMs),
      });
      return { response, json: response.status === 204 ? undefined : await response.json() };
    },
  };
}
