# Commit summary: iteration 5, the read routes

## Scope

Workset 6 of iteration 5: the routes of ADR-0011 on the read layer of workset 5, with their OpenAPI, their reasons of failure, and `Server-Timing` for every request.

## Main changes

- **`apps/app-api/src/routes/read-models.ts` (new):** eight GET routes under `/api/models/:modelId`:
  - the model (moved from `routes/models.ts` and extended);
  - `/tree` and `/tree/:folderId`;
  - `/concepts/:conceptId`, with `/relations` and `/views`;
  - `/views/:viewId`;
  - `/search`.

  Each route has its TypeBox schemas for parameters, query, and responses. A failure answers in the error shape of the app-api: 404 for a missing model, folder, concept, or view, 400 `InvalidSearch`, 500 `StoredModelInvalid`, and 503 `StorageUnavailable`. The search query takes comma-separated lists; an unknown field in `in` is `InvalidSearch`, and a flag other than `true` or `false` is `InvalidRequest`.
- **`GET /api/models/:modelId`:**
  - it answers the model's purpose, properties, metadata entries, and specializations, besides the summary it answered before;
  - the fields of the summary are unchanged, so the import's `location` and the smoke step that follows it still hold.
- **The route parameter is `modelId` everywhere,** the export included (`/api/models/:modelId/export`), because Fastify's router takes one name per position. The URLs do not change; the OpenAPI names the parameter `modelId`.
- **`apps/app-api/src/app.ts`:**
  - every request keeps its HealthyData call log (`onRequest`, through `AsyncLocalStorage`);
  - `onSend` reports it as `Server-Timing: healthydata;dur=…;desc="N calls", total;dur=…`;
  - the health route keeps the header it sets itself;
  - the reader is a dependency of the app, and `server.ts` creates it.
- **`apps/app-api/src/models/contract.ts`:** `ModelIdParams` is replaced by `ModelParams` of the read contract.
- **Tests:**
  - `apps/app-api/test/read-routes.test.ts` (new):
    - the routes through Fastify over HealthyData in memory, with the number of calls in `Server-Timing` equal to the calls that HealthyData received;
    - the contract shapes, and every 404 reason with the path of the request;
    - 400 for an empty search (without any HealthyData call), an unknown field, and an invalid flag;
    - 503 while HealthyData is unreachable.
  - The existing app tests get the reader. The OpenAPI test lists the new paths. The test of the import's `location` now expects the model with its purpose and properties.
- **Smoke suite:** the step "app-api publishes its OpenAPI contract" checks `{modelId}` and the read routes, and `docs/testing.md` says so.
- `docs/todo.md`: workset 6 is done, and workset 7 is next.

## Validation

All stack tests use HealthyData `main` `a896b3c` (`pnpm healthydata:check`: OK).

- `pnpm check`: exit 0 (670 unit and contract tests, plus the performance budgets).
- **Smoke suite** on a clean smoke stack with the new app-api:
  - The first run passed 23 of 24 steps. The OpenAPI step still expected `/api/models/{id}`, which this workset renamed; the step was adjusted.
  - A second run on the same stack passed all 24 steps. The suite also passes on a stack with its imported models.
  - The import's `location` now goes through the read layer.
  - Two read routes on the demo model answer with `Server-Timing` against the real HealthyData: the tree in 10 calls (43 ms in all), and a search in 16 calls (129 ms). The summed duration of the calls is larger than the total, because they run in parallel.
  - The read smoke with every route and the dataset fingerprint follows in workset 7.
- **Preview:** `pnpm stack:preview:update` after the commit. The data and the install variant are kept.

## Limitations and follow-up

- **The view's schema** is the loose one of workset 5.
- **The web** does not call the read routes yet; that is the web iterations (7).
