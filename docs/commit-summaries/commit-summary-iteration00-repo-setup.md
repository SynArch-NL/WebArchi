# Commit summary: iteration 0, repository setup

## Scope

The technical foundation of WebArchi: repository and documentation, a monorepo with tooling, a minimal app-api and web app that demonstrate the chain web → app-api → HealthyData, two Docker stacks that run HealthyData at the current `main`, a smoke suite, and CI. There is no ArchiMate functionality yet.

## Main changes

### Repository and documentation

- Git repository with an empty initial commit on `main`; this work is on branch `iteration00`.
- `README.md` with purpose, architecture, layout, getting started, environments, documentation overview, and roadmap.
- `AGENTS.md`, `docs/development-agreements.md`, and `docs/technology-choices.md`: the agreements drawn up earlier. Supplemented with what was built: idempotent schema application, local development servers on the smoke HealthyData, ports on `127.0.0.1`, `--confirm` for deleting preview data, and decisions J and L.
- `docs/testing.md`: test layers, commands, stacks, the HealthyData follow mechanism, smoke suite, visual check, and CI.
- `docs/adr/`: index and template, plus two decisions.
  - [ADR-0001](../adr/0001-archi-source-as-submodule.md): `archi-master/` is now a shallow git submodule at upstream commit `fbfa447` of `archimatetool/archi`. The delivered zip copy turned out to be identical to that commit file by file (2,857 files, compared by blob hash).
  - [ADR-0002](../adr/0002-pnpm-workspaces.md): pnpm 12 through corepack.

### Tooling

- pnpm workspaces (`apps/*`, `packages/*`).
- TypeScript 6.0 strict, with among others `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, and `erasableSyntaxOnly`. TypeScript 7 is not yet supported by typescript-eslint.
- ESLint 10 with type-aware typescript-eslint and the react-hooks rules.
- Prettier.
- Vitest 5 (projects `@webarchi/app-api`, `@webarchi/web`, and `scripts`).
- dependency-cruiser with the layer rules from `AGENTS.md`: web ↛ app-api, no database drivers in the app-api, no Node built-ins in browser code, no imports from `archi-master/`, no devDependencies in production code, no cycles.
- `.gitattributes` with LF for all text, `.editorconfig`, and `.nvmrc` (Node 24).
- Version ranges are deliberately wide. pnpm's minimum release age stays active: no exceptions were added for very recent releases.

### `apps/app-api`

- Fastify 5 with TypeBox 1 as the schema source for both validation and OpenAPI 3.1 (`/api/docs/openapi.json`).
- `GET /api/health` returns liveness and the status of HealthyData. The response is always 200; on an outage it reports `degraded` with the cause, plus a `Server-Timing` header.
- An internal HealthyData client (`probeHealth`) with a timeout.
- Validated configuration through environment variables. By default it points to the smoke HealthyData (3011).
- Production image: multi-stage, `pnpm deploy --prod`, runs as user `node`.

### `apps/web`

- React 19 and Vite 8: an application shell with system status (app-api and HealthyData). The view model is separate from React (`health.ts`).
- Light and dark theme, responsive. ArchiMate layer colours as an accent.
- Production image: nginx with SPA fallback and an `/api/` proxy to the app-api.

### Docker stacks and the HealthyData follow mechanism

- `infra/docker/docker-compose.preview.yml` (`webarchi-preview`: 5273/3200/3010/5442) and `docker-compose.test.yml` (`webarchi-smoke`: 5274/3201/3011/5443), each with its own PostgreSQL 16 and HealthyData.
- `infra/docker/healthydata.Dockerfile` builds HealthyData from `.cache/healthydata`. The Node base image comes from the Dockerfile of HealthyData `main`, and the commit is set as the `org.opencontainers.image.revision` label on the image.
- A one-off service `healthydata-schema` applies the idempotent `sql/OneDB Postgres.sql` of `main` on every start. HealthyData's generic example fixtures are not loaded.
- `scripts/lib/healthydata.mjs`, with the scripts `healthydata-sync.mjs` and `healthydata-check.mjs`: the clone follows `origin/main`, and the running revision is compared with `git ls-remote`.
- `scripts/stack.mjs` manages both stacks. `destroy` and `reset` of the preview require `--confirm`. The preview gets a generated mutation token in `.cache/`.

### Tests and CI

- 33 unit tests:
  - app-api: configuration, HealthyData client, health route, and OpenAPI;
  - web: fetch and view model;
  - scripts: Dockerfile parsing, `ls-remote` parsing, and revision comparison.
- `tests/integration/smoke-suite.mjs`: seven read-only steps, with a read budget of 10 s per request. The result is written to `test-results/smoke/stack-smoke.json`.
- `.github/workflows/ci.yml` with two jobs and three triggers (pull requests and pushes, daily at 05:00 UTC against the latest HealthyData `main`, and manually):
  - `checks`: install, typecheck, lint, formatting, depcruise, test, and build;
  - `integration-smoke`: smoke stack and smoke suite, with artifacts.

## Affected Archi sources

Nothing has been ported yet. `archi-master/` is pinned as a submodule at `fbfa4474c414477ce88257c956999fb9efdf9e69`.

## Validation

HealthyData commit for all stack tests: `e4bbfa1` (`origin/main`).

Performed locally, all passed:

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm depcruise` (no violations), and `pnpm test` (5 files, 33 tests).
- `pnpm stack:test:up`: all images built, all services healthy, schema service exit code 0, check `test: HealthyData runs origin/main (e4bbfa1)`.
- `pnpm smoke:integration`: 7/7 passed. HealthyData reports `shacl-engine 1.1.2`, profile `SHACL Core 1.0`, at most 250,000 triples.
- Idempotency: a second `stack:test:up` over the existing volume applies the schema again (exit code 0); the smoke suite stays at 7/7.
- `pnpm stack:preview:update` (first start of the preview): all services healthy. `pnpm healthydata:check` reports `OK` for preview and test.
- `pnpm stack:preview:destroy` without `--confirm` refuses, with exit code 1.
- Visual check of the web app on the smoke stack:
  - desktop in dark and light theme;
  - mobile (375 px) without horizontal overflow (`scrollWidth` = `clientWidth` = 375);
  - loading state ("Checking…");
  - degraded state, with HealthyData stopped: app-api orange and HealthyData red with the cause `getaddrinfo ENOTFOUND healthydata-api`.

Not performed or not yet possible:

- **CI job `integration-smoke`:** requires the repository secret `HEALTHYDATA_REPO_TOKEN` (read access to `SynArch-NL/HealthyData`). Without that secret, the job fails with a clear message.
- **Automated GUI tests (Playwright):** follow from the first screen slice.
- **CI checks from development agreements §11:** the generator check and the HealthyData contract check follow once there are generators (iteration 2) and a generated HealthyData client.

## Limitations and follow-up

- **Secret:** set `HEALTHYDATA_REPO_TOKEN` (fine-grained token, only `contents: read` on HealthyData).
- **Branch protection:** set it up for `main` in GitHub (pull request required, CI green).
- **Node 26 LTS:** switch once it is available. Node 25+ no longer ships corepack, so pnpm is then installed differently in Dockerfiles and documentation (ADR-0002).
- **HealthyData client:** generate it from the HealthyData OpenAPI (`openapi-typescript`/`openapi-fetch`) once the app-api makes real triple calls, including the contract check in CI.
- **Tools from the technology choices not yet added:** knip and Renovate. They follow with the first shared packages.
- **Licence and notices:** the licence of WebArchi itself has not been decided yet. `THIRD_PARTY_NOTICES.md` follows with the first ported part.
- **Next iteration:** the development plan, followed by the semantic foundation (generator Archi → Turtle, SHACL shapes, installation profiles).
