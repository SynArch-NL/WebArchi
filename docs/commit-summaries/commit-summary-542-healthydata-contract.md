# Commit summary: WebArchi follows HealthyData's request bounds and paged subject reads (#542)

Closes #542.

## Scope

HealthyData's pull request [#247](https://github.com/SynArch-NL/HealthyData/pull/247) (its issue #151) pages `GET /triples/subjects/{subjectValueListId}` and `GET /triples/subjects/{subjectValueListId}/predicates/{predicateValueListId}`. Both routes take a `cursor` query parameter and answer `400` for an invalid one. They return at most `TRIPLE_SUBJECT_PAGE_SIZE` triples (default 10,000) with `nextCursor` when more follow. Without this update, the smoke step "HealthyData's contract equals the snapshot of the generated client" fails against HealthyData `main` as soon as #247 merges.

WebArchi does not call these two routes: `apps/app-api/src/healthydata/client.ts` reads with the cursor-paged `GET /triples` and the subject search.

The same pull request bounds the arrays of a request and the `offset` of `GET /triples`:
- **Items, inserts and deletions.** HealthyData takes at most 250,000 per batch or transaction by default. That is above the largest model WebArchi writes, which its capacity budget of 200,000 triples bounds.
- **Best-effort batches.** At most 100 items. WebArchi sends only `all-or-nothing` batches.
- **`offset`.** At most 100,000 by default. `datasetFingerprint` (`tests/integration/read-smoke.mjs`) paged `GET /triples` by `offset`, in rounds of 16 pages of 100. The read smoke and `pnpm healthydata:fingerprint` use it. On a store of 99,200 triples or more it would ask for an offset above 100,000 and stop with `GET /triples answered HTTP 400`. The smoke dataset is far smaller, so only a run on a larger preview would have shown it. The cursor of `GET /triples` has no bound, and HealthyData `main` serves it already.

## Changes

- `packages/healthydata-client/openapi/healthydata.openapi.json`: rendered with `renderSnapshot` of `scripts/lib/healthydata-openapi.mjs` from the OpenAPI document of HealthyData's branch `feat/151-request-bounds` at `25740f1`. The two subject routes gain the optional query parameter `cursor` and the response `400`; nothing else changes.
- `packages/healthydata-client/src/generated/types.gen.ts`, by `pnpm generate:healthydata-client`: the `query` of the two routes gains `cursor?: string`, and their errors `400`.
- `tests/integration/read-smoke.mjs`: `datasetFingerprint` pages `GET /triples` by cursor, in pages of 1,000, the largest that HealthyData serves, one after the other. It sends no `offset`.
- `scripts/lib/dataset-fingerprint.test.mjs` (new): against a stand-in of `GET /triples` that pages by cursor and refuses an `offset`, the fingerprint reads 2,501 triples in three pages with the right cursors. It reads an empty dataset in one call and stops on an error answer. Both tests fail against the version that paged by offset.
- `docs/development-agreements.md`: the routes table names only the read routes WebArchi uses; it no longer names `GET /triples/subjects/:id` (healthydata-authentication-plan, D9). `docs/testing.md`: the fingerprint pages by cursor.

## Archi

Nothing ported.

## Validation

- **Snapshot.** Compared with `compareSnapshots`: HealthyData `main` at `0585bdc` gives no difference from the old snapshot, and the branch differs only in the two paths above. The snapshot equals `renderSnapshot` of the branch's document byte for byte, and `node scripts/generate-healthydata-client.mjs --check` passes.
- **`pnpm check`.** Generation, types, lint, format, documents, dependency rules, unit tests (5,835 passed, 2 skipped, in 389 files) and performance tests (32 in 7 files).
- **Readiness run against HealthyData's branch.** In one session (`pnpm stack:session`) with `WEBARCHI_HEALTHYDATA_REF=feat/151-request-bounds`, HealthyData at `2ce34b5`: `pnpm stack:test:up`, `pnpm smoke:integration` and `pnpm stack:test:down`. All 169 of 169 steps passed, among them the contract step (13 paths) and the fingerprint by cursor before and after reading (64,957 triples). As `docs/testing.md` says, this says nothing about WebArchi's `main` and is not a smoke run. `pnpm test:gui` was not run: no GUI or app-api code changed.
- **Smoke step of the contract.** It can pass against HealthyData `main` only once #247 has merged. Until then it fails on this branch; after the merge it fails on every other branch until this one merges.
- **Own review.** One reviewer (correctness; tests; documentation), then the author refuted each finding against the code. Fixed here:
  - P2: the fingerprint paged by `offset`, which HealthyData now bounds. The previous version of this summary said WebArchi sends no `offset`.
  - P3: the summary did not say that a validation run against HealthyData's branch was missing.
  - P3: the 250,000 bound is above WebArchi's writes only while the capacity budget stays below it (see below).
  - P3, outside the diff: the routes table named `GET /triples/subjects/:id`, which WebArchi does not use.

## Known limitations and follow-up

- Merge this right after HealthyData #247, and rerun the smoke run of this pull request first.
- An installation that raises the capacity budget (`WEBARCHI_DATASET_TRIPLE_BUDGET`) and HealthyData's `SHACL_MAX_DATA_TRIPLES` above 250,000 also raises HealthyData's `TRIPLE_BATCH_MAX_ITEMS`, `TRIPLE_TRANSACTION_MAX_INSERTS` and `TRIPLE_TRANSACTION_MAX_DELETES`. Otherwise a larger model gets `400` from HealthyData instead of being imported.
- The fingerprint now reads its pages one after the other instead of 16 at a time. It reads 1,000 triples per request, ten times as many as before, so the number of round trips falls.
