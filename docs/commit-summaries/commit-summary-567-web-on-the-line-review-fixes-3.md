# Commit summary: the third review fixes of the web on the one line, and the owner's answers (#567)

Refs #567. The third review of pull request #675 looked at [the second review fixes](commit-summary-567-web-on-the-line-review-fixes-2.md). It found nothing wrong in the code, and left two small findings. The owner answered the two questions that were open on the issue. Only a test and documents change.

## The review

- **A Redo had no test** (w-2). An edit whose question is answered waits until the Undos and Redos before it are over. The test in `apps/web/test/asideEdits.test.tsx` held that for an Undo only, and holds it for both now. With the rule limited to an Undo, the case of the Redo fails.
- **A limitation left out a case** (w-1). ADR-0014 and the summary of the second fixes said that a conflict always tells of what a view does not show of an Undo. It does not for a container: a Delete from View of it that waits also takes along what the Undo put back in it unseen. Both name the case now. It is no work for later: it needs an object that lost its concept in the model tree, an Undo of that from another tab, and a delete that waits meanwhile, and an Undo of the delete brings all of it back.

## The owner's answers

Both are of 2026-12-30, and as the pull request builds them. ADR-0014 and [the summary of the second part](commit-summary-567-web-on-the-line.md) name the owner now, where they said that the answer was open.

- The edits of two open views are stored in one line, in the order in which the user makes them.
- A copy made while a question of its view is open holds what is stored, and does not wait for the answer.

## Archi

Nothing ported.

## Validation

- `pnpm check`: green. 474 test files, 9,660 tests passed and 4 skipped; performance suite: 7 files, 32 tests.
- The smoke suite and the GUI suite did not run, as no code changed. The pull request's CI ran both in full for this commit, with Trilibre `main` at `fd524bf`: green.

## Known limitations

Those of [the second review fixes](commit-summary-567-web-on-the-line-review-fixes-2.md).
