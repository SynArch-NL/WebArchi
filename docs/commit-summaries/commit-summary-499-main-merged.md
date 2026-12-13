# Commit summary: main merged into the separator of a key's values (#499)

## Scope

This commit merges `main` into the branch of pull request #503. Main now holds pull requests #504 (#450), #508 (#498), and #509 (#501).

## Why

The pull request's CI failed in `apps/app-api/test/reader.test.ts`, in the test "shares one bound of work among the labels of a read, and renders the tree short (#484)". The test took 6.2 s on the runner, past the default timeout of 5 s. Nothing in this pull request touches it. Pull request #509 has since changed that test on `main` (800 labels, and a timeout of 20 s, like the other long tests in that file). Merging `main` brings that change in.

## Changes

None of this branch's own. Git merged without a conflict: #509 changes `packages/core/src/label-expressions.ts` elsewhere than the joins of properties that this branch changes.

## Validation

- `pnpm check`: 5,756 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- No smoke run: no code of this branch changed. The pull request's CI runs the smoke suite.
- HealthyData: no stack ran.

## Known limitations

None.
