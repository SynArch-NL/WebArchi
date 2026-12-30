# Commit summary: the review fixes of the move of the view (#686)

Refs #686.

## Scope

Two independent reviewers looked at the change of `commit-summary-686-move-the-view.md`, one at the behaviour and one at the tests and the documents. Twelve findings came of it, and all twelve held when they were checked against the code. All are fixed here. What was found while fixing them in the same code is under "Also changed".

## Findings

- **a-1: with the space bar held, the Format Painter painted or took a format.** The painter of the classic shell hears a press before the engine does. It now asks the engine (`spaceHeld`, new in `packages/diagram/src/dom.ts`) and leaves a press and a double click that move the view alone. The web keeps no state of the space bar itself.
- **a-2: a ring showed around the view after a menu that the mouse had closed.** `markPressedFocus` in `apps/web/src/focusMoves.ts` is one rule for every way in which the view gets the focus: no ring when the last thing that the user did was a press, and a ring when it was a key. Both shells use it. The painter gives the view the focus by `focusPressed`, as every other press does.
- **a-3: a scroll stopped at the editor of a label in the classic shell.** The classic shell passes `area` too. That is a new element (`stage`) which holds the canvas and the editor only: the palette scrolls by itself and stays outside it.
- **a-4: a reader in the touch shell saw the hand over an object, but could not move the view from there.** With the space bar held, a drag of the mouse now moves the view from anywhere for a reader too, selects nothing, and a double click opens nothing. A plain drag and the drag of a finger are as they were. The first summary had this as a choice, which is taken out there.
- **b-1: no test held that the classic shell shows no ring after a press.** The flow in the browser now also presses a figure from the field of the label's editor.
- **b-2: the test of a scroll during a pinch could not fail.** It now reads the place that a pinch writes.
- **b-3: ADR-0012 named a test by its old name.** Corrected.
- **b-4: a zoom by the wheel during a pinch had no test any more.** The test of b-2 now also scrolls with Cmd.
- **b-5: a viewer's double click with the space bar held had no test.** Answered by the tests of a-4.
- **b-6: the header of `viewTakesKeys.test.tsx` named the wrong flow of the touch shell.** Corrected.
- **b-7: `docs/testing.md` left out the scroll over the action bar.** Added, with the steps that are new here.
- **b-8: the first summary counted the mutants wrongly.** Corrected there: eight new, four with changed code, two with only the rule's text changed, and one removed.

## Also changed

- **Where a paste goes.** Both shells put a paste at the place of the last press on the view. A press with the space bar held only moves the view, so it no longer sets that place.
- **A pointer that is gone.** After a scroll the engine looks again at what lies under the pointer (`followView`). It also did so for a finger that was lifted and for a mouse that had left the drawing, and could show the wrong cursor. It now forgets the place of a pointer that leaves (`pointerleave`).

Looked at and left as they are:

- the right click, which moves no view;
- the middle button, which the painter never took;
- the editor of a label, which stores its text at any press beside it, as the issue asks.

## Archi

Nothing ported. One small deviation: Archi's `PasteAction` takes the place of a paste from every press on the view, also from one with the space bar held. Here such a press is left out, as the issue has it change nothing. A press of the middle button still sets the place, as in Archi.

## Documents

ADR-0012: the space bar, the drag, the scroll, and the rules with their tests. `docs/touch-shell-plan.md` §2.3: the ring, and what a reader does. `docs/testing.md`: the flow of the move of the view.

## Tests

- **The engine** (`packages/diagram/test`): a viewer beside an editor and a reader in the tests of the space bar's drag and double click, the finger of a viewer, `spaceHeld`, and the place of a pointer that is gone.
- **The web** (`viewTakesKeys.test.tsx`, `focusMoves.test.ts`): the painter with the space bar, with the middle button, after a release that it did not hear, and at a double click; where a paste goes; the ring after a menu closed by the mouse and by Escape; a scroll and Ctrl over the editor of a label; and the palette, whose scroll moves no view.
- **In a browser** (`tests/gui/move-view.ts`, in both shells): the scroll over the editor of a label, the ring after a field and after a menu. `formatting.spec.ts` moves the view with the space bar while the painter holds a format.
- **Mutations:** five new ones in `scripts/lib/mutants.mjs`, and four that follow the changed code. All 43 of the viewport are killed. By hand, 13 changes to the web's code were tried against its tests, and each made at least one fail. Without the rule of the ring in the style of a shell, its flow in the browser fails.

## Validation

- `pnpm check`: 9,909 tests passed (4 skipped), and the 32 of the performance suite.
- In Chromium, against recorded answers of the app-api and without a stack: the flow of `move-view.ts` in both shells; a reader with the space bar in both shells; and the Format Painter, which wrote nothing during a drag with the space bar and one operation at the click after it.
- Not run: the smoke suite and the GUI flows on a stack, `formatting.spec.ts` among them. They run in the pull request's CI. So no Trilibre commit was used in this round; the first round used `fd524bf`.
- Not run: Firefox and Safari.

## Known limitations

None new.
