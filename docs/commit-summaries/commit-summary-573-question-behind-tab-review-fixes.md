# Commit summary: the review fixes of a question of a view behind another tab (#573)

The own review of the pull request for #573: correctness, security, tests, accessibility, and documentation. Nine findings stood after the refutation, three P2 and six P3; none was refuted.

## Scope

A question of a view behind another tab is told of and opens once the view shows. The review found that the user, who can go on working in another view since then, did not see what they made there; that a dialog lost its modal state when its panel was moved; and that the mark on the tab outlived the question. Four things that the first commit does were held by no test.

## Main changes

- **What the user makes in the view in front shows while the question waits** (P2). The edit that asks held the reads after the edits for the whole model, so a new object was stored and not drawn until the answer. A view now holds no reads while it asks out of sight, neither by the edit that asks nor by those behind it (`hold` and `asksUnseen` of `apps/web/src/editing/EditingContext.tsx`). With ARM's question and the warning before a reconnect, the view that asks shows none of those reads itself, as its edit is under way (ADR-0008), so it keeps the scene of the gesture, and the answer is stored on that. With Archi's New Connection question and the Magic Connector's menu, no edit is under way yet, and the view shows them. A view in sight holds the reads as before.
- **A dialog stays modal when its panel is moved** (`apps/web/src/dialog/useModalDialog.ts`). The dock takes a moved panel off the page and puts it back at once, and the browser then ends the modal state of a dialog in it. The hook sees the dialog come back onto the page and opens it anew. It does not go by the dock's events, as the dock tells nothing when a whole area moves or is split.
- **A dialog that goes with its panel sends no `close`.** The hook takes the attribute `open` away, which is all that the browser leaves of it off the page, and closes nothing. So nobody can take the hiding for an answer, as the change of issue #595 would, which listens to `close`.
- **The mark on the tab belongs to the moment** (`titleView` and `lastingTitle` of `apps/web/src/workbench/layout.ts`). The kept layout has the name of the view alone, and so has the tab that takes the place of one whose view gets a new ID. The first summary says that a tab keeps the words until the view is read; that holds no more.
- **Documents:** ADR-0014 has the reads, the moved panel, and the mark, with what was not chosen. `docs/development-agreements.md` §7 names the exception to the held reads. `docs/testing.md` says where the tests hold what.

## Choices

- **Let the reads go. Chosen,** as it is a small change: a hold names its view, and the holds of a view that asks out of sight do not count. **Not chosen:** a message that what is made elsewhere shows after the answer. A user who sees nothing of a new object makes it again, and has it twice.
- **Watch the page for a moved panel. Chosen,** as it holds for every way in which the dock moves a panel. **Not chosen:** the dock's events of a panel, which do not tell of a moved or split area; and a dialog drawn outside its panel, a change to every dialog.

## Findings not fixed here

- **A question over an open sheet of the touch shell:** the first press on an answer closes the sheet, the second one answers. It is older than this change. ADR-0014 names it as a known limitation, with [#618](https://github.com/SynArch-NL/WebArchi/issues/618).
- **The merge with the change of issue #595** in the same hook waits until one of the two is in `main`. What is left for it is the order of its listeners and the focus within the dialog; the hiding itself sends no `close` any more.
- Found on the way: ARM's question and the Magic Connector's menu may open together, and the press that answers the one closes the other. ADR-0014 names it where it says that the kinds do not wait for each other, with [#619](https://github.com/SynArch-NL/WebArchi/issues/619).

## The other shell

The touch shell shows one view, whose questions end with it, so no view asks out of sight and no panel moves there. The hook of the dialogs is one for both shells.

## Tests

- `apps/web/test/unseenQuestions.test.tsx` (22 tests, from 13): notes made in the view in front before the question comes and while it waits, with an edit that waits behind the question; a view that asks and is changed by someone else, which keeps its scene and is answered on it, or meets the conflict; each of the four kinds that goes with its view and opens again; two kinds that one view asks at once; the kept layout; and a new ID.
- `apps/web/test/modalDialog.test.tsx`: a panel that is moved, moved with its area, and split, with the real dock; the focus after a second opening; and no `close`. `browserDialogs.ts` opens dialogs as the browsers do.
- `apps/web/test/panels.test.tsx` (new): every panel of the dock, through the list of the panels, so that a new one cannot leave it out.
- `apps/web/test/editing.test.tsx`: which reads wait while a view asks out of sight, and once it is in sight again.
- `tests/gui/specs/arm.spec.ts`: the flow with two tabs makes a note in the view in front while the question waits, sees it, and undoes it.
- Twelve one-line changes of the fixes over the four files of unit tests, each of which at least one test fails on: the hold without its view, no read as the question goes out of sight, and no hold after it is back; the moved dialog left as it is, the focus kept anew at each opening, and a `close` as the panel goes; the model tree outside the dock's wrapper; the menu left when its view goes; the count of the questions set to none; the mark kept in the layout, and handed on; and the view that asks showing what is read.

## Validation

- `pnpm check`: green. Unit suites: 430 files, 7,362 tests passed and 2 skipped; performance suite: 7 files, 32 tests. The run before it, on a busy machine, had one failure in a file that this change does not touch: `apps/app-api/test/reads-at-once.test.ts` counted 13 round trips for 25 (#360). It passes alone and in the second run.
- On a fresh smoke stack with Trilibre `main` at `337f3a1`: `pnpm smoke:integration`, 174 of 174 steps, and the GUI specs `arm`, `connections`, and `quick-edits`, 22 flows passed.
- In Chromium, on a page of its own with the real dock, not in the repository: a dialog stays modal, with the focus in it and answered by Escape, after a move to the edge of its area, a move with its area, a split of its area, a floating area, and a drag of the tab in one go from behind another tab; and when its panel goes and comes back within a frame. No `close` was sent in any of these.
- Not run locally: the rest of the GUI suite, which CI runs, WebKit and Firefox, and the comparison with Archi's images (`pnpm compare:archi`), as nothing is drawn in another way.

## Known limitations and follow-up

- While an Undo or a Redo waits behind the question, no open view shows a read, as before: what another tab changed shows once it is made. The user's own gestures are not made then, with a notice that names the view that asks.
- The view that asks is read after each change that the user makes elsewhere, and drops what it read until its edit is made.
- #618 and #619, above.

Corrected by the second review fixes of #573 ([their summary](commit-summary-573-question-behind-tab-review-fixes-2.md)): which of the four questions keep the view that asks from showing the reads.
