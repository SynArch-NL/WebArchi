# Commit summary: CI runs on a pull request only when it is opened or marked ready

Closes #154.

## Scope

CI ran on every push to a pull request branch (`synchronize`) as well as when the pull request was marked ready. A pull request goes back to draft before a push and is marked ready after it, so the same head often got two runs at once: one as a draft, whose `CI result` is red, and one as ready. GitHub counted the newest check suite of the two, which could be the draft's. A re-run of that run reads the same event (`draft=true`) and stayed red, so pull request #153 stayed blocked although its ready run passed. The user decided on 2026-11-20 that CI runs on a pull request only when it is marked ready, not on a push.

## Changes

- `.github/workflows/ci.yml`:
  - The `pull_request` trigger has the types `opened`, `reopened`, and `ready_for_review`; `synchronize` is gone. The daily and the manual run stay. `opened` and `reopened` remain for a pull request that is opened or reopened ready.
  - The job `changes` is skipped on a draft (`github.event.pull_request.draft != true`), so `checks` and `integration-smoke`, which need it, are skipped too, and `CI result` is red for the draft, as before. A draft therefore costs a few seconds of the runner instead of the checks.
  - The comments describe that a push to a ready pull request gets no run: the required check is missing for its new head until it is marked ready again.
- The environment part of the workflow (runners, locks, their variables) is unchanged.
- `scripts/lib/ci-workflow.test.mjs`: tests of the events the workflow runs on and of the draft (every job but `CI result` skipped, and `CI result` red).
- `docs/testing.md` ("CI"), `AGENTS.md` (the project part of "Reviews on the pull request"), and a row in the decision table of `docs/adr/README.md` describe it.

## Archi

Nothing ported.

## Validation

- `pnpm exec vitest run scripts/lib/ci-workflow.test.mjs`: 17 of 17.
- `pnpm check`.
- No smoke run: no code of the application changes. The workflow itself is proven by this pull request's own runs: the draft gets a red `CI result` with the other jobs skipped, and the ready run the checks and the smoke suite.

## Known limitations and follow-up

- A change pushed to a ready pull request without moving it back to draft, such as GitHub's "Update branch", gets no run. Its head stays unmergeable until the pull request is set back to draft and marked ready again; this fails closed.
