# Commit summary: the router's and the HTTP parser's own answers follow the error contract (#373)

## Scope

Issue #373, found by the review of pull request #371 (#326). `docs/development-agreements.md` §7 says that every route answers in the error shape, also for errors of Fastify itself. Reproduced first, against the test app in process and over a real connection, four answers did not:

- a parameter of a path above the router's limit of 400 code units: `414` `{error, code: "FST_ERR_MAX_PARAM_LENGTH", message, statusCode}`, the message `'<the whole path>' is exceeding the max param length`, without `method`, `path`, `timestamp`, or a reason code of the app-api (a parameter of 400 code units reached the hooks);
- a malformed percent-encoding (`/api/models/%`, `%zz`, also on a path of no route): `400` `FST_ERR_BAD_URL`, with the path in the message in the same way;
- a request that Node's HTTP parser cannot read (an unknown method, a `content-length` that is no number, two of them, a request line that is not HTTP): `400` `{error, message: "Client Error", statusCode}`;
- headers, or an address, beyond Node's header limit of 16 KiB: `431` `{error, message, statusCode}`.

The same handler of Fastify answers headers that do not arrive in time (`408`), so that answer is covered too. Two more defects of the same answers came out of the reproduction: the router's refusal of a request that announced a body kept the connection, so Node read and discarded the whole body, as #298 had stopped for the authentication's refusals; and Fastify's handler of the parser wrote its answer into a response that was still under way on the connection, such as a stream of events. The request log held no line of the router's refusal: Fastify logs such a request as it comes in only when `frameworkErrors` is set, and then writes no line as it ends ([corrected](commit-summary-373-review-fixes.md) by the review fixes; this summary said at first that the log held the refusal as it came in).

Not changed: how domain errors are sent (#308), and the answer to an unknown route.

The branch is `fix/373-router-errors-in-contract` from `main` at `606983c`.

## Changes

- **`apps/app-api/src/framework-answers.ts`** (new):
  - `answerRouterRefusal`, Fastify's `frameworkErrors`: the router's refusals through `sendFailure`, so in the error shape with `method`, `path`, and `timestamp`: `414` `PathParameterTooLong` ("A parameter in the path is too long") and `400` `InvalidRequest` ("The path of the request is not a valid address"). Another error of the router, an asynchronous constraint, which no route has, is `500` `InternalError`, logged. The message names no part of the request; the field `path` is the request's, as in every answer of the shape and in HealthyData's answer to the same refusals. A request that announced a body gets `connection: close`. The line `request completed` is written as Fastify writes it for a route, since Fastify sets no listener for a refusal of the router.
  - `answerUnreadableRequest`, Fastify's `clientErrorHandler`: `400` `InvalidRequest` ("The request is not valid HTTP"), `408` `RequestTimeout`, and `431` `RequestHeadersTooLarge`, in the error shape with an empty `method` and `path`, also when the parser has read the request's line and headers and cannot read its body ([corrected](commit-summary-373-review-fixes.md) by the review fixes; this summary said at first that no request was read), with `connection: close`, and then the connection is closed, as Fastify's handler does. Nothing is written when the client has already closed the connection, and, as in Node's own handler, nothing while a response of an earlier request on the connection is under way. It writes the line at `trace` with the error that Fastify's handler wrote, now the app-api's own code, labelled `client error` for each of the three, where Fastify labelled a timeout and a header overflow apart ([corrected](commit-summary-373-review-fixes.md) by the review fixes; this summary said at first that it keeps Fastify's line), and logs nothing at the other levels, as for every refusal below 500.
- **`apps/app-api/src/app.ts`:** the two handlers in Fastify's options.
- **`docs/development-agreements.md` §7:** the router's and the parser's answers with their codes.
- **`docs/adr/README.md`:** the row "The limits of the app-api's entry points" names the router's answer, `414` `PathParameterTooLong` in the error shape.

### The web

The web does not meet these answers, and needs none of the new codes. Its path parameters are IDs from the app-api, which the contracts take up to 200 characters, a model's and a template's ASCII by their pattern and an object's any text but white space (ADR-0007, #326), so at most 400 code units, the router's limit, which it counts in the decoded parameter ([corrected](commit-summary-373-review-fixes.md) by the review fixes; this summary said at first that every ID was ASCII); the generated client encodes every path parameter with `encodeURIComponent`, and so do the addresses that the web builds itself. It sends no unknown method, and its own headers (the session's cookie or token, a version to compare) are far below 16 KiB. The editing package reads `code` only to tell a refusal from an answer that may follow a stored edit (`REFUSAL_CODES`): `InvalidRequest` is on that list; `PathParameterTooLong`, `RequestHeadersTooLarge`, and `RequestTimeout` are not, so the editor would read the view again after one of them, which is the safe side.

## Comparable places

- **Fastify's other answers written past the error handler:** its 503 while the app-api closes (`return503OnClosing`) is `{error, message, statusCode}` too. It is not one of the four answers of the issue; nor are Node's own `400` to an HTTP/1.1 request without `Host` and `417` to an `Expect` that it does not know, both with an empty body. The three are [#443](https://github.com/SynArch-NL/WebArchi/issues/443) ([corrected](commit-summary-373-review-fixes.md) by the review fixes; this summary named the first only, without its issue).
- **The hooks that these answers skip:** the connection is closed after a refusal before the body, as above. The authentication, the call log, and `Server-Timing` have nothing to do for a request that reaches no route. CORS's headers are not set, so a shell on another origin cannot read these answers; see the limitations.

## Tests

`apps/app-api/test/framework-answers.test.ts`, 14 tests, in the app with end users, as an installation runs it, and over a real connection where the parser answers:

- a parameter of 401 code units on six routes (a model, its deletion, a concept, the image of a view with a query, the operations, a user) answers `414` `PathParameterTooLong` in the error shape, with the path in its field once and no session asked for; one of 400 code units reaches the hooks (`401`);
- five malformed percent-encodings, one on a path of no route, answer `400` `InvalidRequest` in the error shape;
- a refusal of a request that announces 64 MiB closes the connection before the body comes; one without a body keeps it;
- the log holds `incoming request`, by the path without its query, and `request completed` with the status, of the same `reqId`, and nothing at `warn` or above;
- an unknown method, a `content-length` that is no number, two of them, and a request line that is not HTTP answer `400` `InvalidRequest`; headers and an address beyond the limit `431` `RequestHeadersTooLarge`; the parser's timeout `408` `RequestTimeout`: each in the error shape with an empty `method` and `path`, without the request's text, and the connection closes; nothing is logged at `info`;
- garbage after the request of a stream of events closes the connection without an answer written into the stream;
- the answer as written: its head, and a `content-length` that is the body's.

Mutations, each with the tests kept: without `frameworkErrors`, 4 tests fail; without `clientErrorHandler`, 7; without `connection: close` on the router's refusal, 1; without the line `request completed`, 1; without the check of a response under way, 1.

## Validation

- Targeted: `framework-answers.test.ts`, `failure-answers.test.ts` (no source file but `errors.ts` sets a status from 500 up), `unknown-route.test.ts`, `request-log.test.ts`, `auth-before-body.test.ts`, `route-table.test.ts`, and `cors.test.ts` passed, 167 tests.
- `pnpm check` passed: the generator check, typecheck, lint, formatting, the documents, the architecture rules, 5313 unit tests with 2 skipped, and the 24 performance tests.
- On a fresh smoke stack with HealthyData at `main` `7befee5` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 166 of 166 steps. No GUI flow was run: the web is not changed, and no flow meets these answers.
- Not run: the comparison with Archi's images, which this change does not touch.

## Known limitations and follow-up

- A shell on another origin gets the router's and the parser's answers without CORS's headers, as the CORS hook does not run for them, so its browser reports a failed request instead of the answer. Such a shell sends IDs that the app-api gave it, encoded, so it does not meet them.
- The field `path` of the router's `414` holds the whole path, which the header limit bounds at 16 KiB; the message does not repeat it.
- Fastify's 503 while the app-api closes, and Node's own 400 without `Host` and 417 to an unknown `Expect`, stay outside the error shape (above), for [#443](https://github.com/SynArch-NL/WebArchi/issues/443).
