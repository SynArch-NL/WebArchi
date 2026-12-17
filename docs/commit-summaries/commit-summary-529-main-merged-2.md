# Commit summary: main merged again into the update of minimatch (#529)

## Scope

This commit merges `main` into the branch of pull request #530. `main` now holds pull request #534 (#533), which updates the contract snapshot of the generated HealthyData client to HealthyData `main` `10a60e6`.

## Why

The CI run of `7b5a87b` failed on one smoke step, "HealthyData's contract equals the snapshot of the generated client". HealthyData `main` had changed its contract after #532 (HealthyData pull requests #207 and #208). Nothing in this pull request touches that contract. #534 brings the snapshot back in line, and this merge brings it here.

## Changes

None of this branch's own. Git merged without a conflict.

## Validation

- `pnpm check`: 5,833 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- No smoke run here. The pull request's CI runs the smoke suite against HealthyData `main`. #534's smoke run passed the contract step on HealthyData `10a60e6`.

## Known limitations

None.
