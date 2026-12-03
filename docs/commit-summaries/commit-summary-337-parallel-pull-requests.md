# Commit summary: AGENTS.md says how parallel pull requests avoid and handle merge conflicts (#337)

## Scope

Issue #337, at the user's request. Five issues of the quality review 2026-12 (#292, #309, #295, #297, #298) are worked in parallel, each on its own branch from `main`, and two pairs of them touch the same files. Nothing in `AGENTS.md` said how to avoid conflicts between such pull requests, or in which order to mark them ready, so that a conflict is not resolved after the external review has looked at a head that cannot merge. The branch is `docs/337-parallel-pull-requests` from `main` at `ce52d8d`.

## Changes

`AGENTS.md`, "Git branches and pull requests", gets a subsection "Parallel pull requests" with three rules:

- **Compare first:** the files each issue will change before parallel work starts, and the files and hunks of each branch before the pull requests are marked ready. Issues that change the same files or lines are worked one after another.
- **Mark ready in order:** a pull request without overlap at once; of overlapping ones, one at a time, the others as drafts until it is merged, then with `main` merged in, their conflicts resolved, and their checks run again before they are marked ready.
- **Merge, never rebase:** `main` reaches a branch by a merge; with `git rerere` enabled in the clone, a resolved conflict is resolved the same way at the next merge.

The subsection is in the project part, outside the shared block, and names no development environment or review tooling.

Outside the issue: the files where every change adds at the same place (the ADR index, the tables of `docs/testing.md`, the `check` script) stay as they are.

No Archi source is involved.

## Validation

- `git diff --check` and `pnpm exec prettier --check` on the two changed files: passed.
- Not run: `pnpm check` and the smoke suite, as the change is a document that no code, test, or script reads. No stack test ran, so no HealthyData commit applies.

## Known limitations and follow-up

- None.
