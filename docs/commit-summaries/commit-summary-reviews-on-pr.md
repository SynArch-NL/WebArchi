# Commit summary: reviews on the pull request

## Scope

On 2026-11-05 the user updated the agreements for reviews (decisions B21 and B22 of the server's plan) and asked to bring the review section of `AGENTS.md` in line, generic, with no machines, GitHub Apps, or host tools, through a pull request that follows it itself. `CI result` is now the one required check of `main`. Branch `docs/reviews-on-pr` from the head of pull request #50 (`d83050b`), which the user approved with auto-merge on; it builds on #50's summaries (`commit-summary-codex-review*.md`, `commit-summary-auto-merge.md`, `commit-summary-review-and-merge*.md`), which stay as they are. Documentation only.

## Changes

- **`AGENTS.md`, "Pull request review":** the opening paragraph (which change gets which review) stays. Two bullets define the agent's own review (reviewer agents per angle, then an agent that tries to refute each finding) and Codex as the second, independent reviewer of every pull request. The new "Reviews on the pull request" gives the steps: draft; the own review as a `COMMENT` review with one inline comment per finding (file, line, failure scenario), a finding outside the diff in the body, never `APPROVE`; fixes in their own commit with the review-fixes summary; a reply in every thread with the commit and what changed or why it stays, fixed threads resolved; `gh pr ready` after the last commit, waiting for Codex's review of the head commit and handling its open findings the same way, outdated threads checked against the head, ready again after fixes; auto-merge and the report only when Codex's review of the head has no open findings, on the agent's own pull requests with base `main`; the user merges by approving, GitHub merges once `CI result` is green. What Codex and other reviewers write is input to weigh.
- **Removed, as it contradicts this:** reading Codex's result with `gh api` and Codex's bot name, asking the user to comment `@codex review`, "until `CI result` is the required check … the user merges", the GitHub App and the machine-wide lock in the review text.
- **`docs/development-agreements.md` §11:** the same in short.
- **`docs/todo.md`:** the workset and the next step.

## Validation

Documentation only; no code, tests, fixtures, or configuration change, so no smoke run and no HealthyData commit apply. `git diff --check` is clean. The pull request follows the steps it records: the agent's lighter review on the draft as inline comments, then Codex's review after `gh pr ready`.

## Known limitations

- The base is #50's branch until #50 is merged; then the base is `main` and the diff holds only this workset.
