# Commit summary: the review fixes of a view that opens (#599, #587)

The findings on pull request #651, after the [change itself](commit-summary-599-view-opened-again.md). Three reviews came before the pull request was opened; what they found is fixed in the commit of the change (`5403536e`) and stands in the text of the first review on the pull request. The separate review then put a choice to the owner, whose answer is `71ea0ffe`. This summary has the findings since then.

## The agent's review after the owner's choice: three P2 and six P3

All hold. Eight are fixed in `2233d129`, with one of the tests in `083def65`.

- **A connection drawn that still read its relationships as its view closed did not count** (P2), so that a nesting in the view opened again added a second connection of the same relationship. Every gesture that takes its place in the order of a view counts from when it is made, unless it only adds objects.
- **Two parts of the rule had no test** (P2): the first look of a view that opens, when its last read counts as fresh, and an edit elsewhere that waits behind a view. Both have tests that fail without them.
- **An open view that dropped a read** left a fitting read under way alone, which no test held (P3). That change is taken out: it reads again, as on `main`.
- **The texts** (P3): which read is started once more after a move or a resize, the package that holds the codes of a refusal, what an open view goes by, and an edit of the closed view that adds objects. ADR-0008, ADR-0014, the header of `modelEdits.ts`, and the commit summary say what the code does.
- **Not fixed: ARM's settings** (P3). Right after a change of them, a view that opens shows with the old ones until the model is read, as an open view does. It is a known limitation in ADR-0014 and in the summary of the change.

## The agent's review of those fixes: one P2 and one P3

It found no fault in the code.

- **Two ways in which a gesture ends that no test held** (P2): a refusal, or a lost answer, that drops it, and a view that takes no change. `32a636e6` has a test of each.
- **The summary had the numbers of the tests from before the merge of `main`** (P3). `fe640119` has those of after it.

## The separate review: one P1 and one P2

- **These fixes had no summary of their own** (P1). This is it.
- **A gesture of another view that waits behind a question out of sight holds every view that opens** (P2), while ADR-0014 said that what waits behind such a question does not count. A drop asks in a view behind another tab, a second view is reading for a drop of its own, an edit in the Properties waits in both, and a drag of the second view waits for that edit. The finding holds, and the decision record was wrong, not the code: ADR-0014 says now that a gesture of another view counts all the same, and why. A test holds it.
  - Leaving that drag out was built and tried first, by following the turns from one view to the next. The agent's review of it found that the second view, closed and opened again, then showed itself without the drag. A second drag of the same object there was stored at once, and after the answer the first one was stored over it, without a message. That is what #587 is about, so it was not kept.
  - What the rule costs is seldom met: a view that opens says that it is being read until the user answers, and the message of the question tells which view asks. It takes a gesture in a second view behind an edit that waits in both.

## Tests of the last fix

- `unseenQuestions.test.tsx`: the second view of the finding, closed and opened again, waits until the answer, and its drag is stored before it shows itself. It fails when the drag is left out as was tried.

## Validation

- After the last fix, which changes no code of the web itself: `pnpm check` passes, with `main` at `da6638ac` merged in: 8,908 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite and the GUI flows were not run again, as they passed on the same code (Trilibre `7ef01d0`). CI runs them.

## Known limitations

Those of the [first commit summary](commit-summary-599-view-opened-again.md) stand.
