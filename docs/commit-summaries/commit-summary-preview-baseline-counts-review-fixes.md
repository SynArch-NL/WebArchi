# Commit summary: the review fixes of the preview's own call counts

## Scope

The own review of pull request #115 (issue #68), the lighter form, posted on the pull request with two inline findings, both wording. Both are fixed in this commit; none is left.

## Changes

- **`docs/measurements/performance-preview-baseline.md`:** the difference between the view's 8 calls and the Layered View's 11 is no longer given a cause; the report names what a view's count depends on and says that which of them this view has fewer of was not established. The table's last column is named for what it holds, the app-api's `total` of `Server-Timing`, and the sentence under it says that the way to the browser and back is not in these numbers.
- **`docs/commit-summaries/commit-summary-preview-baseline-counts.md`:** the same correction of the cause.

## Archi sources

None.

## Validation

- `pnpm format:check` on the changed files passes. Documentation only.

## Limitations and follow-up

- None.
