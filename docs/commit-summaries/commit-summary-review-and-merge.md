# Commit summary: the steps of a pull request, Codex's review, and auto-merge (decision B21)

## Scope

On 2026-11-05 the user gave new agreements for reviews and merging (decision B21 of the server's plan) and asked to record them in `AGENTS.md` through a pull request that follows them. This is pull request #50 (`docs/codex-review`), which already held Codex's review; it builds on `commit-summary-codex-review.md`, `commit-summary-codex-review-review-fixes.md`, and `commit-summary-auto-merge.md`, which stay as they are, and replaces what the last of them recorded: the agent no longer turns on auto-merge when it marks a pull request ready, but after both reviews, and not before `CI result` is required. The collecting job itself is pull request #51 (`commit-summary-ci-result.md`). Documentation only.

## Changes

- **`AGENTS.md`, "Pull request review":** the existing section now holds the steps of every pull request, in order: a draft with the agent's own review; `gh pr ready`, which starts Codex's automatic review (👀, P0/P1 inline or "Didn't find any major issues", `chatgpt-codex-connector[bot]`, read through `gh api --paginate` on the comments, reviews, and issue comments); each Codex finding refuted, fixed, or recorded, answered and resolved, with a new Codex review per round of fixes (`gh pr ready --undo`, `gh pr ready`) or the user's `@codex review`; then `gh pr merge --auto --merge`, on the agent's own pull requests with base `main` only and never on the user's, and the report that the pull request is ready. No auto-merge until `CI result` is the required check of `main`; the user merges until then. The agent never gives an `APPROVE` review; the user merges by approving as code owner after the last push; the agent merges by itself only on the user's explicit request. The separate section "Codex review" is folded into these steps, and what said that the user alone merges is gone (the user's account was already replaced by the agent's App in `commit-summary-codex-review-review-fixes.md`).
- **`AGENTS.md`, "Code Review Rules":** three rules for Codex: committed secrets, tokens, or personal data are P0; a generated file that does not match its source (`pnpm generate:check`) is P1; a job in `ci.yml` that can be skipped without `CI result` catching it is P1. The rule on undocumented contract breaks is dropped for the user's examples, to keep three.
- **`docs/development-agreements.md` §11:** the same in short.
- **`docs/todo.md`:** the decision replaces the row of `commit-summary-auto-merge.md`; the next step; the two GUI flows that failed once in this pull request's smoke job with only documentation changed and passed on a re-run.
- **Outside the repository:** the agent's own `~/.claude/CLAUDE.md` has the same rule (step 1 of the user's request), and auto-merge on #50, turned on under the earlier rule, is off again.

## Validation

Documentation only; no code, tests, fixtures, or configuration change, so no smoke run of its own and no HealthyData commit apply. `git diff --check` is clean. The smoke job of `c08f3b3` failed in two GUI flows with only documentation changed (HealthyData moved from `130b04d` to `d9c8f47` in between, its #53, documentation only too) and passed when the job ran again. As a change to the agreements, this gets the agent's lighter review on the pull request, then Codex's review under these steps.

## Known limitations

- The ruleset of `main` requires no check until #51 is merged and the server's operator switches it to `CI result`; until then this repository has no auto-merge.
- Codex had not reacted to #50 by the time of this commit; step 3 then asks the user for `@codex review`.
