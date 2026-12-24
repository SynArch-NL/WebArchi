# Commit summary: the repository of the storage core is called Trilibre

Issue: [#549](https://github.com/SynArch-NL/WebArchi/issues/549).

## Scope

The repository of the storage core is called `SynArch-NL/Trilibre` on GitHub, not `SynArch-NL/HealthyData` any more. The links, the checkout in CI, and the default address of the clone follow.

## Changes

- `.github/workflows/ci.yml`: the checkout and its token name the new repository. GitHub forwards a link to the old name, but a token for a named repository needs the name it has now. `scripts/lib/ci-workflow.test.mjs` expects both; until now it did not check the repository of the token.
- `scripts/lib/healthydata.mjs`: the default of `HEALTHYDATA_REPO_URL`. An existing clone in `.cache/healthydata` keeps its old address, which GitHub forwards.
- The label `org.opencontainers.image.source` in the four compose files.
- The links in `README.md`, `AGENTS.md`, `docs/development-agreements.md`, `docs/testing.md`, and `infra/docker/README.md`.

## What stays

The names in the code, `HEALTHYDATA_*`, the path `.cache/healthydata`, and the links in ADRs, plans, measurements, and earlier commit summaries.

## Validation

`pnpm format:check`, `lint`, `docs:check`, and `typecheck` pass, and so do the tests in `scripts` (1,047 passed, 2 skipped). The smoke suite runs in CI, and can only pass when the repository has its new name.
