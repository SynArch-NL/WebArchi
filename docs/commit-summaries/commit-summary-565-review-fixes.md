# Commit summary: the review fixes of the tests that a busy machine fails

Refs #565, pull request #572. It builds on `docs/commit-summaries/commit-summary-565-tests-wait.md`.

## Scope

The findings of the agent's own review of pull request #572: six, two P2 and four P3, all fixed. Tests, comments, and documents only.

## Findings and what changed

- **Limits below the new default** (P3): the 20 tests and blocks of tests that named 20 s, and the 14 hooks that named 30 s, name none now, in 28 files of `apps/app-api/test/`. One test of `reader.test.ts` that took about 30 s at a load of 70 has 60 s, with the reason.
- **Comments that explained a limit by the old default** (P3) in `health.test.ts`, `reader.test.ts`, and `upload-reading.test.ts` say what holds now.
- **`docs/testing.md`** (P2, P3): the rule that a limit says why it differs is for a new one, and the older ones are named as they are; and a figure that is nested before the rules have been read is nested, only without Archi's question.
- **The first commit summary** (P2, P3) described the change as it was before its second commit, and had two wrong numbers. It is corrected there. What the web does when the rules come late is #575 now.

## Archi

Nothing ported.

## Validation

- `pnpm check` passes, with 5,839 unit tests (2 skipped) and 32 performance tests.
- Not run: the smoke suite and the GUI tests, which the pull request's CI runs. No Trilibre commit was tested in this round (`main` was `0c7ab0c`).

## Findings not fixed

None.
