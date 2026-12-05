# Commit summary: the app-api logs a request by its path, without the query (#299)

## Scope

Issue #299, a medium finding of the quality review 2026-12 (#333). The web's nginx logs a request by its path without the query on purpose, "which may hold a sign-in's code or a search's text" (#113). The app-api gave its logger a level only, so Fastify's own serialiser wrote the whole address into the line of every request at `info`: the code and the state of the return from the sign-in provider, the text of a search of users or of a model, and the route to return to after a sign-in.

The finding was read from the configuration and Fastify's source. It is now observed: the new test builds the app with the real logger at `info` and a stream it reads, and against the code as it was the line of `GET /api/users?query=…` held `"url":"/api/users?query=Text-of-the-search&includeDeleted=true"`, the line of the start of a sign-in its `return`, and the line of a failing route its query.

The branch is `fix/299-request-log-without-query` from `main` at `79ff5f4`.

## Changes

- **`apps/app-api/src/request-log.ts`** (new): the options of the app-api's logger. Its serialiser of a request writes the fields of Fastify's own (the method, `url`, the `accept-version` header when a request has one, the host, the client's address, the connection's port) with the path where Fastify has the address. `pathOf` ends the path at the query, and at a fragment, after which the router reads a query too. The serialisers of a response (the status) and of an error stay Fastify's.
- **`apps/app-api/src/app.ts`:** `buildApp` takes the logger's options from that module, and has an optional `logStream` for where the lines go (the standard output without it), which a test reads.
- **`tests/integration/smoke-suite.mjs`:** the step of the trusted proxy found its three probes in the app-api's log by a query (`/api/health?probe=…`), which the log no longer holds. The probes now ask for a route that does not exist and name themselves in its path, which the app-api answers `404 NotFound` and logs with the client's address as before; the three addresses are checked as they were. Each probe also carries a query, and the step now checks that the app-api's log and nginx's access log hold the three requests by their paths and that neither holds the query.
- **`docs/testing.md`:** "A running stack's log" says what the app-api logs per request, beside what it already said of nginx's access log, and where a query can still reach a log; the smoke table's row of the trusted proxy describes the probes.

Comparable places checked, each decided as named in the pull request:

- **The line that ends a request** (`request completed`) holds the status and the time and no address; the test reads it.
- **Headers.** Fastify's serialiser logs no header but the host and `accept-version`: no cookie, no token, no `Referer`. The test sends a token, cookies, and a `Referer` with a query, and finds none of them in the lines. nginx's access log does hold the `Referer`: the web's own page address has no query (its routes follow `#`, which a browser does not send), so that stays.
- **The lines of the routes** log identifiers (`userId`, `modelId`, `templateId`, an issuer and subject), not the query. One line names two fields of a query on purpose: the return of a sign-in that the provider refused logs the provider's `error` and `error_description`, bounded by the route's schema (256 and 2048 characters) and logged only once the state agrees with the cookie's. It stays; the test shows that the state beside them is not logged.
- **Errors (`err`).** The error handler's `request failed` and the routes' own error lines log the type, the message, the stack, and the error's own fields. The failed exchange of a code logs an `OidcError` whose cause is the library's: the test sends a made-up code with the right state and finds neither in the lines. The mail transports' errors name a status and a code, no address. A `HealthyDataError` carries HealthyData's answer in `body`, whose `path` is the address of the app-api's own call with its query; the only calls with a query are the reads of triples by a subject or a predicate, so it holds IRIs that the app-api chose, never text of the user's request. It stays.
- **The error body** (`path: request.url` in `errors.ts`, and `No route METHOD URL` of an unknown route) goes to the client that sent the address and is not logged, so it is no log matter and stays; the test shows the body with the query and the lines without it.
- **`request.url` elsewhere** is not logged: the token of a conditional read (`read-models.ts`), the address that the code exchange checks (`oidc.ts`), and the routes a user bound to a password change may call (`authentication.ts`).

Archi sources: none; the app-api's log has no counterpart in Archi.

## Tests

- `apps/app-api/test/request-log.test.ts` (new), over HealthyData in memory and the mock provider in process, reading every line of the real logger per request:
  - a search of the users and of a model: the line of the request holds `url` as the path and Fastify's other fields, the last line the status and the time, and no line holds the text, the other parameters, the bearer token, or the `Referer`;
  - a sign-in through the provider: the start (with the route to return to), the return with the provider's real code and state, a return with a code the provider never issued (the exchange fails and its error is logged), and the provider's refusal (its `error` and `error_description` are logged by name): no line holds a code, a state, the state cookie, or the session;
  - a route that fails (the error handler's line) and an unknown route (whose answer does name the address with its query): no line holds the query;
  - `pathOf` by itself, the fragment included.
- Mutations tried: without the serialiser (the code as it was), the three tests of the log fail, each at the first `url`; with a path that ends at the query only, the test of `pathOf` fails on the fragment; with the request's headers added to the serialiser, the three tests of the log fail on the token, the cookies, and the `Referer`. Restored, all pass.
- The smoke step above: against the code as it was it would find no line whose `url` is the probe's path. That was not run; the unit test shows the old lines.

## Validation

- `pnpm exec vitest run` of the new test with `unknown-route.test.ts`, `oidc-routes.test.ts`, and `trust-proxy.test.ts`: 24 tests passed.
- `pnpm check` passed: the generator check, typecheck, lint, formatting, the documents against the tree, the architecture rules, 3512 unit tests with 2 skipped, and the 20 performance tests.
- On a fresh smoke stack with HealthyData at `main` `f6071c6` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 158 of 158 steps. The step of the trusted proxy read both logs of the running stack: the three probes by their paths, with the addresses as before, and their query in neither log. The stack was taken down afterwards.
- Observed by hand, outside the suites: a throw-away app at `trace` showed Fastify's warning for a route that answers twice and its line of a request that cannot be parsed (below); an nginx of the web's image without a network, proxying to a closed port, showed the line of its error log (below).
- Not run: the GUI flows, which no line of this change reaches (the web reads no log, and the app-api's answers are unchanged); CI runs them on the pull request. The preview was not rolled out from this branch.

## Known limitations and follow-up

Three places where a query can still reach a log. `docs/testing.md` names them, and they are the work of issue #352.

Corrected by the review of pull request #349 (`commit-summary-299-review-fixes.md`), which found three statements of this section wrong or missing: it said that the logger's serialisers reach none of the three places, that nginx's error log names a request only when it fails at the proxy, and it linked no issue.

- **nginx's error log.** Every line of it that belongs to a request names the request line, and the upstream's address once the request is proxied, with the query, in a format that nginx fixes. That is so when a request fails at the proxy (the app-api cannot be reached or does not answer in time), and in a healthy stack too: nginx warns for every request body that it buffers to a temporary file, which is every import of a file above nginx's request body buffer (two memory pages by default, 8 kB on x86-64), with the file's name in its query. Observed for a failure: `connect() failed … request: "GET /api/session/oidc/callback?code=…&state=… HTTP/1.1", upstream: "http://…/api/session/oidc/callback?code=…&state=…"`. The choices are a higher threshold for that log, which would hide the failures of the upstream, or a filter in the web's entrypoint.
- **A route that answers twice.** Fastify's warning for it (`FST_ERR_REP_ALREADY_SENT`, and its message for a promise that resolves after the reply) names the address with its query. The first is logged as `err`, which a serialiser of `err` would reach; the second is a plain message, which no serialiser reaches. It needs a defect in a route; none is known.
- **The level `trace`.** Fastify then logs a request that Node could not parse with its bytes, the headers and so a cookie among them. The default is `info`; the documents now say that `trace` is not for an installation.
