# Commit summary: the review fixes of the label conditions that match in linear time (#500)

## Scope

This commit fixes the one finding of the own review of pull request #502, which reviewed head `c148de7`. It changes `THIRD_PARTY_NOTICES.md` only.

## Review and outcome

The review covered all angles. It confirmed two points: the patterns give the same matches as before, and none of the label renderer's patterns backtracks on adversarial input of about 100,000 characters (the worst single pattern took 2.6 ms, the worst render 8.8 ms).

One finding holds:

- **docs-rules-1 (P3), fixed.** `THIRD_PARTY_NOTICES.md` did not name `packages/core/src/label-patterns.ts`, which now holds the patterns ported from Archi's text renderers. Nor did it name `packages/core/test/label-patterns.test.ts`, which builds `IfRenderer`'s patterns as its reference. The row of `label-expressions.ts` now names both files and the deviation of issue #500.

Two candidates were refuted:

- **A regression makes the run tests hang rather than fail.** The issue's acceptance criteria ask for a bound by size rather than by wall clock, and `commit-summary-500-linear-label-conditions.md` records the trade-off.
- **The header's wording about where `[^:]*` stops.** It is loose, but the pattern stays linear.

## Validation

- `pnpm docs:check` and Prettier pass.
- HealthyData: no stack ran.

## Known limitations

#501, as before.
