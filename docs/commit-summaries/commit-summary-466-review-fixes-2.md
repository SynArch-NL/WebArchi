# Commit summary: the second review fixes of the GUI checks after the reads (#466)

## Scope

The two findings of the second own review of pull request #472, of its fix commit `8ebaf9c`. Both were P3 and both are fixed here. GUI test support only; no product code.

## Changes

- `tests/gui/specs/quick-edits.spec.ts`: `dragOnceTaken` gives `toPass` the suite's 20 s limit for a wait. Without it, `toPass` has no limit, so a view that never takes the drag would fail at the test's 90 s timeout, as a timeout, instead of at the drag.
- `tests/gui/support.ts`: `readsAfterEdits` counts a view read answered 304 Not Modified as answered, as it does a 2xx. The view's reads answer conditionally, and a spec that routes nothing keeps the browser's cache.

## Validation

- The type check of `tests/gui`, ESLint and Prettier on the two files: clean.
- No GUI run in this round. The change only bounds a retry that already passed, and widens which answers end a wait. The pull request's CI runs the GUI suite.
- HealthyData: unchanged from the previous round, `7befee5`.

## Known limitations

None new.
