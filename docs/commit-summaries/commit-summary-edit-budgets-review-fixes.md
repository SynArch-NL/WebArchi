# Commit summary: the review fixes of the budgets of an edit

## Scope

The own review of pull request #116 (issue #70), the lighter form, posted on the pull request with two inline findings, both wording. Both are fixed in this commit; none is left.

## Changes

- **`docs/development-agreements.md`, section 9:** the reads after a plain move are counted apart from the write (7 reads with 55 HealthyData calls beside the write's 6, not 61 "after" the move), and the block says what guards what: `pnpm measure:drag` measures and reports without failing, the flows of `quick-edits.spec.ts` guard the first rule, and the other three get a guard with the phase that meets each of them.
- **`docs/commit-summaries/commit-summary-edit-budgets.md`:** the same two corrections.

## Archi sources

None.

## Validation

- `pnpm format:check` on the changed files passes. Documentation only.

## Limitations and follow-up

- None.
