# Commit summary: the preview's own counts of HealthyData calls complete the baseline

## Scope

Issue #68 of the performance plan (its workset A3), on the branch `docs/68-preview-call-counts` from `main` at `89962c7`, after pull request #111 recorded the durations. The counts of HealthyData calls of the preview's own answers, which no log keeps, read by the user from the `Server-Timing` header in the browser's developer tools on 2026-11-11, close the issue. Documentation only.

## Changes

- **`docs/measurements/performance-preview-baseline.md`:** a table with the preview's own counts, one sample each: the write 8 calls, 124 ms in HealthyData of 132 ms; the read of the view 8 calls, 113 ms of 114 ms. The write's 8 are the 6 of a write and the 2 of the credential cache, which this write met; the view's 8 are 3 fewer than the Layered View's 11 on the smoke stack; which of nesting, references, and label expressions this view has fewer of was not established. The introduction, the section on the logs, and the limitations say that the counts come from the preview's answers and are one sample each, no longer that the issue stays open for them.
- **`docs/performance-plan.md`:** the A3 row and section 5 say that the workset is done, with the durations from the preview's logs and the calls from its answers.

## Archi sources

None.

## Validation

- The two values are the user's reading of 2026-11-11 of the `Server-Timing` of one `POST …/operations` and the `GET …/views/…` after it, as the browser showed them (`healthydata` with its call count and duration, and `total`); the agent did not repeat it, as it holds no session on the preview.
- `pnpm format:check` on the changed files passes. Documentation only: no check that runs code is affected, and no preview rollout is needed.

## Limitations and follow-up

- One sample of each; issue #113 makes nginx log the header, after which a reading of many samples needs no hand.
