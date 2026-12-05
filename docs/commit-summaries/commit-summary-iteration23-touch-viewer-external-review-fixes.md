# Commit summary: fixes after the external review of the touch shell's viewer (iteration 23, T2)

## Scope

The fix after the external review of pull request #182 at `ff5f5fe`. Its one finding survived the attempt to refute it. The comparable paths were checked.

## Changes

- **A view that left the model is left.** When another user deletes the open view, the event stream marks the view's read stale and the read answers 404. The touch shell used to show that failure over the old scene, while the classic shell closes the view's tab. `TouchView.tsx` now shows "The view no longer exists." (`touch.view.gone`, new) and moves the route to the model without a view, where the picker opens. `TouchModel.tsx` opens the picker without a view also after a handover was taken, not only at the start.
- **The comparable paths need no change:**
  - a deleted model's read answers 404, and `OpenModel` sends the user to the library with its message, in both shells;
  - a deleted concept leaves the view's scene, so its figure's selection is no longer found there, and the details sheet shows the view;
  - a handover with a figure that no longer exists selects nothing of it in the classic shell (`figuresOf`).
- **Tests:** `apps/web/test/touchShell.test.tsx` gets a test that answers 404 for the open view's read again, and finds the route at the model, the message, and the picker.

## Archi sources

None.

## Validation

- `pnpm check`: green; 3,003 tests (1 skipped), and 20 performance tests.
- **On a clean smoke stack** with HealthyData `main` `b9b68fa`, built from the working tree of this fix before its commit, in one stack session, taken down afterwards: the GUI suite's touch projects (`touch-phone`, `touch-tablet`, `touch-pc`) passed 4 tests, 2 skipped. The classic shell's projects and the smoke suite passed on `ff5f5fe` (`commit-summary-iteration23-touch-viewer-review-fixes.md`), and this fix changes only the touch shell and a text of its own.
- The preview is rolled out after this commit.

## Limitations and follow-up

None beyond those of `commit-summary-iteration23-touch-viewer.md`.
