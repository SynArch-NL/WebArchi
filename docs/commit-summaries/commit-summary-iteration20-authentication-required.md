# Commit summary: iteration 20, workset 4b, authentication required

## Scope

Workset 4b of iteration 20 (end-user authentication, authorization, and HTTPS; ADR-0016; the plan's sections 2.4, 2.5, and 4), on branch `iteration20`, the third workset of pull request B, on the sessions of workset 4a: every route of the app-api but `GET /api/health`, `POST /api/session`, and `GET /api/docs/openapi.json` refuses a request without a session with `401 Unauthenticated`, and every host-side caller signs in in the same commit, so that no commit leaves a suite red: the smoke suite with the read and operations smokes, the eight measurement and fixture scripts, and the GUI tests through a storage state. The session routes also join the OpenAPI contract and the generated client, which workset 4a had left out.

## Refinement of this workset

- **The public routes are a fixed list for now** (`isPublicRoute` in `access/authentication.ts`: the health route, the login, the OpenAPI document, and the CORS preflight). The declaration per route in its schema, fail-closed with the route-table test, is workset 6a's, where the levels and roles need it; a list of three routes needs no mechanism yet.
- **The login helper lives with the scripts' other helpers,** `scripts/lib/app-api-session.mjs` with its unit test, not at the plan's `tests/integration/lib/session.mjs`: vitest's `scripts` project runs the tests there, and the helper reads the smoke stack's fixed admin from `app-api-secrets.mjs` next to it. The plan's row is corrected.
- **The helper wraps the process's `fetch` once** (`installSession`), so that the read smoke, the operations smoke, and the measurements, with their forty-odd calls to the app-api, need no session of their own: a call to the app-api's `/api/…`, through the web's `/api` included, carries `Authorization: Bearer …` unless it is the login, carries its own `authorization` or `cookie` header, or is marked `anonymous()` (a header the wrapper removes). One session per process is what every caller has. The token is taken at the first call that needs it, waiting while the app-api's start still creates the first admin (`503 NoUsers`), and `renew()` signs in again after the suite's "sign out everywhere" ended the admin's sessions, its own included.
- **The GUI tests take the cookie, as the browser will,** not a bearer token: the global setup signs in through the web with the cookie form and writes the cookie as a Playwright storage state (`test-results/gui-auth/admin.json`), which every browser context and the `request` fixture load. A test's own mutation through `request` sends the web's origin (`MUTATION_HEADERS`), because `APIRequestContext` sends no `Origin` and the app-api refuses a cookie mutation from any other origin; the browser's own requests carry it anyway.
- **The admin's credentials are written twice:** in `scripts/lib/app-api-secrets.mjs` and in `tests/gui/auth.ts`, because the GUI tests' TypeScript cannot import the untyped `.mjs` under `strict`; the secrets' unit test keeps them equal, as `AUTH_CLIENTS` is kept equal to its helper.
- **The contract generator registers the session routes** with stub dependencies whose handlers never run, so that `/api/session`, `/api/session/password`, and `/api/session/end-all` are in `packages/app-api-client`'s snapshot and types for the second shell (the plan, section 4, "the second shell gets the bearer header … from workset 4a"; it gets them here).
- **The development web is unusable until workset 7:** it has no login page, so every call of the application answers `401` on `pnpm dev`; the development app-api keeps working for the scripts, which sign in as the smoke stack's admin (its HealthyData is the smoke stack's). Documented in `docs/testing.md`, "Local development".

## Changes

- `apps/app-api/src/access/authentication.ts`: `isPublicRoute`; a request without a token answers `401 Unauthenticated` with `WWW-Authenticate: Bearer` on every other route.
- `apps/app-api/test/session-routes.test.ts`: the edit without a session answers `401` (the system actor acts outside requests only); a test over five routes without a session, the health route, the OpenAPI document, and the login; the tests' own reads sign in.
- `scripts/generate-app-api-client.mjs`: the session routes in the contract; `packages/app-api-client/openapi/app-api.openapi.json` and `src/generated/app-api.ts` regenerated.
- New `scripts/lib/app-api-session.mjs` (`signIn`, `installSession`, `anonymous`, `ANONYMOUS_HEADER`) and `app-api-session.test.mjs` (the login with the `NoUsers` wait and the refusals; the wrapper signing calls to the app-api and to the web's `/api` once, leaving the login, a call with its own credential, an anonymous call, and another host alone; `renew` and `uninstall`).
- `tests/integration/smoke-suite.mjs`: `installSession` for the whole suite; the actor step creates with the token and refuses a create without a session; the refusals step tries three routes without a session (`401`) and the two public ones (`200`); the end-all step renews the suite's session.
- `tests/integration/make-formatting-model.mjs`, `measure-exchange.mjs`, `measure-key-rename.mjs`, `measure-mutations.mjs`, `measure-reads.mjs`, `measure-restore.mjs`, `measure-storage.mjs`, `measure-validation.mjs`, and `scripts/record-web-fixtures.mjs`: `installSession` after their app-api address.
- New `tests/gui/auth.ts` (`WEB_URL`, `WEB_ORIGIN`, `SMOKE_ADMIN`, `ADMIN_STORAGE_STATE`, `MUTATION_HEADERS`); `tests/gui/global-setup.ts` signs in and writes the storage state; `tests/gui/playwright.config.ts` loads it (the compare and measure configurations spread it); `tests/gui/support.ts` and the specs `validator`, `acceptance`, `properties-manager`, `clipboard`, `templates`, `library`, and `compare/archi-images` send the origin on their mutations through `request`.
- `scripts/lib/app-api-secrets.test.mjs`: the GUI tests' admin equals the helper's.
- Documentation: `docs/testing.md` (the smoke suite's session, the three smoke rows, "The app-api's end users", the GUI tests' storage state, "Local development"), `docs/end-user-authentication-plan.md` (the helper's path in the row of workset 4b). The commit summaries of worksets 3 and 4a now say that their stack run is recorded in the summary of the workset during which the smoke lock became free, not "the next".

## Archi sources

None.

## Validation

- `pnpm typecheck` (the GUI tests included), `eslint` on `apps/app-api`, `scripts`, `tests/integration`, and `tests/gui`, `pnpm format:check`, `pnpm depcruise` (647 modules, no violation), and `pnpm generate:check` after the client's regeneration: clean.
- `vitest run apps/app-api scripts/lib` on 2026-10-31: the session routes (13 tests, the refusal and the public routes included) and the scripts (232 tests, the helper's 5 and the secrets' 4 included) pass.
- **Not performed yet:** the smoke suite and the GUI tests on the smoke stack, which this workset changes most. The machine-wide smoke lock has been held by another session's run for the whole of worksets 3 to 4b, and pull request A's CI waits behind the same lock. Both runs follow on a clean smoke stack with HealthyData at `main` as soon as the lock is free and before pull request B is ready, and are recorded, with the HealthyData commit, in the commit summary of the workset during which they ran. Until then the wrapper's behaviour on the real suite (the web's `/api` prefix, the `renew` after end-all) and the storage state in a real browser context rest on the unit tests and on Playwright's documented behaviour of `storageState` for the `request` fixture.
- No HealthyData change; no preview rollout (pull request B).

## Known limitations and follow-up

- The public routes are a list, not declarations; workset 6a brings `schema['x-access']`, fail-closed, with the route-table test, and workset 6b the 401/403 matrix.
- The web has no login page until workset 7: the development web answers `401` for every call meanwhile, and the smoke and preview webs serve only the GUI tests (through their storage state) and the smoke suite.
- Every signed-in user may read and edit every model until workset 6a.
- The measurements and fixture scripts sign in as the smoke stack's admin; they run against the smoke stack only, as before.
