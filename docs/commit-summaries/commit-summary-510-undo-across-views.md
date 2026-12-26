# Commit summary: Undo right after an edit in another open view undoes that edit (#510)

Refs #510, pull request #559. It builds on `docs/commit-summaries/commit-summary-510-review-fixes-2.md`.

## Scope

The finding of the agent's second review of pull request #559 that the second round left open for a decision (review2-2, P2). While an Order ▸, a Delete from View (keep children), or a drop from the model tree waits in one view, an edit in another open view goes to the command stack at once. An Undo right after it waited behind the gesture nevertheless, and so undid the gesture, not the edit that the user made last. On `main` it undoes that edit.

The decision: only Undo and Redo go at once when the edit asked for last belongs to a view in which nothing waits. The direct edits (the Properties, the model tree, the dialogs) keep their turn behind the gestures of every view.

## Changes

- `apps/web/src/editing/EditingContext.tsx`: the editing remembers in which view the edit asked for last has its place. Undo and Redo take a turn only behind the gestures that wait there. `askedIn` tells it of an edit of a view; a direct edit counts for every view in which a gesture waits, as it takes a turn in each.
- `apps/web/src/views/viewEdits.ts`: every edit that takes a place in the view's order is told with `askedIn` (`enqueue`, the one way into that order).
- `docs/adr/0014-operations-api.md`: the bullet of the edits of another open view is split in three, with the rule of Undo and Redo and the reason why the direct edits have another one; the known limitations name what the rule leaves.
- The summaries of both review rounds pointed to the finding as open, or described the Undo from before this change. Each now points here.

## Choices

- **Undo and Redo. Chosen:** they follow the edit asked for last. **Not chosen:** a turn for the edits of another view too, with which a question of one view would hold back every edit of the other.
- **The direct edits. Chosen:** a turn wherever the last edit was made. So a direct edit made before an edit of another view is stored after it, as since the first review's fixes. **Not chosen:** the same rule as for Undo. Of two formats of one object with an edit of another view between them, the first would still wait, and the older would be stored last and stay.

## Archi

Nothing ported. Archi's one command stack per model undoes the command that was executed last, whatever view it was made in.

## Tests

- `apps/web/test/views.test.tsx`, eight tests, with a second open view:
  - while an Order ▸ waits, and while a drop reads: an Undo right after a drag in the other view undoes the drag, and a Redo makes it again;
  - the same two gestures: an Undo after that drag and then a drag in the view that waits still waits, and undoes the second drag;
  - an Undo right after a second Order ▸ that waits undoes it, not the drag in the other view before it;
  - a format and then a drag in the other view, and the two the other way round: Undo undoes the one made last;
  - a Line Width of 3, a drag in the other view, and a Line Width of 2 on the same object: 2 is stored last.
- Mutations, over the tests named #457, #476, #498, or #510 of this file, `touchConnectDropped.test.tsx`, and `touchMenus.test.tsx` (100): Undo and Redo behind the gestures of every view, as before, 3 fail; only Redo so, 2; only Undo so, 3; Undo and Redo never waiting, 17; a direct edit that does not count as the edit asked for last, 1; the direct edits by the rule of Undo, 2; an edit of a view that does not count, 17; the views of the earlier edits kept beside the last one, 3.
- The test of a copy in another view shares its second view with the new tests now; what it checks is the same.

## Validation

- `pnpm check`: green, with `main` at `5467945c` merged in. Unit suites: 389 files, 5931 tests passed and 2 skipped; performance suite: 7 files, 32 tests.
- The smoke suite was not run locally in this round; it runs in the pull request's CI. No Trilibre commit was tested in this round; the one of the first commit's smoke run is in its summary.
- Not run: the comparison with Archi's images (`pnpm compare:archi`), as this changes no drawing.

## Known limitations and follow-up

- Of two Undos in a row after an edit in another view, the second goes at once too, and undoes the edit from before the waiting gesture, as on `main`. The gesture is stored after that. Tried in a probe behind an Order ▸ and behind a drop; no test holds it, as it is not what Archi does. The general rule, by which Undo waits for everything not handed over yet, is [#567](https://github.com/SynArch-NL/WebArchi/issues/567).
- Those of the second round stand: [#566](https://github.com/SynArch-NL/WebArchi/issues/566), [#568](https://github.com/SynArch-NL/WebArchi/issues/568), [#573](https://github.com/SynArch-NL/WebArchi/issues/573), and [#574](https://github.com/SynArch-NL/WebArchi/issues/574).
