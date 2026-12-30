# Commit summary: an answered edit that a refused Undo drops (#567)

Refs #567. The review of the pull request against its issue and the recorded decisions (#592) had three findings on pull request #675, after [the third review fixes](commit-summary-567-web-on-the-line-review-fixes-3.md). None was refuted, and all three are fixed.

## The findings

- **An answered reconnect was drawn, although it was dropped** (P2). A view asks its warning behind another tab and steps aside. An Undo is made in the view in front, and its answer takes a while. The user goes back and answers Yes, so the reconnect waits for that Undo. The Undo is refused and drops it, with a message. The reconnect went on with the answer all the same: nothing was sent, but the view drew it until the next read. The question of an edit that was dropped by then has the answer that chooses nothing now (`ask` in `apps/web/src/views/viewEdits.ts`), as it has when the edit is dropped before the user answers. It was the same when the Undo was done and changed what the reconnect was made on, while it waited itself for an edit that still read. So the rule holds for both ways, for every question, and in both shells, and no edit has to look for it. The other edits that ask looked again before they drew or sent something, and did nothing wrong.
- **Two random tests had a timeout of their own** (P2), of 20 s, against `docs/testing.md`, and below the 60 s that every test of the web has. They have none now (`apps/web/test/lineOfTwoViews.test.tsx`).
- **The summary of the third review was named as one without findings** (P1), and named no Trilibre commit. It is `commit-summary-567-web-on-the-line-review-fixes-3.md` now, with the commit.

## Tests

In `apps/web/test/asideEdits.test.tsx`, the test that the question closes has a second case, in which the user answered before the refusal, and a new test has the Undo that is done and changes what the reconnect was made on. Both hold the reads, and look at the line of the connection. Without the fix both fail.

The agent's own review of the fix had one finding (P3): that second way was in no text and no test.

## Archi

Nothing ported. Archi has no edit that waits.

## Validation

- `pnpm check`: green. 474 test files, 9,661 tests passed and 4 skipped; performance suite: 7 files, 32 tests. After it came the test of the second way and the words of a comment; for these the lint, the typecheck, `pnpm docs:check`, and the two test files ran again, all green.
- The smoke suite and the GUI suite did not run again, as this changes only what becomes of an answered edit that is dropped. The pull request's CI runs both in full, with Trilibre `main`, which was at `fd524bf`.

## Known limitations

Those of [the third review fixes](commit-summary-567-web-on-the-line-review-fixes-3.md).
