# Commit summary: the external review's finding on the budgets of an edit

## Scope

The external review of pull request #116 (issue #70) had one finding, P2: calling the first write of a session "outside" the settled-time budget exempts it, where decision 3 of the plan exempts nothing, so issue #112 could close without the first edit meeting the budget. Fixed in this commit; nothing is refuted.

## Changes

- **`docs/development-agreements.md`, section 9:** the first write of a session is described as not meeting the budget today (1.04 s on the preview, 0.79 s of it the write, against 0.1 s for the writes after it), with issue #112 finding the cause and the budget holding for that write as for every other. The view of 500 objects is not "outside" the time either: the time is set for a view of Archisurance, as decision 3 says, and the view of 500 objects gets its own with phase D.
- **`docs/commit-summaries/commit-summary-edit-budgets.md`:** the same wording.

## Archi sources

None.

## Validation

- `pnpm format:check` on the changed files passes. Documentation only.

## Limitations and follow-up

- Issue #112 carries the first write of a session; the budget stands for it.
