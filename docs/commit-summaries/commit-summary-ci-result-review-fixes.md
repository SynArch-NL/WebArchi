# Commit summary: review fixes of the collecting job CI result

## Scope

The fixes of the Claude review of pull request #51 (`ci/ci-result`), review 5783977767: the full form, as the change is to CI, by the code review skill at high effort. That run had no verifying pass, so the agent tried to refute each of its five findings itself first. Three survived and are fixed; two are not.

## Changes

1. **Every needed job is judged** (findings 1 and 5): the step judged `checks` and `integration-smoke` by name, while the test only asserted that `needs` lists every job, so a third job added to `needs` would never have been read. The step now takes `join(needs.*.result, ' ')` and fails on any result but `success`; on the daily run one `skipped`, that of `checks`, is allowed. It prints `toJSON(needs)` for the log, and fails when there is no result at all.
2. **The test runs the step as GitHub does** (finding 4): `bash --noprofile --norc -eo pipefail`, no longer `bash -e`. Two tests added: a third job's result is judged without an edit of the step (green, red, and a second skip on the daily run), and no result at all is red.

## Not fixed

- **Finding 2, the draft flag from the event payload:** a re-run of a run that started while ready says `draft=false` after the pull request went back to draft; GitHub merges no draft and turns auto-merge off on the move, so the green cannot merge anything.
- **Finding 3, `always()` on a cancelled run:** with `!cancelled()` the job would be skipped on a cancelled run, and GitHub counts a skipped required check as passed; the red check on the superseded commit and the short job on the runner are the cheaper side, and `if: always()` is what the user asked for.

## Validation

`pnpm exec vitest run --project scripts scripts/lib/ci-workflow.test.mjs`: 9 of 9. `pnpm format:check` and `pnpm lint`: clean. The draft and ready runs on GitHub are recorded in the pull request's conversation and in the next summary of this branch.
