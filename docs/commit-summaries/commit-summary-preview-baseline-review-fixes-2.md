# Commit summary: the external review's finding on the preview's baseline

## Scope

The external review of pull request #111 (issue #68) had one finding, P2: the plan's A3 row marks the workset done while the report takes the counts of HealthyData calls from the smoke stack, and a view's read count varies with the view (nesting, references, label expressions, paging), so the smoke stack's count does not stand for the preview's. Fixed in this commit; nothing is refuted.

## Changes

- **`docs/performance-plan.md`:** the A3 row says that the durations were read on 2026-11-11 and that the counts of HealthyData calls of the preview's own answers are still open under issue #68; section 5 says the same where it names `Server-Timing`.
- **`docs/measurements/performance-preview-baseline.md`:** the introduction and the limitations say that issue #68 stays open for the preview's own counts, and the section on the logs says why the Layered View's 11 calls need not be the preview's views' number: a view's read takes a call per level of nesting and more for its references and label expressions (the plan's section 2).
- **The pull request** refers to issue #68 (`Refs`) instead of closing it. The issue's next step is the user's: read the `Server-Timing` header of one write and one read of a view in the browser's developer tools, or wait for issue #113 to make nginx log it, or accept the smoke stack's counts; the issue carries the options.

## Archi sources

None.

## Validation

- `pnpm format:check` on the changed files passes. Documentation only.

## Limitations and follow-up

- Issue #68 stays open for the preview's own counts of HealthyData calls, as above.
