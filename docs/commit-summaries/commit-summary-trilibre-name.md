# Commit summary: the storage core is called Trilibre

Issue: [#549](https://github.com/SynArch-NL/WebArchi/issues/549).

## Scope

The storage core that WebArchi runs on is called Trilibre, not HealthyData any more. The visible texts take the new name.

## Changes

- `README.md`, `AGENTS.md`, `docs/development-agreements.md`, `docs/testing.md`, `docs/technology-choices.md`, and `infra/docker/README.md`: the name in the text. The README and `AGENTS.md` say that the code, the settings, and the paths keep the earlier name.
- The interface (`packages/texts/src/en.ts`), the messages and OpenAPI descriptions of the app-api, and the messages of `packages/healthydata-client` and `packages/semantic-install`, with the tests that name them. References to the headings of these documents, in comments too. `packages/app-api-client` is generated again.
- The descriptions in the `package.json` files.
- `scripts/lib/healthydata-openapi.mjs`: the comparison of the contract leaves the title of the API's document out, and so does the snapshot. Trilibre changes that title in a pull request of its own; the smoke suite passes before and after it.

## What stays

The messages of the stack scripts in `scripts/`, the names in the code, `HEALTHYDATA_*`, the host names of the stacks, paths and file names, the comments, the semantic assets (a changed asset would be installed again), and the earlier commit summaries, ADRs, and measurements.

## Validation

`pnpm generate:check`, `typecheck`, `lint`, `format:check`, `docs:check`, `depcruise`, and `test` (5,836 passed, 2 skipped) pass. The smoke and GUI suites were not run locally; they run in CI. HealthyData `main` was `52906ef` at the time of the change; no stack test used it.

## Follow-up

- The links and the checkout of the repository follow when it has its new name on GitHub (#549).
