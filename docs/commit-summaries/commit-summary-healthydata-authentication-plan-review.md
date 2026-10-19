# Commit summary: review of the HealthyData authentication plan

## Scope

Documentation only, on branch `docs/healthydata-auth-impact`. `docs/healthydata-authentication-plan.md` of 2026-10-18 was checked against the code and extended with HealthyData's additions of 2026-10-19 (HealthyData pull request #31, second commit).

## Changes

- Corrections in sections 2, 3 and 4: `probeHealth()` bypasses `send()`, so the bearer header belongs in `createHealthyDataApi` (and as a constructor option of the installer's `HealthyDataClient`, which the smoke suite and the storage measurement build themselves); the test fakes that check the token header; the smoke suite's use of the installer client; the HD image's `NODE_ENV=production`, which rules out `AUTH_DISABLED` and means an HD without clients does not start; the whole-text contract comparison.
- Section 1 and 5 and the new section 9: HD's additions (an empty `AUTH_CLIENTS` is a startup error, `authentication.mode` in `/health`, `secretHashes` for rotation, formats for client ids and `x-on-behalf-of`, an idempotent role script with a `psql` variable, readiness confirmation and a suite run against the phase 1 branch before HD merges, deprecations removed only after confirmation) and their consequences for W1 to W5.
- Findings D5 to D9: the HD image's `NODE_ENV`, the installer's shape deletions, nothing parses `/health`, the strict contract check, and the unused HD routes that confirm the scope sets of decision 6.1.
- `docs/todo.md`: pointer to section 9.

## Validation

- Code facts verified with file references in `apps/app-api/src/healthydata/client.ts`, `packages/healthydata-client/src/api.ts`, `packages/semantic-install/src/{healthydata,install,assets}.ts`, `tests/integration/{smoke-suite,read-smoke,measure-storage}.mjs`, `scripts/stack.mjs`, `scripts/lib/{healthydata,healthydata-openapi}.mjs`, `infra/docker/docker-compose.{test,preview}.yml`, `infra/docker/healthydata.Dockerfile`, `.github/workflows/ci.yml`, `apps/web/nginx.conf`, `apps/web/vite.config.ts` and the test fakes.
- No code changed; no tests or stacks run.

## Remarks

- Decisions 6.1 to 6.5 stay open; D5 adds the choice of the HD image's `NODE_ENV` (proposal: keep `production`).
- Section 9 is a dated addendum so the review stays visible; the sections are merged when the worksets are scheduled into the development plan.
