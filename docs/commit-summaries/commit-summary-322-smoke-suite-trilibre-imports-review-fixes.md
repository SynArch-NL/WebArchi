# Commit summary: the review fixes of the smoke suite's modules on Trilibre and the imports (#322)

Refs #322. It builds on `commit-summary-322-smoke-suite-trilibre-imports.md`. The review of pull request #627, by angle: seven findings, all P3, two of them the same one; each was checked against the code and none was refuted.

## Findings and what changed

1. **A failed import hid what is wrong with the other model** (correctness-1). The list and the exports of the two imported models check the one that is there first (`forEachImported` of `tests/integration/smoke/imports.mjs`), and say after that which one is missing.
2. **The step on Trilibre's audit log was skipped when the step with the certificate of another CA had failed before it made one** (correctness-2, rules-5). It judges the log all the same, with no refusal on purpose, as it did before the split.
3. **A part of the suite could leave the run together with its import, unnoticed by the unit tests** (rules-1). The test takes the functions with steps from the modules, not from the imports of the suite.
4. **Two comments said whose session the patched `fetch` carries as it was before** (rules-2, rules-3): in `tests/integration/smoke-suite.mjs` and `eslint.config.mjs`.
5. **The test of `fetchWithOwnCredentials` tried other hosts only** (rules-4). It tries another scheme and another port of Trilibre's host too, as all services of a stack are on one host.

No Archi source was ported.

## Validation

- Mutations, each failing one unit test: the check stops at the first model that is missing; it says nothing of a missing one; `exchangeSteps` leaves the suite with its import; and the host names are compared in place of the origins.
- `pnpm check` with `CI=true`: green. 7,525 unit tests passed and 2 skipped, and 32 performance tests.
- Not covered by a unit test: the audit step without the certificate of another CA, as it reads a container's log.
- No stack was started for this round: in a run without a failure the steps and their calls are the same. The smoke suite runs in the pull request's CI, with Trilibre at `origin/main` (`337f3a1` as this is written).

## Known limitations and follow-up

- The second half of part 3 and part 4, as the issue has them.
