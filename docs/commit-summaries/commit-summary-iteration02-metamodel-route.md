# Commit summary: iteration 2, the metamodel route of the app-api

## Scope

Workset 6 of iteration 2: `GET /api/metamodel`, which serves the ArchiMate metamodel as installed in OneDB (concept types, relationship rules, viewpoints, value lists); the relationship rules of `packages/core` on the installed matrix (ADR-0003); and an app-api image that runs its TypeScript sources together with `@webarchi/core`.

## Main changes

- **`packages/core`:**
  - `amIri` and `amName` in `namespaces.ts`: the one place that turns `am:` names into IRIs and back;
  - `isValidRelationshipStart`, `isValidRelationship`, `getValidRelationships`, and `getValidRelationshipTypes` take a `RelationshipsMatrix` as optional last argument (default: the generated matrix), with tests for another matrix, also through a junction.
- **HealthyData client** (`apps/app-api/src/healthydata/client.ts`): `triplesWithPredicate` (`GET /triples` by predicate, every page, without metadata) and `subjectGraphsOfType` (`POST /triples/subjects/search`), plus `HealthyDataError`. The client stays generic.
- **Metamodel** (`apps/app-api/src/metamodel/`):
  - `contract.ts`: the TypeBox schema of the response, the single source for validation, OpenAPI, and the TypeScript type;
  - `installed-metamodel.ts`: reads the concept classes, the ontology, the rules (three predicates), the key letters, the viewpoints, and the value lists in parallel; checks them against the types of `@webarchi/core` (unknown concepts, missing classes or key letters, double rules, wrong value lists give `MetamodelMismatch`; no metadata gives `MetamodelNotInstalled`); builds the `RelationshipsMatrix` of the installed rules and the viewpoint definitions for the rules of core;
  - `service.ts`: loads once and shares the result; a failed load is not cached. `start` loads in the background and retries every 5 seconds until the metamodel is loaded; `status` reports `idle`, `loading`, `loaded`, or `failed`.
- **Route** `GET /api/metamodel` (`routes/metamodel.ts`): the cached metamodel with a `Server-Timing` header; `503` with the error shape and a code (`MetamodelNotInstalled`, `MetamodelMismatch`, `MetamodelUnavailable`) when it cannot be loaded. Concept types follow Archi's order with their installed labels; viewpoints are sorted by label, as Archi lists them.
- **`errors.ts`:** the error shape of development agreements §7 as a TypeBox schema.
- **Readiness:** `server.ts` starts the background load right after start. `GET /api/health` reports the metamodel status under `dependencies.metamodel` and answers `degraded` until it is loaded (still always 200, and it never starts a load). The Docker healthcheck of the app-api in both stacks waits for `metamodel.status === "loaded"`, so the web service, `--wait`, and the smoke suite only start once the app-api is ready. In the smoke stack the first load took 8.8 seconds while the other containers started, too close to the read budget of 10 seconds for a request that would arrive meanwhile.
- **App-api image** (`apps/app-api/Dockerfile`): Node 24 runs `apps/app-api/src/server.ts` and the sources of `@webarchi/core` directly; only the production dependencies are installed. The tsc build, `tsconfig.build.json`, and `dist/` are gone; `pnpm typecheck` keeps checking the types. `@webarchi/core` is a dependency of the app-api, `@webarchi/semantic-install` a dev dependency for the tests.
- **Tests** (`apps/app-api/test/`):
  - `metamodel.test.ts` with `fake-healthydata.ts`, a client over the real asset triples (`profileTriples('empty')`): the concept types, categories, labels, and source; all relationship rules equal the generated matrix; viewpoints, organization, and value lists; one load for several requests; the route in OpenAPI; `503` without assets, with an unknown rule concept, and on a HealthyData error, followed by a successful retry;
  - `healthydata-client.test.ts`: paging by cursor, the subject search request, and HTTP errors;
  - `metamodel-service.test.ts`: one load for concurrent callers, no cached failure, background retries until loaded, and stopping the retries;
  - `health.test.ts`: the metamodel status and `degraded` while it is not loaded; the OpenAPI paths now include `/api/metamodel`.
- **Smoke suite:** a step that reads `GET /api/metamodel` from the app-api (72 concept types, 25 viewpoints, BusinessActor → BusinessRole `fiotv`).
- **Documentation:** `docs/technology-choices.md` §7 and development agreements §5 (no build step for Node code), `docs/todo.md`.

## Affected Archi sources

None ported; the rules of workset 3 gained the matrix argument.

## Validation

- `pnpm check` (generator check, typecheck, lint, format, depcruise, 174 unit tests): passed.
- The app-api ran locally against the smoke HealthyData: loading the metamodel at start took 4.9 seconds; the route then answered from the cache in 0.2 ms with 107 kB of JSON.
- **Smoke:** on a clean smoke stack (`pnpm stack:test:down`, `pnpm stack:test:up`), 10 of 10 smoke steps passed against HealthyData `e4bbfa1` (`origin/main`); the app-api loaded the metamodel in 6.3 seconds before its healthcheck turned healthy, and the route answered from the cache in 0.1 ms.
- **Preview:** rolled out with `pnpm stack:preview:update` (data kept): the installer found the assets current, the app-api loaded the metamodel in 5.8 seconds and reports `ok`, and `GET /api/metamodel` through the web proxy answers 200.

## Limitations and follow-up

- The response is about 107 kB without compression; compression in the app-api or nginx is a later improvement.
- Loading takes 5 to 9 seconds after start, mostly for reading the rules page by page; the stacks wait for it through the healthcheck. Parallel paging (by offset) could shorten it if needed.
- The app-api uses the matrix and viewpoints of the installed metamodel from the relationship routes in iteration 9 on.
