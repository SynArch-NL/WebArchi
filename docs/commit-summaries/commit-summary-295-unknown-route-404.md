# Commit summary: an unknown route answers 404 to every caller (#295)

## Scope

Issue #295, a medium finding of the quality review 2026-12 (#333). Fastify runs the hooks of the app for its not-found handler too. With end users, the authentication and the authorization ran on such a request as on a route: the authentication refused a caller without a session with `401`, and the authorization, which found no `x-access` declaration on the not-found handler, answered a signed-in caller `500 UndeclaredRoute` and logged an error. A mistyped or outdated address of a signed-in client therefore logged an error line each time, and the not-found handler, whose `404` the development agreements promise in the error shape "also for an unknown route" (§7), was never reached. The only test of an unknown route built the app without end users, the mode that no stack runs.

Reproduced first with the new route test against the code as it was: `GET /api/no-such-route` answered `500 UndeclaredRoute` signed in, `401` without a session, and `403 PasswordChangeRequired` to a user bound to a password change.

The branch is `fix/295-unknown-route-404` from `main` at `ce52d8d`.

## Changes

- **`apps/app-api/src/access/authentication.ts`:** a request for which no route exists (`request.is404`, which Fastify sets for its not-found handler) is left alone: no token is read, no session set, nothing refused. The not-found handler then answers it `404 NotFound`, whatever its token.
- **`apps/app-api/src/access/authorization.ts`:** the same request has nothing to enforce and passes to the not-found handler. A route that exists without a declaration still fails closed with `500 UndeclaredRoute` and its error line; `request.is404` is false for it.
- **`docs/adr/0016-end-user-authentication-and-https.md`:** the paragraph of the declarations says what a request for which no route exists answers, and why an anonymous caller gets `404` too.
- **`docs/testing.md`:** the smoke suite's new step, as a row beside the session refusals.
- The web needs no change: `NotFound` was already one of the refusal codes of `packages/editing/src/view-reads.ts`, so an edit sent to a route that does not exist counts as refused, as it did with `UndeclaredRoute`, which stays on the list for a route that exists without a declaration (it answers before the route runs). A read of a view that answers `404` now ends the recovery as a view that is gone, where the `500` of before was retried.

**Decided, and named in the pull request as a choice to look at:** an anonymous caller gets `404` for an unknown route, not `401`. The routes are listed in the public OpenAPI document, so an unknown address reveals nothing that the document does not, and a refusal would only hide the real answer. The same holds for a caller with a token that is not valid (no `401`, and its cookie is not cleared), for a user bound to a password change (no `403 PasswordChangeRequired`), and for a mutation with the session cookie from another origin (no `403 CrossOrigin`): none of them reaches anything. The choice is recorded in ADR-0016, as the decision of the declarations is.

Comparable places checked: the `onSend` hook that reissues a token acts only on answers below `400`, so a `404` reissues nothing; the CORS plugin's `OPTIONS *` route, the one route outside `/api`, is answered by the plugin's own `onRequest` hook (`204` for a preflight, `400` otherwise) before the authentication runs, for the origins that the app-api is given; an address that Fastify cannot decode is answered `400` by the router without any hook; no route calls `reply.callNotFound()`. The 401/403 matrix of the smoke suite calls only the operations of the OpenAPI document, so it does not rely on the old answer, nor does any other smoke step or GUI flow. The body of a request to an unknown route is read before its `404`, up to Fastify's default limit of 1 MiB: Fastify's not-found handler parses the body before it answers, as a route does, and the hooks let such a request through to it, so moving the hooks (#298) does not change this. A body that does not parse answers `400`, and one over the limit `413`, as on every route. The public routes, such as `POST /api/session`, read as much without a session, so nothing new is exposed. (Corrected in the review fixes, `commit-summary-295-review-fixes.md`: this sentence first blamed the read on the hooks' place.)

Archi sources: none; the app-api's authorization has no counterpart in Archi.

## Tests

- `apps/app-api/test/unknown-route.test.ts` (new): the app built with end users, over HealthyData in memory. Five callers (anonymous, signed in with a bearer token, a token that is not valid, a user bound to a password change, the session cookie from another origin) each send `GET` and `POST` to an unknown path under `/api`, a `GET` of an unknown path under a model, `GET` and `POST` outside `/api`, and a method that an existing route does not have (`PUT /api/models/m1`, `POST /api/health`): every answer is `404 NotFound` in the error shape, with no cookie, reissued token, or `WWW-Authenticate`, and no error is logged. Its code is one that the web's editing takes for a refusal. The same callers on a route that exists are answered as before (`200`, `401`, `403 PasswordChangeRequired`, `403 CrossOrigin`). A route outside `/api` without a declaration still answers `401` without a session and `500 UndeclaredRoute` with one, with its one error line, which also shows that the test sees what a request logs.
- `packages/editing/test/view-reads.test.ts`: `NotFound` counts as a refusal; the case of `UndeclaredRoute` has its real status, `500`.
- `tests/integration/smoke-suite.mjs`: a step after the session refusals: `GET` and `POST` of an unknown path under `/api`, a `GET` outside it, and `PUT /api/health`, each without a session and signed in, answer `404 NotFound` with the path.
- The unknown-route test of `apps/app-api/test/models.test.ts`, for the app without end users, stays.

Without the change to the authorization, all five callers' cases fail (`500 UndeclaredRoute` signed in, and anonymous too, as nothing refuses it first); without the change to the authentication, the four callers other than the signed-in one fail (`401`, `403 PasswordChangeRequired`, or `403 CrossOrigin`); restored, they pass.

## Validation

- `pnpm vitest run` of the new test, `authorization.test.ts`, `session-routes.test.ts`, `models.test.ts`, `cors.test.ts`, `refusal-codes.test.ts`, `packages/editing/test/view-reads.test.ts`, and `scripts/lib/access-expectations.test.mjs`: passed.
- `pnpm check` passed: the generator check, typecheck, lint, formatting, the architecture rules, 3393 unit tests with 2 skipped, and the 20 performance tests.
- On a fresh smoke stack with HealthyData at `main` `f6071c6` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 157 of 157 steps, the new step with 8 answers `404 NotFound`; the GUI flows `session.spec.ts` and `access.spec.ts` passed (5 tests). The stack was taken down afterwards.
- Not run: the new smoke step against the code before the change (the route test shows the old answers), and the other GUI flows, which CI runs on the pull request.

## Known limitations and follow-up

- Where the hooks run, and so whether the body of a request is read before it is refused, is #298. The read of an unknown route's body (above) does not depend on it; whether to answer such a request before its body is read is noted on #298.
