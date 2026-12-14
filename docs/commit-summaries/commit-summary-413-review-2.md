# Commit summary: the own review of the fix for a drag whose folder's read fails (#413)

## Scope

The own review of fix commit `cc9b79c` of pull request #514. This summary records the review, and the result of the full check that the fix commit could not yet name. It changes no code.

## Review and outcome

No finding.

- **What the fix does:** the drag now ends on the condition that renders its handle. The rows shown are none while the folder's read failed, and a row shows its handle when the user can edit and the item can move. So the drag ends however the handle goes, also when the read fails.
- **The states that come from the rows shown:** the empty and loading states now read the rows shown instead of the items. While the read failed, the error is shown before either of them, so neither changed.
- **The test:** the new test fails without the fix, and also when the effect reads the items instead of the rows shown.

## Validation

- `pnpm check` at `cc9b79c`: 5,779 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- The fix agent's smoke run on a fresh stack, HealthyData `7befee5`: the integration smoke passed 169 of 169 steps, and `touch-shell-model.spec.ts` passed.

## Known limitations

None new.
