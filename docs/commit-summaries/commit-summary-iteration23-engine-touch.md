# Commit summary: touch gestures in the diagram engine (iteration 23, T1)

## Scope

The first issue of iteration 23, #169, on the branch `feat/169-engine-touch-gestures` from `main` at `b094f02` (the merge of #180). The touch shell needs touch gestures on the view (`docs/touch-shell-plan.md`, §2.9). The diagram engine knew only the mouse: d3-zoom left touch out, a finger worked as the left mouse button, and handles and hit areas had a mouse's size. The gestures are added to the engine, which stays framework-independent, each as an option that a shell turns on. The classic shell turns on the pinch only.

## Changes

- **`packages/diagram/src/touch.ts`** (new): the pure parts of the gestures. It holds the thresholds:
  - a long press of 500 ms within 10 px;
  - a double tap within 300 ms and 30 px;
  - targets of 44 px, a reach for connections of 12 px, and drawn handles of 10 px;
  - a connect handle of 22 px, 20 px from its corner or line.

  It also holds `pinchViewport` (the model point under the fingers' first centre stays under their centre, the scale within the engine's limits), `isDoubleTap`, `withinTap`, `showsHandle` (with large targets, the side handles only on a side at least two targets long on the screen), and `connectHandlePosition` (beside an object's top right corner, or across the middle of a connection on its upper side).
- **`packages/diagram/src/dom.ts`:** `TouchOptions` in `DiagramOptions.touch`, and `setTouch` on `Diagram`:
  - `pinch`: a second finger cancels what the first began (a dragged object goes back), and the first two fingers zoom and move the view until both are lifted. A finger left of a pinch starts nothing.
  - `largeTargets`, on touch and pen:
    - handles reach 22 px, but inside an object no further than a mouse's 6 px, so that a small figure can still be dragged;
    - connections are reached within 12 px;
    - handles are drawn at 10 px, with the side handles left out where `showsHandle` says;
    - a drag, a resize, a bendpoint, a reconnect, and the connect handle start only beyond the 10 px of a tap.
  - `panOnDrag`, on touch and pen in the select mode: a drag on the background or on what is not selected moves the view, and a tap selects on its release (a reader's tap reports `onSelect`).
  - `onLongPress` and `onDoubleTap`, on touch and pen, report what lies under the press (`DiagramPress`). A long press ends what its press began and leaves out the rest of that pointer's gesture. With `onDoubleTap`, the double click of a finger or pen is left out.
  - `onConnectHandle`: the connect handle (⊕) of the one selected component where `connectRules.canStart` allows it. It is not shown when the diagram is frozen, read-only, or in another mode. Its tap is reported, and so is its drag, with the feedback of drawing a connection and the component and rules where it ends (`ConnectHandleGesture`).
  - `pointercancel` takes the finger out of a pinch. `setFrozen` and `setMode` redraw the selection for the connect handle.
- **`packages/diagram/src/interactions.ts`:** `handleAt` takes the handles that an object shows, and the reach of a handle inside the object.
- **`apps/web/src/workbench/views/ViewEditor.tsx`:** the classic shell turns on `pinch`. A finger otherwise stays the left mouse button there.
- **Tests:**
  - `packages/diagram/test/touch.test.ts` (new, 17 tests): the pure parts, and every gesture from sequences of pointer events of a finger, a pen, and a mouse. Among them are a pinch that starts as a one-finger drag, a long press that moves too far, double taps too slow or too far, large targets against a mouse's, the drag that starts beyond a tap, the connect handle's tap and drags, and the classic behaviour without options.
  - `tests/gui/specs/touch.spec.ts` (new): two fingers pinch a view of the classic shell through Chromium's touch input, the first starting on a figure. The view is zoomed twice around the fingers' centre, the figure has not moved, and nothing is saved.
- **Documentation:** `docs/touch-shell-plan.md` §2.9 records that inside an object a handle reaches no further than a mouse's, and T1's result.

No Archi source was ported or studied for this: Archi is a desktop application without touch input. The gestures are WebArchi's own (`docs/touch-shell-plan.md`, §2.12).

## Validation

- `pnpm check` (generate:check, typecheck, lint, format:check, depcruise, test, test:performance): green; 254 test files with 2,963 tests (1 skipped), and 6 performance files with 20 tests.
- **On a clean smoke stack** with HealthyData `main` `b9b68fa` (`pnpm healthydata:check`: the stack runs `origin/main`), built from this branch's working tree before its commit (the app-api reported `b094f02-dirty`, the content of this commit), in one stack session, taken down afterwards:
  - the integration smoke suite: 151 of 151 steps passed;
  - the GUI suite: 127 tests passed in 12.1 minutes, among them the new pinch of `touch.spec.ts` and the classic shell's flows of selecting, dragging, resizing, bendpoints, reconnecting, and drawing connections, which pass unchanged.
- **Not performed:** a WebKit run, which comes with T11 (#179). The preview is rolled out after the review.

## Limitations and follow-up

- The touch shell (T2, #170) is the first to turn on `largeTargets`, `panOnDrag`, the long press, the double tap, and the connect handle. Until then, only the unit tests use them.
- Multi-touch is tested through Chromium only. WebKit's pinch comes with the WebKit run of T11 (#179) and the user's checks on real devices.
- The thresholds are first choices (decision 12 of the plan) and may be tuned when the touch shell is used.
