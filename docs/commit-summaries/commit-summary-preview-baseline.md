# Commit summary: the preview's baseline of edits is recorded

## Scope

Issue #68 of the performance plan (its workset A3, decision 9), on the branch `docs/68-preview-baseline` from `main` at `7004759`. The durations and HealthyData calls of writes and of the reads of a view on the preview, read from its own logs after the user edited a model there, as a report in `docs/measurements/`. Nothing of the web, the app-api, or the preview's data changes.

## Changes

- **`docs/measurements/performance-preview-baseline.md`:** the setup (the preview at the content of `main` after pull request #110, HealthyData `main` `5cd8efb`, the user's 43 edits from a desktop browser and a phone's), what the logs hold and what not (the app-api's `responseTime` per request, HealthyData's audit line per transaction, nginx's answer sizes; no counts of HealthyData calls, which the `Server-Timing` header carries and no log keeps), the results (a write 110 ms, its dry run 42 ms and commit 54 ms; the seven reads after a write; the window of the plan's section 3.1 at 253 ms from the write's start to the end of the view's read, with 7 of 42 next edits inside the window of the edit before them), the comparison with the smoke stack, and the limitations.
- **`docs/measurements/performance-drag.md`:** links the preview's report where it named issue #68.

## Archi sources

None. Nothing is ported.

## Validation

- The logs were read on 2026-11-11 from the three containers of the preview with `docker logs`, joined and summarised by a throw-away script outside the repository: the app-api's `incoming request` and `request completed` lines by request id, HealthyData's `[Audit]` lines of `/triples/transaction` within the time of the user's writes, and nginx's access lines for the answer sizes and the browser family. The two transactions of every write are matched by the audit (43 dry runs and 43 commits for 43 writes).
- The preview's data is unchanged: 19,471 triples before and after the reading (`SELECT count(*) FROM "Triples"` in the preview's PostgreSQL); the reading only reads logs.
- The preview ran HealthyData `main` `5cd8efb` (the stack's own check at its last update) and the app-api of `c8d12b1`, the head of pull request #110, whose tree is that of `main` at `7004759`.
- `pnpm format:check` on the changed files passes. No code changed, so the generator check, typecheck, lint, the unit tests, and the smoke suite are not affected and were not run; no preview rollout is needed.

## Limitations and follow-up

- The counts of HealthyData calls per request are taken from the smoke stack's measurement at the same revision, as the preview's logs do not hold them. A log format of nginx that keeps `Server-Timing` and the request's time would make the baseline readable from nginx alone; not built, as the issue reads the preview as it is.
- The first write of the session took 788 ms with 102 ms in HealthyData's transactions; the logs do not say where the rest went. The budgets of issue #70 should keep an eye on the first edit of a session.
- The client's side of an edit (the release to the write, the network, the redraw) is not in the server's logs; the smoke stack's `pnpm measure:drag` times it.
