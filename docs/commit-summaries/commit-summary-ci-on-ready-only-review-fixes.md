# Commit summary: the review fixes of CI on ready only

Refs #154. The own review of pull request #155 at its first commit was the full form for a CI change (correctness, regressions and edge cases, security, tests, documentation and the agreements), and each finding was then checked by an attempt to refute it. One low finding survived and is fixed here. One was refuted: the draft test does not only compare the guard as text, since it compares the whole expression with `toBe` and any edit of it fails.

## Fixed

- **The assessment in `docs/testing.md` still rejected running on `ready_for_review` only.** The sentence now says that this was not taken in iteration 11, and that since 2026-11-20 the whole run is on `ready_for_review` only, for the reason of #154, without weakening what a run adds.

## Archi

Nothing ported.

## Validation

Documentation only: `pnpm format:check` and `git diff --check`.
