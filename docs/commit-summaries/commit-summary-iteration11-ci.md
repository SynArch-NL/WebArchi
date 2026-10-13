# Commit summary: iteration 11, CI on pull requests only

## Scope

Workset 13 of iteration 11, asked for by the user on 2026-10-13: the CI runs on GitHub used up the minutes of the plan too fast. Two things: the workflow no longer runs on pushes, only on pull requests, daily, and by hand; and an assessment of which smoke runs GitHub still needs when the smoke tests ran on the development environment already.

## The figures

From the runs of iteration 10 (`gh run list`, `gh api .../jobs`): a run took about 13 billable minutes, `checks` 5.7 (the unit tests 3.2 of them) and `integration-smoke` 7 (starting the stack 2, the smoke suite 1, installing Chromium 0.7, the GUI tests 2.5). Every push to the iteration branch with its pull request open ran twice, as `push` and as `pull_request` on the same commit: 26 minutes per push, about 180 minutes on the busiest day, plus 13 for the daily run.

## Main changes

- **`.github/workflows/ci.yml`:**
  - `on.push` is gone; `pull_request` names its events (opened, synchronize, reopened, ready_for_review), with the daily schedule and `workflow_dispatch` as before;
  - `checks` does not run in the daily run (`if: github.event_name != 'schedule'`): its code is the code of the last pull request, and only HealthyData is new then;
  - `integration-smoke` runs after green checks on a pull request that is ready for review, and daily on its own (`if: always() && (schedule || checks succeeded) && not a draft`). A draft pull request gets the checks only.
- **`docs/testing.md`, "CI":** the triggers, and the assessment "What GitHub still runs when the smoke tests ran locally": per step whether it still runs on GitHub and why. The local runs before a merge (`pnpm check`, the smoke suite, and the GUI tests on a clean stack with HealthyData at `main`, recorded in the commit summary) cover a push; a run on GitHub adds a build from scratch on Linux, HealthyData `main` at the moment of the merge rather than of the local run, the GUI flows on Linux with Playwright's Chromium, and the evidence on the pull request for the review. The daily run stays the only one that notices a breaking HealthyData `main` without a WebArchi commit. The pixel comparison and the measurements stay manual.
- **`docs/development-agreements.md` §11:** the CI jobs with their triggers.

## Decisions

- The saving is about half the minutes of an iteration day: one run per push of a pull request branch instead of two, and 6 minutes less per day.
- Not taken: the GUI tests only when a pull request is marked ready, and the daily run weekly. Both weaken what a run on GitHub adds; the user decides if the minutes still run out.

## Validation

- The workflow file parses (`prettier --check`); its conditions take effect at the next pull request, which is the first run under the new triggers: the push of this branch starts no run, the pull request of the close does.
- `git diff --check` and `pnpm format:check` on the changed files: passed.
- No code changed; no tests were run for this workset.

## Known limitations and follow-up

- The branch protection of `main` (backlog) should require the `checks` and `integration-smoke` jobs of the pull request, so that a merge without a green run stays impossible.
