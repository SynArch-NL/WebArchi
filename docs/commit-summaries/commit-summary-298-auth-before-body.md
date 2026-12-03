# Commit summary: a request without a session is refused before its body is read (#298)

## Scope

Issue #298, a medium finding of the quality review 2026-12 (#333). The app-api authenticated a request in Fastify's `preValidation` hook, after Fastify had read and parsed its body, while the comment in `apps/app-api/src/app.ts` said that "a caller without the right to a route is refused before anything of its request is looked at". Without a session, broken JSON to `POST /api/models/:modelId/operations` answered `400`, a body of a media type the route does not take `415`, and one over the route's limit `413`; a body within the limit was read and parsed before the `401`, up to 32 MiB on the five routes that take a file, a template with its thumbnails, or an operation. Reproduced with the new test before the change: the 23 operations that are not public and whose method Fastify reads a body for (`POST`, `PUT`, `PATCH`, `DELETE`) answered `400`, `413`, and `415` to an anonymous caller, and an anonymous body of 24 MiB to the operations route was read to its end and answered `400`.

The branch is `fix/298-auth-before-body` from `main` at `ce52d8d`.

## Changes

- **`apps/app-api/src/app.ts`:** the authentication moves to an `onRequest` hook of its own, which runs before Fastify reads the body: it needs only the headers (the cookie or the bearer token) and the route's declaration, which Fastify knows once it has found the route. A request without a session, or with one that no longer holds, now answers `401` on every route that is not public before anything of its body is read, parsed, or validated, and so do the authentication's `403` refusals (a cookie mutation from another origin, a required password change). The authorization stays in `preValidation`, after the body is parsed, as the declaration `{ model, from: 'body.modelId' }` of `POST /api/templates` reads the model from the body, and before the validation, so that the 401/403 matrix still calls every route without a body. The comment says what the code does, and in which order the hooks have to stay.
- **ADR-0016:** the paragraph on the declarations names the two hooks and the rule that a request without a session is refused before its body is read; it called the enforcement "one `preHandler`", which it was not. The paragraph is amended in place with the issue's number, as #245, #246, and #256 amended this ADR.
- **`docs/testing.md`:** a row for the new smoke step, beside the session refusals.

What depends on the order of the hooks, checked:

- The request's call log, its actor holder, and the origin of its changes are opened by the first `onRequest` hook; the authentication's hook is registered after it, so its HealthyData calls (the user's lookup) count in the request's `Server-Timing` and the user it finds is the request's actor, as before.
- The CORS plugin's `onRequest` hook is registered before both: it answers a preflight itself, which therefore needs no session, and gives a refusal its CORS headers. Registered after the authentication, a preflight of another shell would answer `401`; a test now shows it.
- The reissue in `onSend` and the event stream read `request.session`, which is set earlier now and is the same. A public route that reads its body, the sign-in, still reads, parses, and validates it.
- The not-found handler runs the `onRequest` hooks too, so an anonymous request to an unknown route answers `401`, as it did from `preValidation`; a signed-in one still gets the authorization's answer for a route without a declaration. That answer is #295's and is not changed here.
- A hook that sends a reply ends the request in Fastify: the authentication awaits its reply, so the body is never read after a refusal.

Comparable places, checked: the five routes with `bodyLimit: importMaxBytes` (`POST /api/models/import`, `POST /api/models/:modelId/import`, `POST /api/models/:modelId/operations`, `POST /api/templates`, `POST /api/templates/import`); the content-type parser of `application/octet-stream`, which has the same limit; and every other route that takes a body, through the OpenAPI document. No route has an `onRequest` or `preValidation` hook of its own. `apps/app-api/src/access/authentication.ts` and `authorization.ts` are unchanged.

No Archi source is involved.

## Tests

- `apps/app-api/test/auth-before-body.test.ts`, over HealthyData in memory, with end users and another shell's origin configured:
  - every operation of the OpenAPI document that is not public answers `401 Unauthenticated` with `WWW-Authenticate: Bearer` to an anonymous request with a malformed body, a body one byte over the largest limit, and a body of an unsupported media type;
  - a token that is not valid answers `401` the same way;
  - an anonymous upload that announces 24 MiB to the operations route and to the two import routes of files answers `401` with less than 1 MiB of it read and the body not at its end: the body is made as it is read, so the count is what Fastify took in;
  - the sign-in still answers `400`, `413`, and `415` to those bodies, and `400` to a body its schema refuses;
  - a signed-in owner still gets `400`, `413`, `415`, and the schema's `400`, and a rename that names the user as its last change and as `x-on-behalf-of`; a signed-in user without a grant is refused with `403` once the body is parsed, on the operations route and on `POST /api/templates` with `body.modelId`, and gets `400` for a malformed body;
  - the session cookie from another origin answers `403 CrossOrigin` to a malformed body;
  - the user's lookup by the authentication is counted in the request's `Server-Timing`;
  - a preflight of the configured origin answers `204` with the CORS headers, and an anonymous refusal carries them.

  Without the change in `app.ts`, five of its nine tests fail (`400`, `413`, and `415` instead of `401` and `403`). With the CORS plugin registered after the authentication, the preflight test fails with `401`.
- `apps/app-api/test/operations-app.ts`: the option `corsOrigins`, and `IMPORT_MAX_BYTES` for the limit it configures.
- `tests/integration/smoke-suite.mjs`: a step after the session refusals: broken JSON and an unsupported media type answer `401` without a session; a request over plain HTTP that announces 24 MiB and sends 14 bytes answers `401` before the rest has come; broken JSON to the sign-in answers `400`.

## Validation

- `pnpm check` passed: the generator check, typecheck, lint, formatting, the architecture rules, 3394 unit tests with 2 skipped, and the 20 performance tests. A first run had one web test (`views.test.tsx`, a `waitFor` of 5 s in the view's menu) time out under load; it passed alone and in the next full run, and nothing of the web changed.
- On a fresh smoke stack with HealthyData at `main` `f6071c6` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 157 of 157 steps; the new step, its `401` for 24 MiB announced and 14 bytes sent and the sign-in after it together, took 13 ms (the step's text called this the `401`'s time, corrected in `commit-summary-298-review-fixes.md`). The GUI flows `session.spec.ts`, `access.spec.ts`, `editing.spec.ts` (with `diagram-editing.spec.ts`, which the same filter takes), `import-model.spec.ts`, `templates.spec.ts`, and `live-updates.spec.ts` passed (27 tests).
- Not run: the other GUI flows, which CI runs on the pull request; the new smoke step against the code before the change, where the app-api would have waited for the rest of the body until the step's time limit.

## Known limitations and follow-up

- A signed-in caller without the right to a route still has its body read and parsed, within the route's limit, before the `403`: the authorization of `POST /api/templates` needs the body, the issue keeps it where it is, and ADR-0016 as amended here records that the authorization runs once the body is parsed. Authorizing the routes that name their model in the path from `onRequest` as well would refuse those callers before their body too, but would protect nothing, as every signed-in caller may send `POST /api/models/import` a body of the same limit; it is not work left over, and no issue holds it (worded so after the second review, `commit-summary-298-review-fixes-2.md`).
- The web's nginx reads a whole request body, up to its `client_max_body_size` of 32 MiB, before it passes the request on, so behind it an anonymous upload still crosses the network to nginx; the app-api no longer holds or parses it. Limits at the edge of the web are #303. Node's HTTP server discards what still arrives of a refused request's body to keep the connection.
- `apps/app-api/src/access/authorization.ts` still calls its hook "the preHandler" in its comments (it was the `preValidation` hook before this change too); that file is left to #295, which changes how it treats a request without a route.
- The preview gets the change with its next update after the merge.
