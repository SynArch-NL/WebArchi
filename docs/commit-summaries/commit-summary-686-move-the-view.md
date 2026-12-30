# Commit summary: the view moves with the space bar after a click, and by a scroll (#686)

Closes #686.

## Scope

On a laptop without a mouse there was no good way to move a view. In both shells:

- **The keys of the view work after a press on it,** also in the touch shell: the space bar, F2, Delete, and the arrows.
- **With the space bar held, a drag moves the view from anywhere,** also from an object, a connection, or a handle. It selects and changes nothing.
- **A scroll moves the view** in both directions, by a wheel or by two fingers on a trackpad, and sideways with Shift. The plain wheel zoomed until now.
- **With Ctrl or Cmd a scroll zooms around the pointer,** and so does a pinch on a trackpad.

What a finger and a pen do on a screen, the middle button, and the drag of a reader in the touch shell are as they were.

## Changes

- **`packages/diagram/src/wheel.ts`** (new): how far a scroll moves the view, and by which factor it zooms, as calculations.
- **`packages/diagram/src/viewportPresenter.ts`**: `scroll` and `zoomBy`. The zoom of d3-zoom by the wheel is off; the mouse's drag is still d3-zoom's. `viewport.ts` has `zoomedAround`, which keeps to the limits of the scale.
- **`packages/diagram/src/dom.ts`**:
  - hears the wheel itself, and the events of a trackpad's pinch in Safari on a Mac, and keeps both from the page;
  - moves the view from anywhere with the space bar held, with the hand as the cursor over everything (`showCursor`), and a double click then opens nothing;
  - takes the space bar only when the view itself has the focus, not a control within it, and keeps it from scrolling the page;
  - brings what a pointer drags along with a scroll, in the next frame (`followView`);
  - takes a scroll and a pinch over what the shell shows over the drawing as well (`area`). The action bar of the touch shell moves with the view, so it would come under the pointer and end the scroll. What scrolls itself keeps its scroll, but Ctrl zooms the view there too.
- **`apps/web/src/focusMoves.ts`**: `focusPressed`, which both `TouchView.tsx` and `ViewEditor.tsx` call at a press on the view. It gives the view the focus and marks it, so that the style of both shells shows no ring for a press. The focus that comes by the keyboard shows it as before. The touch shell only took the focus out of a field until now.
- **Documents**: ADR-0012 (a section "A scroll", the parts, the writers of the viewport, and the rules with their tests), `docs/touch-shell-plan.md` §2.3 and its tables, `docs/testing.md`, and a row in the index of decisions.

## Archi

Nothing ported. Archi's help describes the space bar after a click on the view, the middle button, and the wheel with Ctrl, or Cmd on a Mac (`com.archimatetool.help/help/Text/view_nav.html`).

## Choices

- **A reader in the touch shell cannot move the view from an object with the space bar held.** The issue leaves a viewer's drag as it is. A scroll moves it there. A reader in the classic shell can.
- **A notch with Ctrl zooms by a factor of 1.17.** With Ctrl a browser sends a pinch and a wheel alike. A pinch comes in small steps, which zoom exactly as far as the fingers go; the step of a wheel is cut to 16 pixels, about as far as a notch zoomed until now. With Cmd the wheel zooms as the plain wheel did.
- **A scroll during a drag** of an object, a marquee, or a connection's line keeps what is dragged under the pointer. A press that did not move yet moves nothing.
- **A scroll has no limits,** as a drag of the view has none. A line counts as 25 pixels, as d3-zoom takes it.

## Tests

- `viewport-presenter.test.ts`, `frames.test.ts`, `dom.test.ts`, and `one-gesture.test.ts` of the engine: the scroll in both directions, Shift, lines and pages, Ctrl and Cmd, the pinch as Chromium and as Safari tell it, the page kept as it is, an object, a marquee, and a line under a pointer while the view scrolls, and the space bar over an object, a handle, and a connection. The tests of the wheel that zoomed are rewritten for what it does now.
- `focusMoves.test.ts` and `viewTakesKeys.test.tsx` of the web: a press by a mouse, a finger, and a pen gives the view the focus, a field applies its text, and F2, Delete, and the space bar work then, in both shells.
- **In a browser, in each shell** (`views.spec.ts` and `touch-shell.spec.ts`, with the same steps in `tests/gui/move-view.ts`): after a click, the space bar and a drag from an object; a scroll in both directions, in the touch shell over the action bar too; Ctrl. The objects stay, nothing is written, the page neither scrolls nor zooms, and the ring shows for the keyboard only.
- **Mutations:** eight new ones in `scripts/lib/mutants.mjs`, and five that follow the changed code; the 16 that the change touches are all killed. The flows in the browser and the tests of the web were tried against seven more by hand, and each made at least one of them fail: the touch shell that only leaves a field, the classic shell without the focus, no mark for the press, the browser's own ring, the space bar from an empty spot only, a scroll left to the page, and no scroll at all.

## Validation

- `pnpm check`: 9,883 tests passed (4 skipped), and the 32 of the performance suite.
- On the smoke stack with Trilibre `main` at `fd524bf`: 174 of 174 smoke steps, and 146 GUI tests, none failed. They are 21 files: the two with the new flows, and most of those that press or drag on a view. Others that click on a view, such as `live-updates` and `find-replace`, were not run here. The scroll over the action bar came after that run, with its step in the browser flow. The pull request's CI runs the whole suite.
- Not run: Firefox and Safari. The pinch in Safari on a Mac is written from descriptions of its events, and was not tried on one.

## Known limitations

- A wheel that sends one notch in many small steps zooms further with Ctrl than one that sends it whole.
