# Commit summary: iteration 1, timeout in the health tests on a cold start

## Scope

Fixed a flaky unit test structurally. No production code was changed.

## Cause

`apps/app-api/test/health.test.ts` built a new Fastify instance with `@fastify/swagger` in every test. The first, cold build (plug-in registration and JIT) therefore fell within the default timeout of 5 s per test.

Under heavy load on the development machine that ran over: the test file took 11.9 s and one test failed. At rest the whole suite takes 1–4 s, so the problem only showed up sporadically.

## Changes

`apps/app-api/test/health.test.ts`:

- The app is built once per file in `beforeAll`, with an explicit hook timeout of 30 s and `app.ready()`. The cold start therefore no longer falls within a test budget.
- A shared fake HealthyData probe, set per test, replaces the build per test.
- `afterAll` closes the instance.
- The assertions and the coverage (ok, degraded, OpenAPI) are unchanged.

## Comparable paths checked

Only this test file builds a Fastify instance. The other tests are pure and have no cold start:

- `config.test.ts`;
- `healthydata-client.test.ts` (with a fake fetch);
- `apps/web/test/health.test.ts`;
- `scripts/lib/healthydata.test.mjs`.

New app-api route tests follow the same pattern from now on: one app per file in `beforeAll`.

## Validation

- `pnpm check`: typecheck, lint, formatting, depcruise, and test (34/34), passed.
- The test suite was run green several times in a row.
- **Smoke tests:** not affected; no production code, contract, or stack was changed. **Preview:** no update needed.

## Limitations and follow-up

None.
