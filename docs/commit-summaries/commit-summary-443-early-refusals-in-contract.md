# Commit summary: the refusals of Node's server and Fastify before the hooks follow the error contract (#443)

## Scope

Issue #443, found by the review of pull request #439 (#373). `docs/development-agreements.md` §7 promises one error shape, with a reason code, for every answer of the app-api. Reproduced first over a real connection, three answers that come before any hook of the app-api did not follow it:

- Fastify's `503` to a request that arrives on an open connection while the app-api closes (`return503OnClosing`, on by default): `{error, message, statusCode}`;
- Node's own `400` to an HTTP/1.1 request without a `Host` header: an empty body;
- Node's own `417` to an `Expect` other than `100-continue`: an empty body, on a connection that Node kept, reading and discarding any body that the request announced.

All three can be reached: Node's server and Fastify each have an option or an event that hands the request to the app instead. Not changed: the four answers of #373, how domain errors are sent (#308), and the web.

The branch is `fix/443-closing-answers-contract` from `main` at `de01484`.

## Changes

- **`apps/app-api/src/framework-answers.ts`:** `refuseBeforeHooks` and its table `EARLY_REFUSALS`. It adds the app's first hook, which runs after the CORS hook alone, also for a request of no route, and refuses in the error shape with the request's `method` and `path`, through `sendFailure`:
  - an HTTP/1.1 request without `Host`: `400` `InvalidRequest` ("The request names no host"), with `connection: close`, as Node closed it; an HTTP/1.0 request without `Host`, and one with an empty `Host`, pass, as they did in Node;
  - an `Expect` that Node does not know: Node's server emits `checkExpectation` for it, whose listener marks the request and hands it to the app; the hook answers `417` `ExpectationFailed`. Node's own test of the header decides, so `100-continue` keeps Node's `100 Continue`;
  - a request after the app-api began to close: the app's first `preClose` hook, which Fastify calls after it closes its routes and before Node reads further input, sets a flag; the hook answers `503` `ShuttingDown` ("The service is shutting down; try again in a moment"), logged at `warn` as every answer from 500 up, on the connection that Fastify closes after it.
  - A refusal of a request that announced a body sets `connection: close`, so that its body is not read (#298); with end users the authentication's `onSend` hook did so already, without them it did not.
- **`apps/app-api/src/app.ts`:** Node's `requireHostHeader` and Fastify's `return503OnClosing` off, and the hook before every other hook of the app.
- **`docs/development-agreements.md` §7:** the three refusals with their codes, and what stays outside the shape: only what answers nothing.

### The web

The web needs none of the new codes. Its requests go through a browser and nginx, which send `Host` and no unknown `Expect`. A `503` `ShuttingDown` during a restart is not on the editing package's list of refusals (`REFUSAL_CODES`), so the editor reads the view again after it, which is the safe side, as for `StorageUnavailable`.

## Comparable places

Read in Fastify 5.12.8 (`lib/route.js`, `lib/server.js`, `fastify.js`) and probed against Node 24's `http` server over a real connection, with the app with end users:

- **Answers before any hook, now in the shape:** the router's two refusals and the parser's three (#373), the three of this issue, and the not-found answer (#295).
- **No answer at all:** a `CONNECT` request, whose connection Node's server closes without an answer, as the app-api has no `connect` listener; and the idle connections that Fastify and Node close while the app-api closes. §7 names them as outside the shape.
- **Reach the hooks as any request:** a request with `Upgrade` (Node's server has no `upgrade` listener, so it passes the request on), `OPTIONS *`, `TRACE`, an absolute address, and a request line of HTTP/2.0 (answered by the hooks or the not-found answer); a version that is not HTTP, such as 1.2, and the HTTP/2 preface are the parser's `400` (#373).
- **Not set, so not answered:** Node's limit of requests per connection (`maxRequestsPerSocket`, whose `503` Node writes itself) and Fastify's `connectionTimeout`, which closes without an answer.

## Tests

`apps/app-api/test/framework-answers.test.ts`, 6 new tests, over a real connection:

- an HTTP/1.1 request without `Host`, also to a path of no route and with an unknown `Expect`, answers `400` `InvalidRequest` in the error shape and closes the connection, logging nothing at `warn` or above; one of HTTP/1.0 and one with an empty `Host` reach the authentication (`401`);
- an unknown `Expect` answers `417` `ExpectationFailed` in the error shape without asking for a session; with an announced body of 64 MiB the connection closes, with end users and without; `100-continue` gets `100 Continue` and then the hooks' answer;
- in an app of its own, a request whose body has not all come keeps the connection open while the app closes; a second request on it answers `503` `ShuttingDown` in the error shape with `connection: close`, and the log holds its one line at `warn`.

Mutations, each with the tests kept: without `requireHostHeader: false`, 1 test fails; with `return503OnClosing` on again, 1; without the `checkExpectation` listener, 3; without the `preClose` flag, 1; without `connection: close` on a refusal of a request that announced a body, 1.

## Validation

- Targeted: `framework-answers.test.ts` passed, 23 tests; the app-api's whole suite passed, 124 files, 1621 tests (among them `failure-answers.test.ts`, which reads every source file for a status from 500 up and for every `HTTP/`, `request-log.test.ts`, `unknown-route.test.ts`, `auth-before-body.test.ts`, `cors.test.ts`, and the event streams' tests, which end on `preClose`).
- `pnpm check`: passed: 5,783 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- On a fresh smoke stack with HealthyData at `main` `7befee5` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed 169 of 169 steps. No GUI flow was run: the web is not changed, and no flow meets these answers.
- Not run: the comparison with Archi's images, which this change does not touch.

## Known limitations and follow-up

- The `503` `ShuttingDown` is logged at `warn`, once per request that arrives while the app-api closes, where Fastify logged it at `info`: every answer from 500 up leaves its line (#308).
- A request that Fastify started between closing its routes and calling the first `preClose` hook would pass. None can: Fastify and its plugin loader go from the one to the other with `process.nextTick` and microtasks alone, before Node reads the next input of a connection.
