# Commit summary: the review fixes of the preview's baseline

## Scope

The own review of pull request #111 (issue #68), in the lighter form for a documentation change, posted on the pull request as a COMMENT review with seven inline findings and one in its text. All eight are fixed in this commit; none is left.

## Changes

- **The counts of HealthyData calls** (two findings): `docs/measurements/performance-preview-baseline.md` now says that the counts were not read from the preview and why (the agent holds no session there and made no request of its own, as a user of its own would be data on the preview), names the two calls more that the request meeting the expired credential cache makes once per 30 s (the plan's section 2), and says how the preview's own counts can be read, from the `Server-Timing` header in a browser's developer tools. The counts stay the smoke stack's.
- **The comparison with the smoke stack:** the two windows are shown to span almost the same (the smoke stack's write started at the release and its read right after the write's answer, 7 ms between them, against the preview's 40 ms of network), and the view's size is compared by the size per object of the view of 500 in that report, not bytes against objects. "Equal" became "within the spread of the samples".
- **The phone and the desktop:** the setup says the counts come from nginx's log of the browser family, and the limitation says what is not possible, joining those requests to the app-api's durations.
- **The answer size of the views that use a concept:** 0.2 kB, from nginx's log, in place of a dash.
- **The slow first write:** issue #112, opened for the cause, is linked from the report; issue #113, opened for nginx logging the request's time and `Server-Timing`, is linked where the report names the missing counts. Both carry the label `finding`.
- **The host:** the report says the preview and the smoke measurement ran on the same host, without the environment's history.
- **`docs/performance-plan.md`:** the four places that said the preview's durations are not known and that A3 measures them now point to the report (section 1, section 2, section 5, and the A3 row of the worksets table).

## Archi sources

None.

## Validation

- `pnpm format:check` on the changed files passes. Documentation only: no check that runs code is affected.
- The numbers added are from the same reading of the logs as the report's (2026-11-11; the preview at the content of `main` after pull request #110, HealthyData `main` `5cd8efb`).

## Limitations and follow-up

- The counts of HealthyData calls per request remain the smoke stack's until a user of the preview reads them from `Server-Timing`, or issue #113 makes nginx log them.
- The cause of the slow first write is issue #112.
