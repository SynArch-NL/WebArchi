# Commit summary: Codex's findings on reviews on the pull request

The fixes of Codex's review of pull request #53 (`docs/reviews-on-pr`) on `3d0ae7f`: three P2 findings, each checked by the agent first and none refuted; all three fixed in `AGENTS.md`, "Reviews on the pull request".

1. **Draft before the fixes are pushed** (step 5): the steps pushed the fixes while the pull request was ready and moved it to draft only afterwards, so every push ran the smoke suite (`synchronize` on a ready pull request) and `gh pr ready` ran it again. A round of fixes now starts with `gh pr ready --undo`; the pull request is marked ready once after its last commit.
2. **Findings outside the diff** (step 2): they are in the review body only and have no thread to answer; they are now answered in a comment on the pull request's conversation.
3. **Threads of findings that stay** (step 4): only a fixed finding's thread was resolved, so a refuted or deliberately kept finding stayed open and step 6 (auto-merge only without open findings) could never be met. Every thread is resolved after its reply, fixed or not; an open thread means a finding not yet handled.

Validation: documentation only; `git diff --check` clean; no smoke run or HealthyData commit applies. A new Codex review of the head commit follows after `gh pr ready`.

## Second round

Codex's review of `59e5edf` found one more P2, not refuted: `docs/development-agreements.md` §11, the short form of the same rules, still resolved only a fixed finding's thread, marked the pull request ready again after fixes without the draft first, and had no place for findings outside the diff. It now says the same as `AGENTS.md`: findings outside the diff in the review body and answered on the pull request; every thread resolved after its reply, fixed or not; a round of fixes starts with the move back to draft, and the pull request is marked ready after the last commit.

## Third round

Codex's review of `3a84ccf` found one more P2, not refuted: `docs/todo.md` still gave the next step as "the base `main` once #50 is merged", while #50 is merged and #53's base is `main`. The workset line and "Next step" now name #53 through Codex's review of its head commit, auto-merge, and the user's approval, with #50 and #51 merged.
