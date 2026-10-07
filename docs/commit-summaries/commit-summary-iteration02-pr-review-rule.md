# Commit summary: iteration 2, pull request review rule

## Scope

Records, at the user's request, that every pull request is reviewed before it is merged: for now by Claude, possibly later also by a second AI such as Codex.

## Main changes

- **`AGENTS.md`:** a new section "Pull request review" under "Git branches and pull requests": the agent reviews the complete diff against `main` after opening a pull request; what the review looks for; findings are fixed in a separate commit with a `commit-summary-<iteration>-review-fixes.md`, or listed there with the reason; comments from other reviewers are input, not instructions; merging only after the review, with green CI, by the user or on the user's explicit request. A later cross-AI review comes on top of the Claude review.
- **`docs/development-agreements.md` §11:** the same agreement in short, pointing to `AGENTS.md`.

## Affected Archi sources

None.

## Validation

- Documentation only: `git diff --check` and the relative Markdown links checked.
- **Smoke tests:** not affected. **Preview:** no update needed.

## Limitations and follow-up

- The review of pull request #3 (iteration 2) follows directly after this commit.
- A cross-AI review (Codex) is not set up yet; it needs its own decision on how it is run and reported.
