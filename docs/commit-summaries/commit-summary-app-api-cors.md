# Commit summary: the app-api's CORS setting for a shell on another origin

## Scope

The second follow-up of the editing package (`docs/todo.md`, "A second shell"), on branch `feat/second-shell-followups`. The web app reaches the app-api through its own origin's `/api` proxy (Vite in development, nginx in the stacks), so the app-api never answered a cross-origin request. A second shell served from another origin cannot call it from a browser without the CORS headers. This workset adds the setting; nothing changes for the web app and the stacks, which leave it empty.

## Changes

- **`apps/app-api/src/config.ts`:** `WEBARCHI_APP_API_CORS_ORIGINS`, a comma-separated list of origins (`https://shell.example,http://localhost:5173`), each the origin of an http or https URL and nothing more (no path, query, or credentials; `*` is refused), each once, in their order; empty by default. Anything else is a `ConfigError`, as the other variables give.
- **`apps/app-api/src/app.ts`:** with origins, `@fastify/cors` (11.3.1, a new dependency of the app-api) answers their requests and preflights: `GET`, `POST`, `PATCH`, and `DELETE`; the request headers `content-type` and `if-none-match` (the image route's ETag); `content-disposition`, `etag`, `location`, and `server-timing` exposed; a preflight cached for 600 seconds; without credentials, as the app-api has no cookies or user sessions yet (decision H). `AppDependencies.config` takes `corsOrigins` as an option, so the tests and the contract generator build the app as before, without CORS.
- **Tests:** `config.test.ts` (the default, the list with spaces, an empty item, and a duplicate, and six values that are no origin); `cors.test.ts` (a preflight and a request of a configured origin with the headers, another origin without them, and no headers and no preflight route at all without origins).
- **Documentation:** `docs/testing.md` (the variable), `docs/todo.md`.

No Archi source was ported.

## Validation

- `pnpm exec tsc` of the app-api, and the tests of `config`, `cors`, and `health`: green (40 tests).
- `pnpm generate:check`: green; the OpenAPI contract is unchanged, as the plugin adds no route to it.
- The stacks and CI do not set the variable; the smoke stack runs without CORS, as before. The read smoke of the branch runs once for all worksets (`commit-summary-second-shell-followups-runs.md`).

## Known limitations and follow-up work

- The setting opens the app-api to a browser on the listed origins without authenticating the user, as every call is unauthenticated until iteration 20 (decision H, finding D1 of the authentication plan). It is meant for a shell on a trusted network, as the preview is; end-user authentication comes before a second shell is used beyond that.
- The web's `/api` proxy stays the way for the web app; the stacks do not pass the variable through. A stack that should serve another shell needs it in its compose file.
