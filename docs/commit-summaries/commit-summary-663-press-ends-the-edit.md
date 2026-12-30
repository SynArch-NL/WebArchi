# Commit summary: a press outside a text that is edited in a view stores it (#663)

Closes #663.

## Scope

In the touch shell, a text that was edited in a figure stayed open when the user tapped beside it, and a double tap on another figure put that figure's text in the open editor, so what was typed for the first one was lost without a word. The editor stored its text only when it lost the focus, and the diagram keeps the browser from moving the focus at a press on it. Now each press outside the editor ends it and stores the text, once and for its own figure, before the press does anything else, in both shells.

## Main changes

- **The editor** (`apps/web/src/views/LabelEditor.tsx`, which both shells use) hears each press on the page itself, as it begins, and stores what was typed at one that is not on it. It waits for no blur, no mouse event, and no click. It now holds the text while it is typed, and tells the shell once how it ended: with a text to store, or without one.
- **An editor that goes without a press** follows the rule of the fields (#571, `apps/web/src/model/leaving.ts`), which it now leaves by like every other field: it stores its text when another label is edited in its place or when the user goes to another view, and drops it with the notice when the app leaves the view by itself or when the user may only read by then. Each label has an editor of its own, so no text moves to another figure.
- **The other fields beside a view of the touch shell** (`apps/web/src/touch/TouchView.tsx`): a press on the diagram leaves the field that has the focus, as it does in the classic shell. The three places that did so for a menu, a picker, and `⊕` (#602) are now that one.
- **The classic shell** (`apps/web/src/workbench/views/ViewEditor.tsx`) uses the same editor in the same way. Its functions that stored and gave up the text are gone.

Escape and back give the text up, and an unchanged text sends nothing, as before.

No Archi source was ported. Archi's direct editing (`LabelDirectEditManager`, `MultiLineTextDirectEditManager`) stores the text when its cell editor loses the focus, which any press elsewhere takes from it, so the behaviour is Archi's; how the web hears of the press is its own.

## The comparable places

What was typed and not entered, with a finger and with a mouse, in a browser before and after the change:

| Place | Before | Now |
| --- | --- | --- |
| Touch shell: the label in a view, at a press on the diagram | stayed open, or lost at a double tap on another figure or a view reference | stored |
| Touch shell: the label, at a drag or a pinch of the view | stayed open | stored |
| Touch shell: a field of the details sheet, at a press that leaves the selection as it was, or a drag of the view | stayed typed and was not sent | stored |
| Touch shell: the search, the folders, the pickers, and the sheets for a name | a press beside them closes them | unchanged: no view can be pressed while they are open |
| Classic shell: the label, at a press on the diagram, a button, or a panel | stored | stored |
| Classic shell: the label, at a finger's drag of the border of a panel | stayed open | stored |
| Classic shell: a field of the Properties, a name in the model tree, the search | stored, and the search keeps its text | unchanged: the view takes the focus at each press already |

## Tests

- `apps/web/test/labelEditorEnds.test.tsx` (new, 36 tests), for both shells, with presses that move no focus: on the background, another figure, the edited one, and a control outside the view, also one that keeps the press to itself; with a pen and a mouse; a double tap on another figure and on a view reference; another label without a press; a press in the editor and Enter; an unchanged text; Escape; a pasted name; and a text that is being composed. For the touch shell also a view that the user or the app leaves, a user who may only read by then, and a field of the details sheet. On the code from before, every way out of the touch shell fails.
- `touch-shell-edits.spec.ts` does the ways out with real touches on the phone, the tablet, and the PC with touch, and holds that each text is sent once. `touch-shell-style.spec.ts` has a field of the sheet at a tap that selects nothing else.
- `compositionKeys.test.tsx` and `touchEdits.test.tsx` draw the editor with its new properties. In `touchConnectDropped.test.tsx`, a menu of the right button gets the press that a browser sends before it.

Each of these changes makes at least one of the tests fail: no listener for the press on the page, one that hears it only after the control (`bubble`), or one at the release; a press in the editor that counts too; one editor for every label, or none of the places around it; a press that gives the text up; an unchanged text that is sent; an end that counts twice, or a text that is still held after it; closing whichever label is edited by then, in each shell; a press that reads the text as it was at first; Escape that stores; no focus back to the view of the classic shell; line ends in a name; and a press in the touch shell that leaves no field. Without the listener only the presses on a control fail, as each canvas also leaves the field that has the focus.

## Validation

- `pnpm check` passes: 9,093 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite passes with Trilibre `main` at `fd524bf`: 174 of 174 steps.
- The GUI flows of what the change touches pass on the smoke stack: 85, of `diagram-editing`, `formatting`, `quick-edits`, and the touch shell's `edits`, `back`, `style`, `connect`, `menus`, and `views`. Two were skipped, which are for the mouse of the PC only.
- By hand in Chromium with real touches, over a stand-in for the app-api, every way out of the table, before and after the change; and after it also a window that grows between the press and the release, as when a keyboard closes, and a composition under way.
- Not run: the rest of the GUI suite, which the pull request's CI runs; the new GUI flow on the code from before; and anything in WebKit.

## Known limitations and follow-up

- No flow runs in WebKit (#206). Only a real iPhone or iPad can show whether its keyboard, which closes as the edit ends, moves the page between the press and the release, and what its own selection handles do.
- A pinch or a drag that begins outside the editor stores the text too. So a finger cannot move the view while a text is typed in a figure.
