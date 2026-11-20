# Commit summary: the API clients are generated and called with @hey-api

Closes #157.

## Scope

Both API clients were generated with `openapi-typescript` and called through `openapi-fetch`. Their maintainer put the project in maintenance mode on 2026-09-19: no more releases and no security fixes. `openapi-typescript` also fails to load with TypeScript 7. Nothing of that project stays: both clients are now generated and called with `@hey-api/openapi-ts`.

## Changes

- **The generation.** `scripts/lib/openapi-client.mjs` generates a client from an OpenAPI document with `@hey-api/openapi-ts` 0.99.0 (a development dependency).
  - It generates the types (`types.gen.ts`), one function per operation (`sdk.gen.ts`), and the fetch client (`client/`, `core/`), which @hey-api bundles into the output. No package of it is needed at run time.
  - Imports carry `.ts`, as the packages run as TypeScript in Node.
  - Every function takes its client as a required argument (`sdk.client: false`), and the file with a shared default client (`client.gen.ts`) is left out. A call without the caller's own client, with its base URL and, for HealthyData, its client certificate, does not compile.
  - The fetch client is third-party code written for looser compiler options than this repository's `exactOptionalPropertyTypes`. Its files get `// @ts-nocheck`, as a package under `skipLibCheck` would; the types and the SDK are checked. ESLint skips the generated folders, and dependency-cruiser's `no-circular` skips the fetch client's own cycle between its types and utilities.
  - The generation is deterministic, and `pnpm generate:check` compares every file of both folders, missing and extra files included.
- **The generators.** `scripts/generate-healthydata-client.mjs` and `scripts/generate-app-api-client.mjs` write the whole generated folder. `scripts/lib/healthydata-openapi.mjs` keeps the snapshot and its normalisation as they were; the snapshot does not depend on the generator, and neither snapshot changed.
- **The clients.**
  - `createHealthyDataApi` and `createAppApi` create the generated fetch client, with the base URL and the caller's `fetch`. HealthyData's keeps `x-on-behalf-of` and the client certificate's dispatcher (ADR-0015).
  - Both set `parseAs: 'json'`: the generated client would otherwise take a response's content type at its word, where openapi-fetch parsed JSON.
  - `HealthyDataApi` and `AppApi` are the generated `Client`.
  - `packages/healthydata-client` and `packages/app-api-client` re-export the generated functions and types. The named types of both packages keep their names; they are now derived from the generated operation types instead of `paths`. The app-api client gains `MetamodelResponse`, which replaces `GetResponse<'/api/metamodel'>` in `packages/editing` and the web's fixture.
- **The error handling keeps its behaviour.** The generated client does not throw where openapi-fetch did:
  - A network failure, a timeout, or an abort comes back as `error` without a `response`.
  - A successful response that is not JSON comes back as a `SyntaxError` beside the response.

  `send` of the HealthyData client turns both into the `HealthyDataError` they were (a failure without a status, and "answered without JSON"). The app-api client gains `answered(result)`, which throws the client's own error for a call without an answer, as a rejected `fetch` would, so that React Query still sees its aborts. `expectData` uses it, and the new `expectOk`, moved there from the web's administration, does too. `packages/editing`, the web's session, and the delete of a model use `answered`, and the app-api's health probe reads a missing response as down.
- **The calls.** The 86 calls of the form `api.GET('/path', { params: { path, query }, … })` became `fn({ client: api, path, query, … })`, by a one-off codemod on the TypeScript syntax tree.
  - The middleware that names the tab's event stream on every write became a request interceptor of the generated client.
  - The model tree's search keeps its own query string: the generated client calls a query serializer only when there is a query, so the call gives an empty one.
- **The tests.**
  - The stub of `packages/editing`'s tests has the shape of the generated client.
  - The test of an actor beyond HealthyData's limits checks the error without a response and the `HealthyDataError` that `send` makes of it.
- **The documents.** `docs/technology-choices.md` (the HealthyData client) and `docs/testing.md` (the contract and its regeneration) describe the generator. `THIRD_PARTY_NOTICES.md` carries the MIT notice of Hey API for the generated fetch client. The plans keep `openapi-fetch` as the record of their time.

## TypeScript 7

A trial generated the app-api client with TypeScript 7.0.2 in a separate installation:

- `@hey-api/openapi-ts` 0.99.0, the latest release, fails as it loads: `ts.SyntaxKind` is undefined, the same move of the compiler API that breaks `openapi-typescript`, although its peer range allows TypeScript 6 and later.
- Its build on the `next` tag (`0.0.0-next-20260930190945`) generates with TypeScript 7.

The move to TypeScript 7 therefore waits for a release of `@hey-api/openapi-ts` after 0.99.0; #140 records it.

## Archi

Nothing ported.

## Validation

- `pnpm check`: generation (both clients current), types, lint, format, dependency rules, 2925 unit tests with the same 1 skipped as before, and the performance tests.
- `pnpm why -r` finds no `openapi-typescript`, `openapi-fetch`, or `openapi-typescript-helpers`, and `pnpm install` gives no peer warning.
- In one session on a fresh smoke stack with HealthyData `main` at `b9b68fa`: `pnpm healthydata:contract` (the contract equals the snapshot), `pnpm smoke:integration`, 151 of 151 steps, and `pnpm test:gui`, 126 of 126.

## Known limitations and follow-up

- TypeScript 7 waits for a release of `@hey-api/openapi-ts` after 0.99.0 (#140).
- `@hey-api/openapi-ts` is before 1.0, so a minor release may change its output; `pnpm generate:check` shows such a change as a diff of the generated folders.
