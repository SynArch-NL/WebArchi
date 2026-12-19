# Commit summary: the HealthyData contract snapshot follows HealthyData's paged subject reads (#542)

Closes #542.

## Scope

HealthyData's pull request [#247](https://github.com/SynArch-NL/HealthyData/pull/247) (its issue #151) pages `GET /triples/subjects/{subjectValueListId}` and `GET /triples/subjects/{subjectValueListId}/predicates/{predicateValueListId}`. Both routes take a `cursor` query parameter and answer `400` for an invalid one. They return at most `TRIPLE_SUBJECT_PAGE_SIZE` triples (default 10,000) with `nextCursor` when more follow. Without this update, the smoke step "HealthyData's contract equals the snapshot of the generated client" fails against HealthyData `main` as soon as #247 merges.

WebArchi does not call these two routes: `apps/app-api/src/healthydata/client.ts` reads a subject's triples with the cursor-paged `GET /triples`.

The other bounds of #247 are above what WebArchi sends:
- 250,000 items, inserts or deletions per batch or transaction;
- 100 items per best-effort batch;
- an `offset` of at most 100,000.

## Changes

- `packages/healthydata-client/openapi/healthydata.openapi.json`: rendered with `renderSnapshot` of `scripts/lib/healthydata-openapi.mjs` from the OpenAPI document of HealthyData's branch `feat/151-request-bounds` at `25740f1`. The two subject routes gain the optional query parameter `cursor` and the response `400`; nothing else changes.
- `packages/healthydata-client/src/generated/types.gen.ts`, by `pnpm generate:healthydata-client`: the `query` of the two routes gains `cursor?: string`, and their errors `400`.

## Archi

Nothing ported.

## Validation

- The snapshot was compared with `compareSnapshots`. HealthyData `main` at `0585bdc` gives no difference from the old snapshot. The branch differs only in the two paths above.
- `pnpm check`: generation, types, lint, format, documents, dependency rules, unit tests (5,833 passed, 2 skipped, in 388 files) and performance tests (32 in 7 files).
- The smoke step of the contract can only pass once HealthyData #247 has merged; until then it fails on this branch, against HealthyData `main`, as it will on every other branch after the merge.

## Known limitations and follow-up

- Merge this right after HealthyData #247, and rerun the smoke run of this pull request first.
