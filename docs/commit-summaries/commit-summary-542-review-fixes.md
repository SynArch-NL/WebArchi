# Commit summary: the review fixes of WebArchi following HealthyData's request bounds (#542)

Refs #542.

## Scope

The own review of pull request #543 (commit `ab2dcc2d`), and its fixes. The review was one reviewer, covering correctness and regressions, tests, and documentation. The author then tried to refute each finding against the code. Nothing was refuted.

## Findings and fixes

- **P2: the fingerprint paged by `offset`.** `datasetFingerprint` (`tests/integration/read-smoke.mjs`) paged `GET /triples` by `offset`, which HealthyData #247 bounds at 100,000 by default. On a store of 99,200 triples or more, the read smoke and `pnpm healthydata:fingerprint` would have stopped with `400`.
  - Fixed: the fingerprint pages by cursor.
  - `scripts/lib/dataset-fingerprint.test.mjs` is new. It fails against the version that paged by offset.
- **P2: the summary's claim about `offset`.** The summary said the offset bound is above what WebArchi sends.
  - Fixed: the summary describes the fingerprint and its change.
  - It also says that WebArchi sends only `all-or-nothing` batches.
- **P3: the 250,000 bound.** It is above WebArchi's writes only while the capacity budget stays below it.
  - Fixed: a line under "Known limitations" names the HealthyData settings an installation raises with the budget.
- **P3: no run against HealthyData's branch.** The summary did not say that this run was missing.
  - Fixed: the readiness run was done and is recorded, 169 of 169 steps.
- **P3, outside the diff: the routes table.** `docs/development-agreements.md` named `GET /triples/subjects/:id` as a read route of WebArchi, which does not call it.
  - Fixed: removed from the table.
- **Nit, not fixed:** the summary does not name the maxima of HealthyData's JSON shape. WebArchi does not call `/validation/subjects/*`.

## Archi

Nothing ported.

## Validation

- `pnpm check`: unit tests 5,835 passed and 2 skipped, in 389 files; performance tests 32 in 7 files.
- The readiness run against HealthyData's branch, as in [commit-summary-542-healthydata-contract.md](commit-summary-542-healthydata-contract.md).
