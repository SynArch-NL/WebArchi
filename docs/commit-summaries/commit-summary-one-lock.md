# Commit summary: one lock

## Scope

On 2026-11-06 the user phased out the shared `smoke.lock` (decision B23 of the server's plan) and asked to bring `docs/testing.md` and `docs/todo.md` in line: only `/var/lib/ci-locks/webarchi.lock`, with no second lock beside it. Branch `docs/one-lock` from `main` at `e2809f0`. Documentation only.

## Changes

- **`docs/testing.md`, "CI":** the local command takes `webarchi.lock` alone. The transition rule with both locks is gone, and so is the `test -r` before `flock`: the server's lock directory is no longer writable for others, so `flock` cannot create a missing file there. New: a run from before the move to this lock is not repeated, and no run is started by hand on an old branch, as their lock step falls back to a lock of its own without a word.
- **`docs/todo.md`:** this workset, #54 as merged, and the next step without the transition rule.

`scripts/lib/ci-workflow.test.mjs` keeps its check that the workflow does not name `smoke.lock`: it guards against the old lock coming back.

## Validation

Documentation only; no code, tests, fixtures, or configuration change, so no smoke run of its own and no HealthyData commit apply. `git diff --check` is clean, and `git grep smoke.lock` finds it only in that test and in commit summaries, which keep their history.

## Known limitations

- `/etc/claude-code/CLAUDE.md` still has the transition rule on 2026-11-06; the user's instruction of that day goes first, and devbox-ops updates the file.
