# Commit summary: reads after the freshness and on a return to the window are conditional (#77)

## Scope

Issue #77, workset F9 of the performance plan (`docs/performance-plan.md`, section 4.7), the last of phase F. The branch is `perf/77-conditional-reads` from `main` at `314d37d`.

When a user returned to the window, or a read's 60 s of freshness had passed, everything was read again from HealthyData, even when nothing had changed.

## Changes

- **The token** (`apps/app-api/src/routes/read-token.ts`, new): a SHA-256 of three parts, compared weakly with `If-None-Match`:
  - the app-api's release: its revision and a value of its start;
  - the fingerprint of the model's own triples;
  - the `access` answered to the caller.

  Every write of a model rewrites its own triples, so it changes the token (ADR-0011). A changed grant or level changes the `access` (ADR-0016), and a release or a restart changes the release.
- **The reader** (`apps/app-api/src/models/reader.ts`): `conditional(modelId, unchanged, read)` runs a read whose check of consistency asks, at its first read of the model's own triples, whether the caller holds the answer of that state. If so, the read ends there with `ReadUnchanged`, before any other call. A read refused before it reads the model, such as a search without criteria, asks nothing and still costs no call.
- **The read routes** (`apps/app-api/src/routes/read-models.ts`): the 18 GET routes of a model's content answer through `answerConditionally`. They send the `ETag` with `Cache-Control: private, no-cache` on an answer in full, and `304` without a body when the request names it. Three routes are not conditional:
  - the image of a model, which has the ETag of its bytes;
  - the view's image as a download;
  - the snapshot of a copy, a `POST`.

  The contract names the `304` of each route (`ReadNotModified`), and `packages/app-api-client/openapi/app-api.openapi.json` is generated again. The generated client does not change.
- **The web** changes nothing: it sets no cache mode, so the browser asks again with the `ETag` by itself and gives the read the answer it kept.
- **ADR-0011** records the conditional reads beside the check of consistency they build on.

No Archi source is involved.

## Measurement

A script signed in on a fresh smoke stack and read through the web (`https://localhost:5274`, with gzip), with warm connections. HealthyData was at `origin/main` `f6071c6`. Each read ran ten times in full and ten times with the `ETag` of the answer before. Medians:

| Read | In full (200) | Conditional (304) |
| --- | --- | --- |
| The Layered View | 43.4 ms, 10 HealthyData calls, 34.5 ms in HealthyData, 30,157 bytes | 3.3 ms, 1 call, 2.0 ms, no body |
| The model tree | 26.2 ms, 12 calls, 23.7 ms | 3.0 ms, 1 call, 1.9 ms |
| The model's details | 9.1 ms, 4 calls, 7.2 ms | 2.9 ms, 1 call, 1.8 ms |

An answer in full makes as many calls as before (the tests below).

## Tests

- `apps/app-api/test/conditional-reads.test.ts` (new):
  - four reads (the model, the tree, a view, a search) answer an `ETag` and `private, no-cache`, and answer `304` to it after one HealthyData call, also in its weak form;
  - after a rename of the model, the read answers in full with another `ETag`;
  - a read answered in full reads the model's own triples as often as before: three times for the model, twice for the others;
  - the token changes with the release, the triples, and the access, and is compared weakly.

  Without the `304`, or with an extra read of the model's own triples, they fail.
- `apps/app-api/test/authorization.test.ts`: the owner and a reader of a model get different `ETag`s for it, and the reader the same one again.
- `apps/app-api/test/read-routes.test.ts` is unchanged: a search without criteria still makes no call.
- `tests/integration/smoke-suite.mjs`: a read of the demo model's tree through the web answers a weak `ETag` (nginx compresses it) and `304` to it.

## Validation

- `pnpm check` passed: 3256 unit tests, with 1 skipped, and the performance tests. `pnpm generate:check` is among them.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`:
  - the measurement above;
  - `pnpm smoke:integration`: 153 of 153 steps passed, the new step "web answers 304 to the ETag of an unchanged read" among them;
  - `pnpm test:gui --trace off acceptance quick-edits redraw live-updates read-only touch-shell-views`: 29 passed. The browser revalidates every read there.

## Known limitations

- A read that a write interrupted, and that is repeated, answers the `ETag` of the state it began from. Its answer is then newer than its `ETag`, so the next conditional read finds other triples and answers in full.
