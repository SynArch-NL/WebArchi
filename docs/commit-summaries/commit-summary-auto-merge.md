# Commit summary: auto-merge after the user's approval

## Scope

On 2026-11-05 the user decided that the agent turns on auto-merge for its pull requests at once, so that the user's approval as code owner is the only step left, and asked to include it in pull request #50 (`docs/codex-review`). It builds on `commit-summary-codex-review.md` and `commit-summary-codex-review-review-fixes.md`, which stay as they are. Documentation only.

## Changes

- **`AGENTS.md`, "Pull request review":** the merge bullet: the merge follows the user's approval as code owner, through auto-merge that the agent turned on, or the user merges, or the agent merges on the user's explicit request.
- **`AGENTS.md`, "Codex review":** marking a pull request ready goes together with `gh pr merge --auto --merge`. GitHub merges once the user approves after the last push and the required checks pass; the agent merges by itself only on the user's explicit request and does not turn auto-merge on for a pull request the user opened; auto-merge stays on through a draft round for a new Codex review, and is turned on again if GitHub turned it off.
- **`docs/development-agreements.md` §11:** the same in short.
- **`docs/todo.md`:** the decision and the workset's summary.

## Validation

Documentation only; no code, tests, fixtures, or configuration change, so no smoke run and no HealthyData commit apply. `git diff --check` is clean. The agent read the diff against the rules it changes (the merge bullet, the Codex section, and the agreements now say the same); Codex's review of the pull request follows under the rule of this branch.

## Known limitations

- The repository setting "Allow auto-merge" was off on 2026-11-05 (`allow_auto_merge: false`); until the user turns it on, `gh pr merge --auto` is refused.
- The ruleset `main-via-pr` requires no status checks (its rules are `deletion`, `non_fast_forward`, and `pull_request`), so auto-merge would merge at the user's approval even with red or running CI. The user adds the two checks of `.github/workflows/ci.yml` as required: "Typecheck, lint, format, architecture, unit tests and build" and "Docker smoke suite against HealthyData main". Until then the agent reports a pull request ready only with green CI, as before.
- Codex's findings do not block a merge (no required thread resolution); the order is kept by the agent reporting a pull request ready only when both reviews are handled.
