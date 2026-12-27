# Commit summary: the tests of the smoke suite's lint rule hold in CI too (#322)

Refs #322. It builds on `commit-summary-322-smoke-suite-modules-review-fixes.md`.

## Scope

Two of the tests of the rule against state beside the steps failed in the checks of pull request #614, and passed locally. Nothing of the rule or of the suite changes.

## Changes

- `scripts/lib/smoke-context.test.mjs`: with `CI=true`, typescript-eslint builds its program once from the files on disk and lints those, not the text that a test gives it. So the tests saw the clean module and no violation. They turn that mode off, as the other tests of a text do (`scripts/lib/typecheck-scripts.test.mjs`). `pnpm lint` lints the files on disk and keeps the mode, so the rule itself held in CI.

No Archi source was ported.

## Validation

- `scripts/lib/smoke-context.test.mjs` with `CI=true` and without it: 16 of 16. Before the change 2 of them fail with `CI=true`, the two that failed in CI.
- `pnpm check` with `CI=true`: green. 7,346 unit tests passed and 2 skipped, and 32 performance tests.
- Not run again: the smoke suite, as only a unit test changes; CI runs it.
