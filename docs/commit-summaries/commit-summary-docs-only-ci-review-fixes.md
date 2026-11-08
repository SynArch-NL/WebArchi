# Commit summary: review fixes of documentation skipping CI

## Scope

The agent's own review of the pull request that lets documentation skip the checks and the smoke suite: three findings in the workflow, one in the documentation.

## Changes

- `.github/workflows/ci.yml`, job `changes`: `git diff --no-renames`, so a file moved into `docs/` also shows its old path; only Markdown in the root counts as documentation, as tests read Markdown elsewhere (`infra/docker/README.md`, a fixture of the app-api); a base other than `main` runs in full, so a retargeted pull request never keeps a green result from another base.
- `docs/testing.md`, "CI": the rule, and `ci-result` judges the other jobs, not both.

## Validation

- `vitest run scripts/lib/ci-workflow.test.mjs`: the tests pass. The workflow itself runs on this pull request.

## Known limitations and follow-up

- None.
