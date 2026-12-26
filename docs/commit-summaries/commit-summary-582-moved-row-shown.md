# Commit summary: a GUI flow clicks a moved row once the tree shows it in its new folder (#582)

## Scope

One GUI flow failed once in CI while the code was correct. It now waits for what it needs. Nothing of the product changes.

## Main changes

- `tests/gui/support.ts`: `expectRowIn` waits until the model tree shows a row in a named open folder, and in no other.
- `tests/gui/specs/acceptance.spec.ts`: "creates, renames, moves, undoes, redoes, and deletes in the model tree" waits with it after the Redo, before it clicks the row and presses Delete.
- `docs/testing.md`: the rule, beside the other waits of the GUI suite.

## The cause

After Redo the flow asked the app-api where the element is, and clicked its row at once. The tree still showed the row in the old folder. The read of that folder arrived between the click and the key, so the row left the tree with the focus, and Delete reached nothing. In the trace of the failed run the click ended at 639 ms, the old folder's read at 637 ms, the key came at 644 ms, and the new folder's read at 676 ms.

## Comparable places

Every press of a key on a row of the tree in `tests/gui/specs` was looked at. Only this one follows a move of the same row. In `editing.spec.ts` the row that is cut after an Undo is not the one that moved, and a row that stays in its folder keeps the focus.

No assertion is loosened and no limit is raised.

## Validation

- **Proof:** a copy of the flow, not committed, with the tree's reads held back by 400 ms after the Redo and a pause of 900 ms between the click and the key, so that the reads land there. Without the wait it fails as in CI, with it it passes.
- The smoke suite on a fresh smoke stack with Trilibre `0c7ab0c` (`origin/main`): 170 of 170 steps; the nine flows of `acceptance.spec.ts` pass.
- `pnpm check` passes.
- Not run: the other GUI specs, which run in CI.

## Known limitations

- In the product, a row that moves to another folder while it has the focus loses it, so the next key does nothing until the user clicks again. That is as before and not part of this change.
