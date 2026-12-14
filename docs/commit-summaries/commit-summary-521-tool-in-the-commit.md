# Commit summary: the engine takes the tool in the commit that shows it

Closes #521.

## Scope

A web test of #498 failed now and then: a drag made while a connection drawn reads its relationships was never sent. The cause was not in the order of the view's edits but before it: the drag never moved the figure. When a connection ends, the classic shell puts the palette's tool away (`setTool(SELECT_TOOL)` in `connectAt`, `ViewEditor.tsx`), and the palette shows the selection tool in that commit; the engine took the tool only in an effect after the commit (`useEffect` → `setMode`). A press that came before that effect was still the connection tool's, so the drag started another connection. The test waited only for the relationships to be asked for, which can come before the effect.

Measured before the fix, with a log of the engine's state at the drag's press: 3 of 64 runs of the group of four tests failed, each with the engine in `connect` mode while the palette showed the selection tool; in all 244 drags that passed, it was in `select` mode.

## Changes

- **`apps/web/src/workbench/views/ViewEditor.tsx`:** the engine takes the tool in a layout effect, in the commit that shows it in the palette, so what the palette shows is what a press does. The grid follows in the same way, so a drag right after a change of the grid snaps as the view shows it.
- **The comparable places,** where a shell gave the engine a setting in an effect after the commit that shows it, take it in the commit too: the touch shell's options for selecting several and its grid (`apps/web/src/touch/TouchView.tsx`), and the read-only state when the user's access changes (`apps/web/src/views/viewEdits.ts`). The mount takes each setting as it is (`readOnly`, `storedGrid()`, `setMode` at the mount), so a layout effect that runs before the engine exists misses nothing.
- **`apps/web/test/views.test.tsx`:** the group's helper waits for the palette to show the selection tool before it drags, the state that the drag needs, besides the relationships asked for. A regression test drags in the first moment that the palette shows the selection tool again, from a `MutationObserver` on its button, and requires the figure to move at once and the move to be sent after the connection.

No Archi source is ported. As in Archi, the tool returns to selection after a connection unless it is kept on.

## Validation

- The regression test fails on the code before the fix in 4 of 4 runs (the figure stays where it was) and passes with the fix.
- The group of five tests, 64 runs, eight at a time: all 320 tests passed (before the fix, 3 of 64 runs of the four tests failed).
- `pnpm check`: green in three runs one after another (5778 unit tests and 32 performance tests each; generators, typecheck, lint, format, architecture rules, and documents green).
- No stack test was run, so no HealthyData commit applies: no route, contract, or flow of the GUI changes, only when the engine takes a setting that the view already shows. The GUI suite of CI runs the flows that draw connections, use the grid, and select several.

## Known limitations

- Only the tool has a regression test of its own. The grid, the touch shell's options, and the read-only state follow the same change without one: a test would have to change each in a commit that a press can be timed against, as the palette's button allows for the tool.
