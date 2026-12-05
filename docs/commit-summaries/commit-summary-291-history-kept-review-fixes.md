# Commit summary: the review fix of the decision record of #291 (#291)

## Scope

The light review of pull request #395 (issue #291), "Claude review": one reviewer on the documents and the factual statements, then a refutation by recounting. One finding (P3) holds; it is fixed here.

## Fix

- **The count of references to rewritten commits.** `commit-summary-291-history-kept.md` said that the documents refer to commits in the rewritten range "about 200 times"; that was the number of distinct commits. It now says 341 references to 207 commits. The decision and its reason do not change: the references that would break are more, not fewer.

## Not fixed

Nothing.

## Validation

- Recounted at the head: the backticked hashes in `docs/` and `AGENTS.md` that resolve to commits from 2026-10-30 on are 207 distinct commits, referred to 341 times.
- `pnpm docs:check` and the formatter on the changed files. No code changed: no tests, smoke run, or HealthyData commit.

## Known limitations and follow-up

As in `commit-summary-291-history-kept.md`.
