# Commit summary: the browser's menu kept away from a long press in the touch shell (iteration 23, T3)

## Scope

A finding of the user's check of pull request #184 on the preview, with Firefox on a laptop with a touch screen: a finger's long press opened the view's menu, and Firefox's own context menu opened over it at once.

## Changes

- **The browser's own menu stays away from a finger's or pen's long press** (`touch/TouchView.tsx`).
  - The view cancels the `contextmenu` events that reach the view, and opens its own menu at the engine's long press, after 500 ms. Firefox sends its `contextmenu` of a finger's long press after about as long. That event can come once the view's menu lies under the finger, which is outside the view, where nothing cancelled it.
  - From the long press on, the view now cancels every `contextmenu` of the page, in the capture phase, while the finger or pen is down and for 400 ms after its release. It swallows the click after the release as before.
  - A right click of the mouse keeps the view's menu and cancels the browser's as before.
- **Tests:** `apps/web/test/touchEdits.test.tsx`, 1 new test: a finger's long press opens the view's menu, a `contextmenu` outside the view is cancelled while the finger is down and just after its release, and is not cancelled once that time has passed. It fails without the fix.

The agent reviewed the fix itself:

- The listener is added once per long press and removed after the release or a `pointercancel`.
- A pointer whose release never comes leaves it until the next release of any pointer, which ends it.

Firefox is not part of the test runs (Chromium only, `docs/touch-shell-plan.md` §2.13); the user checks it on the preview.

## Archi sources

None.

## Validation

- `pnpm check`: green (259 test files, 3,032 tests passed and 1 skipped; the 20 performance tests).
- A clean smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`): `pnpm test:gui touch-shell`, 11 passed and 4 skipped, in the phone, tablet, and PC projects.
- The CI of `24d5741` passed its smoke suite and GUI suite; this fix touches only the touch shell's view.

## Limitations and follow-up

None beyond those of `commit-summary-iteration23-touch-edits.md`.
