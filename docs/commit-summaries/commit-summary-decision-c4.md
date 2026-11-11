# Commit summary: decision 5 of the performance plan, no answer that carries what it changed

## Scope

Issue #78, the open decision 5 of the performance plan, on the branch `docs/78-decision-c4` from `main` at `54df7ed`. The user decided on 2026-11-11, after phase C was measured (issue #71): C4 is not built. Documentation only.

## Changes

- **`docs/performance-plan.md`:** decision 5 in section 6 records the outcome with its reason (the one read of the view after a move, 53 ms, keeps the budget, and C4 would move the view's calls into the write and change the operations contract for a gain the user does not see); the header of section 4.4 and the C4 workset say that it is dropped.
- **`docs/adr/README.md`:** the row of the plan's decisions names the fifth and its date; the section's heading, which the row's link anchors on, stays.

## Archi sources

None.

## Validation

- `pnpm format:check` on the changed files passes. Documentation only.

## Limitations and follow-up

- None.
