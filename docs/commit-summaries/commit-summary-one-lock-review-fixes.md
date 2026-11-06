# Commit summary: review fixes of one lock

The fix of the Claude review of pull request #55 (`docs/one-lock`), review 5798700576, the lighter form (a change to the agreements), read by the agent against the user's instruction of 2026-11-06, `.github/workflows/ci.yml`, and the server's lock directory. One finding, fixed:

- **`docs/todo.md` still named the old lock** in the current workset, while the instruction was to leave only `webarchi.lock` there, and `commit-summary-one-lock.md` said otherwise. The line now says "the shared lock", so `git grep` finds the old name only in the regression check of `scripts/lib/ci-workflow.test.mjs` and in commit summaries.

Validation: documentation only; `git diff --check` clean; no smoke run or HealthyData commit applies. Codex's review follows after `gh pr ready`.

## Codex

Codex's review of `59d8f9a` found one P2, not refuted: `docs/todo.md` still said "Last updated: 2026-11-05" while its current workset is of 2026-11-06. The date is updated.
