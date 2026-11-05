# Commit summary: the collecting job CI result

## Scope

The user's request of 2026-11-05 (decision B21 of the server's plan): before the agent turns on auto-merge, the ruleset of `main` is to require one check, the collecting job `CI result`. GitHub counts a job that its `if:` skips as passed, also as a required check; `integration-smoke` is skipped on a draft pull request, so a required smoke check is green there, and around "ready for review" that green can count for a moment. Branch `ci/ci-result` from `main` at `00904ac`; its own pull request, without auto-merge.

## Changes

- **`.github/workflows/ci.yml`:** the job `ci-result`, named `CI result`, with `if: always()` and `needs: [checks, integration-smoke]`, on the same self-hosted runner. Its one step fails on a draft pull request (`github.event.pull_request.draft`), so the green of a draft's run never counts, and fails when a job it needs did not succeed: failed, cancelled, or skipped. The daily run has no `checks` (its `if:` skips it on a schedule), so it is judged by `integration-smoke` alone; the user allowed the job to skip there, and judging the smoke suite keeps the daily run's result in one check. A run by hand needs both jobs.
- **`scripts/lib/ci-workflow.test.mjs`** (new): reads the workflow with `yaml`, checks the job's name, `if:`, and that it needs every other job (a job added later without being collected fails the test), and runs its step with bash for a ready pull request with green jobs (green), a draft with green checks and the smoke suite skipped or green (red), failed checks with the smoke suite skipped (red), a failed, cancelled, or skipped job (red), the daily run (green or red by the smoke suite), and a run by hand.
- **`docs/testing.md`, "CI":** the job and why it exists.

## Validation

- `pnpm exec vitest run --project scripts`: 278 of 278, the seven new tests included (after `git submodule update --init`, which this fresh checkout lacked; without it the Archi generator tests fail to read `archi-master`, unrelated to this change).
- `pnpm format:check` and `pnpm lint`: clean.
- On GitHub: the draft run of this pull request must end with `CI result` red, the run after `gh pr ready` with it green; recorded in the review summary of this pull request.
- No smoke run of its own is needed for the stack: no stack, app, or test of the suites changes; the pull request's own CI runs the smoke suite once it is ready. HealthyData is not involved.

## Known limitations

- The ruleset still requires no check until the server's operator switches it to `CI result` alone; until then the agent turns on no auto-merge (the user's rule of 2026-11-05).
- A pull request moved back to draft gets no new run (`converted_to_draft` is not a trigger), so its last `CI result` stays; GitHub does not merge a draft and turns auto-merge off on the move, so it does not count.
