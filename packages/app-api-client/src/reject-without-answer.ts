// The generated client of @hey-api/openapi-ts returns every failure as `error`, where a plain
// `fetch` and openapi-fetch reject: a network failure, a timeout or abort, a failure while the body
// of a successful response is read, and a successful response that is not JSON (issue #157). This
// makes it reject in exactly those cases again, once for every call, so that callers, React Query's
// aborts included, see the error they saw before; an answer with an error status still comes back
// as `{ error, response }`. The same code is in packages/healthydata-client and
// packages/app-api-client, which depend on nothing of each other.

import type { Client } from './generated/client/index.ts';

/** HTTP 204: no content, which is no JSON to parse. */
const NO_CONTENT = 204;

/** Makes a generated client reject where a plain `fetch` would, as above. */
export function rejectWithoutAnswer(client: Client): void {
  // An empty body of a successful answer without a length: the client would parse it as `{}`,
  // where `response.json()` fails. A body with `Content-Length: 0` is no answer to parse, as before.
  client.interceptors.response.use(async (response) => {
    if (
      response.ok &&
      response.status !== NO_CONTENT &&
      response.headers.get('content-length') === null &&
      (await response.clone().text()) === ''
    ) {
      throw new SyntaxError('Unexpected end of JSON input');
    }
    return response;
  });
  client.interceptors.error.use((error, response) => {
    if (response === undefined || response.ok) {
      throw error;
    }
    return error;
  });
}
