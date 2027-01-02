# Commit summary: what needs the relationship rules shows once they have been read

Closes #575.

## Scope

The web reads the relationship rules (`GET /api/metamodel`) when the first view of the page opens, and the view can be used before they are there. What they decide was worked out at one moment and not again when they came: `⊕` of an element that was selected, the entries of an open menu, the shape of a pointer that rests, and the line of a connection or an end that is held still. A nesting was stored without ARM's question, and nothing said so. All of it now follows the rules once they are read, in both shells and without another gesture, also when their read failed first and is made again.

## Main changes

- **`packages/diagram/src/dom.ts`:** `rulesChanged()`, a new call of the host. The engine draws the connect handle again at once and, in the next frame, handles the pointer's last place again, which renews the cursor and the line of a gesture. It ends no gesture and no long press.
- **`apps/web/src/views/connectionEdits.ts`,** which both shells use:
  - it makes that call in the commit in which the rules come;
  - `mayInvert` takes the place of `invertibleRelationships`, and says `allowed`, `refused`, or `unread`.
- **`apps/web/src/menu/ContextMenu.tsx`:** an entry may wait for a read (`waits`). It is in its place from the start, disabled, and becomes the entry of that ID that a later render gives. The other entries stay those of the opening, as before.
- **`apps/web/src/workbench/views/viewMenu.ts` and `ViewEditor.tsx`:** Invert Connection Direction waits so in the classic shell's menu.
- **`apps/web/src/touch/TouchView.tsx` and `touchConnect.ts`:** `Connect…` and Invert Connection Direction do the same in the touch shell. A menu that opened before the rules were read keeps them in their place, also when the rules refuse them.
- **`apps/web/src/views/viewEdits.ts`:** ARM waits for the rules when they are not read yet, with the time limit of the other reads of an edit (#574). After an error the nesting is stored without the question, as it is after an error of the relationships.
- **ADR-0014** has the decision, with what was not chosen; **ADR-0012** has the engine's new call; `docs/testing.md` says which GUI flows still have to wait for the rules.

Looked at, and nothing to change: the palette offers its tools by the viewpoint, not by the rules; the Magic Connector's menu and `⊕`'s picker open only after a gesture that needs the rules, which now shows where it may start; a drop from the model tree asks ARM's question through the same function as a nesting.

## Tests

- **`apps/web/test/rulesLate.test.tsx`,** new: the rules held back, or refused first, in both shells. Nothing happens between their answer and what is checked but the answer itself.
- **`apps/web/test/contextMenu.test.tsx` and `viewMenu.test.ts`:** an entry that waits.
- **`packages/diagram/test/`:** `frames.test.ts` (the cursor and the lines), `touch.test.ts` (the connect handle and a long press), and `one-gesture.test.ts` (the new call takes the waiting moves first, as every call that changes the diagram).
- **`apps/web/test/layeredView.tsx`:** `openReading`, which opens the view without waiting for its reads. `touchCreateWhileRead.test.tsx` waits until `Connect…` can be chosen.
- **`tests/gui/touch.ts`:** `connectOffered` waits until `Connect…` is enabled, as it is now in the menu before the rules are read. Without this the GUI flows that call it would go on too early. The comments there and in `tests/gui/support.ts` say what holds now.

## Archi

Nothing ported. Archi has its rules in memory, so no entry of its menus waits for them. That Invert Connection Direction shows disabled while they are read is a deviation: InvertConnectionAction is left out of the menu when it does not apply, as it still is here in every menu that opens after the read.

## Validation

- `pnpm check` passes, with 10,052 unit tests (4 skipped) and 32 performance tests.
- **The tests fail without the change.** Ten one-line changes, each made and taken back, with the tests that failed:
  - the engine is not told (4 of `rulesLate.test.tsx`), does not draw the handle again (1 of `touch.test.ts`), or does not follow the pointer (3 of `frames.test.ts`);
  - the classic menu keeps what the rules said at its opening (2), does not show the entry while they are not read (4), or drops it when they refuse it (2);
  - the touch menu shows the entries only once they are read (4), or drops one that they refuse (1);
  - ARM does not wait for the rules (2), or takes a read that is too late for an error (1).
- Not run here: the smoke suite and the GUI tests, which the pull request's CI runs. No smoke step reads what changed, as the app-api does not change. Of the GUI flows, those that call `connectOffered` or `rulesReadByTouch` are affected, by the helper that changed. No stack was started, so no Trilibre commit was tested (its `main` was `fd524bf`).

## Known limitations

- The relationships of a concept, which a few rules go by too, such as that those of a junction have one type, are read when the pointer comes to it or it is selected. The pointer's shape and the classic shell's open menu do not follow that read (ADR-0014).
- While the read of the rules fails, nothing tells the user why the two entries stay disabled.
