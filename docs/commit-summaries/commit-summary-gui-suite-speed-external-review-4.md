# Commit summary: the fourth external review of the parallel GUI suite (#232)

## Scope

This commit fixes the one finding of the external review of 653c345 (`commit-summary-gui-suite-speed-external-review-3.md`). It was that reviewer's last review of the pull request.

## The finding

**P1: a detail of the development environment in a project text.** The commit summary of the build (`commit-summary-gui-suite-speed.md`) said what the machine that runs CI is shared with. AGENTS.md keeps the development environment, its machines among it, out of commit notes.

It held: it could not be refuted.

**Fixed:** the sentence says only that the suite's time in CI is measured on this pull request's runs. The configuration's comment on the workers says "the smoke stack" where it said "the machine's smoke stack".

## Validation

- `prettier --check` and `eslint` of the changed files.
- A change of text alone. There is no test run; the suite's runs are in `commit-summary-gui-suite-speed-external-review-3.md`.
