# Commit summary: the review fixes of a reader's read-only view (#300)

## Scope

The agent's own review of pull request #353, the fix of issue #300, at its head `93b9876`: seven findings survived the refutation, one medium (P2) and six low (P3), and were posted as a comment review, five with an inline comment and two in the review's text, as their lines are outside the diff; one candidate was refuted and not posted. Four are fixed by tests or comments, one by a small change of the classic view editor with its test, and two are matters of record, settled in the issues and in the pull request's text.

## The findings and what changed

1. **With the Format Painter in hand when the role becomes reader, a press in the classic view selects nothing until Escape** (P3, the review's text). Held, as a comparable place of the same finding: the painter is the view editor's own tool, whose capturing listeners took every press before the engine whatever the user may do, and a reader has no palette to put it down. `main` did the same; nothing unstored showed. **Changed:** in `apps/web/src/workbench/views/ViewEditor.tsx` the effect that adds the painter's listeners, and the one that sets its cursor, do nothing while the user may not edit (`workbench.canEdit`, the app-api's `access` answer). The presses are then the engine's, which selects, and the painter is in hand again once the user may edit, as a creating or connecting tool is in the engine. A component test in `apps/web/test/readOnly.test.tsx`: an editor takes the painter, the role becomes reader, the cursor is gone and a press selects Client; an editor again, the painter is in hand, empty, and takes the next press. Kept to that state: the painter becoming a hook is #306.
2. **No test told how a read-only diagram with the selection tool moves its view** (P2). Held: the three places of `packages/diagram/src/dom.ts` that changed from `readOnly` to `viewer()` (the middle button, a plain drag on the background, a press with the space bar held) could each go back unnoticed, and the assertion on the viewport in the test of the selection tool could not fail, as that test sends pointer events and the view's moving listens to mouse events. **Changed, a test only:** "moves its view by the middle button and with the space bar held, not by a plain drag" in `packages/diagram/test/dom.test.ts` sends the mouse events of each drag with its pointer events: the middle button moves the view by the drag and draws no marquee, a plain drag draws a marquee and leaves the view, and with the space bar held the drag moves the view and draws no marquee. The comment in the test of the selection tool points at it. No code changed.
3. **The pinch of a read-only diagram with the selection tool had no test** (P3). Held: `undoFirstTouch` could go back from `viewer()` to `readOnly`. **Changed, a test only:** the test "undoes what the first finger selected when a pinch takes its place" in `packages/diagram/test/touch.test.ts` has a third case, read-only without `onSelect`: the first finger selects by the selection tool, and the second finger's pinch puts the selection back.
4. **The GUI step for a reader's resize did not show that its press was on the handle** (P3). Held: it pressed the corner of the figure's box and asserted only that nothing changed. **Changed:** the step in `tests/gui/specs/read-only.spec.ts` measures the south-east handle as the editor's flows measure theirs (`[data-handle="primary"]`, the fifth) and drags from it; afterwards the figure's place and box, the handle's box, the nine marks of the selection, and the heading of the selected object are as before, and no message shows. The press is one pixel inside the handle's middle and not on it: the middle is the object's corner, where the object's own area ends (`objectAt` takes a point below the far edge), so a press exactly there is the object's or the background's by a rounding, and the nine marks afterwards would hold or not by it. One pixel inside is on the handle (6 px wide) and on the object, which stays selected.
5. **The limitation on a reader's drop from the model tree linked #306, whose scope does not hold it** (P3). Held. **Changed, no code:** the limitation has an issue of its own, #357 ("A reader's drag from the model tree is not started, and a view does not accept it"), named here and in the pull request's limitation in place of #306 for the drop. The first summary's sentence stays: where the rule belongs was its opinion, not a wrong fact, and this summary names the issue that holds the work.
6. **Removing the library's double-click zoom also changes an editor's double click with the space bar held, which issue #300 did not name** (P3). Held, as a matter of record. **Changed, no code:** the editor's case is added to the scope of #300 in a comment, as the comparable place of the same cause, and is one more choice in the pull request's text, so that the approval covers it. Chosen: removed in every mode. Not chosen: kept for an editor, which would keep a default of the library that no document decides and that an editor's double click without the space bar never had.
7. **Two comments in the engine still said "read-only" where the code means the viewer only** (P3, the review's text). Held. **Changed:** the comments on `firstTouch` and `backgroundPress` in `packages/diagram/src/dom.ts` say "for a viewer".

Findings not fixed: none. Findings 5 and 6 change no code by their nature.

Refuted and not posted: that the access answer could be missing when the engine is mounted after a failed read of the model. Both shells show the error in place of every view then, so no drag reaches such an engine.

## Changes

- `apps/web/src/workbench/views/ViewEditor.tsx`: the Format Painter's listeners and cursor only for a user who may edit.
- `apps/web/test/readOnly.test.tsx`: the test of the painter in hand at a change of role.
- `packages/diagram/src/dom.ts`: two comments.
- `packages/diagram/test/dom.test.ts`: the test of how a read-only diagram with the selection tool moves its view; a comment.
- `packages/diagram/test/touch.test.ts`: the third case of the pinch.
- `tests/gui/specs/read-only.spec.ts`: the reader's resize from the measured handle.

No Archi source is involved. Comparable places of finding 1: the touch shell has no Format Painter tool that takes presses (Copy Style and Paste Style are entries of its menus, whose reader rules are #306), and the classic view editor has no other tool of its own that takes presses before the engine.

## Validation

- Mutations, each with the tests named above:
  - the middle button back at `!readOnly`: the view stays at `(0, 0)` where the test expects `(-50, -40)`;
  - the plain drag back at `!readOnly && !spaceDown`: the plain drag moves the view to `(-100, -80)`;
  - the press with the space bar back at `spaceDown && !readOnly`: a marquee is drawn;
  - `undoFirstTouch` back at `!readOnly`: the selection stays `['r']` where the test expects `['s']`;
  - the painter's listeners without `canEdit`: the heading stays "Layered View" after the reader's press;
  - the painter's cursor without `canEdit`: the reader's view keeps the painter's cursor.
- `pnpm check` passed: the generator check, typecheck, lint, formatting, the documents' check, the architecture rules, 3525 unit tests with 2 skipped, and the 20 performance tests.
- Smoke, run again because the classic view editor and a GUI flow changed. On a fresh smoke stack with HealthyData at `main` `f6071c6` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 158 of 158 steps, and the GUI flows `read-only.spec.ts` and `diagram-editing.spec.ts` passed, 12 tests.
- Not run: the other GUI flows, which CI runs on the pull request; the GUI flow with an editable engine at the mount, to see the new resize step itself fail (the move before it fails first under that mutation, as the first summary records; below the GUI, the engine's unit test and the component test drag the handle); the touch flows in WebKit (#206); `pnpm compare:archi`, as no drawing changed.

## Known limitations and follow-up

- A reader's drag from the model tree, and the classic view's accepting its drop before the editing context refuses the edit: #357.
- The Format Painter as a hook of its own, with the reader rules of the keys and menus: #306. Until then its rule for a reader is the two conditions in the view editor.
- The preview gets the change with its next update after the merge.
