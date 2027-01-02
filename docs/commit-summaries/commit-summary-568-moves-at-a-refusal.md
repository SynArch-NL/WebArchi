# Commit summary: moves by the arrow keys behind a refused edit are dropped and counted (#568)

Closes #568.

## Scope

When an edit of a view was refused, the edits that waited behind it were dropped and counted in the notice, and a drag under way ended. Moves by the arrow keys that had not come to rest were left alone. The engine reported them when the keys rested, from a scene that was gone by then, so they were stored at a wrong place. They now go the way of the other edits, in both shells.

## Changes

- `apps/web/src/views/viewEdits.ts`: when the command stack tells that an edit of the view was refused, or that its outcome is not known, the engine first reports the moves by the keys so far (`flush`). They then wait behind the edit, and are dropped and counted with the rest. An Undo or a Redo that is refused did this already (issue #566), and so did an edit whose reads are too late (issue #574).
- It comes before the view takes no change, as it does after an edit whose outcome is not known. Otherwise the moves would be refused with a notice of their own, and not be counted.
- ADR-0014: the known limitation is now the rule. `docs/testing.md` names the test.

This holds for every edit that the view hands over, also one that it does not show at once, such as a painted format: what waits behind it is dropped since the performance plan (decision 10). A format set in the Properties is no edit of the view, and drops nothing, as before.

## Archi

Nothing ported. In Archi an edit is not refused after the fact.

## Tests

- `apps/web/test/movesAtARefusal.test.tsx`: a drag, a drag out of a group, Order ▸, Align, Delete from View with and without the children, a reconnect, a turn of a relationship, a bendpoint, the Connection Router, and a painted format. The moves behind each are dropped and counted, nothing more is sent, and the object is where it was. Two more: the moves beside a drag that waits, and an edit whose answer is lost.
- `apps/web/test/touchMenus.test.tsx`: Delete from View (keep children) and Order ▸ in the touch shell.
- Each fails without the change.

## Validation

- `pnpm check`: run with the review fixes, whose summary is `commit-summary-568-review-fixes.md`.
- Not run here: the smoke suite and the GUI flows, which run in the pull request's CI. The flow of `quick-edits.spec.ts` with a refused drag has no moves by the keys behind it. So no Trilibre commit was used.

## Known limitations

Moves by the keys just before an edit that is refused at once are dropped with it (the summary of the review fixes, and ADR-0014).
