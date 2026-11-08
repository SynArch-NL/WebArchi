# Commit summary: documentation skips the checks and the smoke suite

## Scope

A pull request that only changes documentation no longer runs the checks and the Docker smoke suite, which took about fifteen minutes for a change of text.

## Changes

- `.github/workflows/ci.yml`: a job `changes` classifies the changed files (`docs/**` and Markdown are documentation). `checks` runs only for code, and the smoke suite needs both. `CI result` needs `changes` too, and allows the skips only when `changes` succeeded and found no code; a failure or cancellation stays red, and so does a failed `changes`.
- `scripts/lib/ci-workflow.test.mjs`: the judgement for documentation only, a failed `changes` job, and the new needs.
- `docs/testing.md`, "CI": the rule.

## Validation

- `vitest run scripts/lib/ci-workflow.test.mjs`: 21 tests pass. Prettier and ESLint are clean on the changed files.
- The workflow itself runs on this pull request.

## Known limitations and follow-up

- The daily run and runs by hand always run in full.
- `docs/todo.md` is not updated: this is not a workset of the project.
