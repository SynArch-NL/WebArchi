# Commit summary: the review fixes of what is asked for after a waiting gesture (#510)

Refs #510, pull request #559.

## Scope

The findings of the agent's own review of pull request #559: 16 after the refutation, which refuted none of the candidates and added two. Thirteen are fixed here, one of them by taking a part of the change out. Three are older than this change and have an issue each.

The issue's scope now names what the change needs beside the view's own edits: Undo, Redo, and the direct edits; the place of a drop; and questions that nobody can answer any more. The edits of another open view are outside it.

## Findings and what changed

- **A question that nobody can answer any more held back every later edit (correctness-1, P1).** `ask` of `apps/web/src/views/viewEdits.ts` is now the one way in which an edit in the view's order, or a gesture that holds a place in it, asks the user. It answers `none` when the view closes, and at once when the view closed before the question. It covers:
  - ARM's question of a nesting, of a new element, and of a drop: no new relationship, as with None, and the edit is stored;
  - Archi's New Connection question and its warning before a reconnect, and the Magic Connector's menu: nothing is made;
  - the touch shell's questions of a relationship, and `⊕`'s picker, whose place ends with the view unless a choice took it (`apps/web/src/touch/touchConnect.ts`).

  A switch to the other shell closes the view in the same way. The gesture's own read of the view gives up after 10 s, the hard limit of a read, per try (`READ_LIMIT_MS`).
- **Undo and a direct edit overtook a drag behind a drop that reads (correctness-2).** The drop lets them take a turn behind it, as Order ▸ does (`queueStackBehind`).
- **What is under way when the view cannot be read (correctness-3).** For Delete from View (keep children), moves by the keys are reported first and then dropped and counted with the rest, and a drag ends without its result.
- **A copy in another view overtook a direct edit (correctness-5).** `settled` of the view's edits also waits for a turn behind the gestures of other views, and ends that turn as soon as it comes.
- **The turns of the edits of other open views (tests-docs-9)** are gone, with their test and their words in ADR-0014, the comments, and the first summary. The edits of another view reach the command stack as on `main`; an Undo, a Redo, or a direct edit after one of them does wait behind the gesture at this commit, which it does not on `main` (corrected in the second round, `docs/commit-summaries/commit-summary-510-review-fixes-2.md`). An Undo or a Redo waits there no longer since `docs/commit-summaries/commit-summary-510-undo-across-views.md`. The issue does not need them, and with them a question of one view held back every edit of another.
- **Tests that were missing (tests-docs-1, -2, -3, and -5)** are added; see below.
- **ADR-0014 (tests-docs-4 and -8)** says how a drop holds its place: as an edit under way from the drop on, so that the view's reads wait for it, unlike a connection drawn. It also says that the gesture expects the versions of its own read, and why that is accepted; the header of `viewEdits.ts` says so too.
- **The first commit summary (tests-docs-6 and -7)** had a wrong reason for the drop's early place, and three wrong counts of mutations. Both are corrected there.

## Findings not fixed here

- A drag right after an Undo of a shown edit is stored at the wrong place (correctness-4): older than this change, and a design choice for every edit shown at once ([#566](https://github.com/SynArch-NL/WebArchi/issues/566)).
- Undo and direct edits overtake an edit that waits in the view's order without such a gesture, as behind a connection drawn or a delete that is not answered (refute-1): older than this change ([#567](https://github.com/SynArch-NL/WebArchi/issues/567)).
- Moves by the keys under way when a shown edit is refused (refute-2): older than this change ([#568](https://github.com/SynArch-NL/WebArchi/issues/568)).

## Archi

Nothing ported.

## Tests

- `apps/web/test/views.test.tsx`: each question of the classic shell, asked for after the view closed and open as it closes, with the edits and the Undo behind it; a question under Strict Mode, which mounts the view twice; Undo and a format behind a drop that reads; a drop into a group that is dragged meanwhile, and into an object that is deleted meanwhile; a drag and moves by the keys under way when the view cannot be read; the second try of the read, and its time limit; the drag that stays on the screen behind an Order ▸ that is not made; Undo behind two waiting gestures; the stored sizes and the versions of the gesture's own read; and a copy in another view after a direct edit.
- `apps/web/test/touchConnectDropped.test.tsx`: `⊕`'s picker, its questions of the relationship to an existing and to a new element, and the New Connection question for an element that the view shows and for one that it does not, open when the user leaves the view or the classic shell takes it over; and the picker that would open after the view closed.
- Mutations, over the tests named #457, #476, #498, or #510 of these files and `touchMenus.test.tsx`:
  - the questions: asked also in a closed view, 6 tests fail; not ended by the close, 10; not renewed at a second mount, the test under Strict Mode; each of the eight places that ask without `ask`, 1 to 4;
  - the fixes: the drop without its turns, 2; without the end of the moves by the keys or of the drag, 1 each; a copy without its turn, 1; no time limit, 1;
  - the gaps that the review named: a turn per waiting gesture, 2; the versions or the sizes of the read on the screen, 1 each; the drop, or its ARM question, planned on the scene at its turn, 1 each; one try only, 2; the screen going back over a later drag, 1;
  - the first commit's, again: no turn behind any gesture, 17; direct edits, or Undo and Redo, at once, 4 and 13; the rules for a view that cannot be read turned round, 3 and 2; the result not shown at once, 5; the read before the answers, 12; the turns ended as soon as the gesture is sent, 1; the gesture made on the shown scene at once, 33; the drop joining the order after its reads, 9.
- By reading only: the touch shell's warning before a reconnect and its ARM question, which come through the same shared code as the classic shell's; and a change of the user's access, which mounts the touch shell's view again and so closes its questions.

## Validation

- `pnpm check`: green, with `main` at `4b9d50fa` merged in. Unit suites: 389 files, 5887 tests passed and 2 skipped; performance suite: 7 files, 32 tests. A first run on a busy machine failed on one test outside this change, a time limit in `scripts/lib/acme-sidecar.test.mjs`, which passed three times alone; that run was before the merge.
- The smoke suite was not run locally in this round; it runs in the pull request's CI. The Trilibre commit of the smoke run of the first commit is in its summary.
- Not run: the comparison with Archi's images (`pnpm compare:archi`), as this changes no drawing.

## Known limitations and follow-up

- [#566](https://github.com/SynArch-NL/WebArchi/issues/566), [#567](https://github.com/SynArch-NL/WebArchi/issues/567), and [#568](https://github.com/SynArch-NL/WebArchi/issues/568), as above.
- A question that opens in a view behind another tab waits until the user goes back to that tab. The view's edits behind it wait with it, and while a gesture or a drop waits there also Undo, Redo, the direct edits, and a copy; no notice says so ([#573](https://github.com/SynArch-NL/WebArchi/issues/573)).
- The time limit holds for the gesture's own read. The other reads in the order (relationships, a dry run) and the answers of edits have none of their own, as before; since a drop now holds back Undo, Redo, and the direct edits, its read of relationships does so until the connection ends it ([#574](https://github.com/SynArch-NL/WebArchi/issues/574)).
