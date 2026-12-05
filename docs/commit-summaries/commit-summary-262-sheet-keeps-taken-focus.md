# Commit summary: a field that took the focus keeps it from the touch shell's moves that wait (#262)

## Scope

Issue #262: in Modern UI, the details sheet folded by itself after an edit in it. The GUI flow `touch-shell-views.spec.ts` failed on it three times in CI, twice on 2026-11-27 and once on 2026-12-01. The last failure carried the record of the sheet and the history (`tests/gui/sheet-record.ts`, #265), which showed the cause:
- the action bar's `Details` expands the sheet, and `openSheet` (`apps/web/src/touch/TouchView.tsx`) moves the focus to the head's button a frame later, as the bar that held the focus gives way;
- the flow had put the focus in `Rows per Column` before that frame, and the frame took it from there;
- the field's blur applied the typing, which is why the write was stored;
- the flow's Enter pressed the head's button, whose click folded the sheet.

The slow writes of the failures were the machine's load, which delayed the frame; the read after the edit had nothing to do with it. The issue's scope and criteria were updated to the cause. The branch is `fix/262-sheet-keeps-taken-focus` from `main` at `74fbd57`.

## Changes

- **`apps/web/src/touch/focusMoves.ts`:** the rule of a move of the focus that waits. `focusNow()` notes what holds the focus when the move is scheduled, and `focusIsFree(from)` says whether the move may take place.
  - It may, unless the focus has since gone into a field that takes typing (`input`, `textarea`, `select`, or editable content) other than the one it was in.
  - A focus that is where it was, that fell to the page's body as what held it left, or that went elsewhere, such as the element that a closed menu gave it back to, is free. So the head still takes the focus from a bar or a menu that gives way.
- **The touch shell's moves of the focus that wait follow it:**
  - `openSheet` in `TouchView.tsx`, the move of the failure;
  - the add picker's return to its search field after a choice of layer by a mouse or the keyboard (`AddPicker.tsx`), a task later;
  - the name of a new property, which takes the focus once its row is read after the write (`PropertyList.tsx`), which its answer may hold for seconds.

  The touch shell's other moves of the focus happen at once, such as a picker's close and the label editor's start, or stop at the user's first press or key, such as the named field of a new object. (The review of this commit found that the named field's first focus waits for reads too, and other comparable places; see `commit-summary-262-review-fixes.md`.)
- **Tests:**
  - `apps/web/test/focusMoves.test.ts`, the rule:
    - free where the focus was, at the body, and at a canvas;
    - not free in an input, a text area, a choice, or editable content that took it;
    - free in the field it started in.
  - `apps/web/test/touchEdits.test.tsx`: with the frame after `Details` held, the Name field that takes the focus keeps it, and the sheet stays open. Without the fix, the head's button takes it.
  - `apps/web/test/touchModel.test.tsx`: the name of a new property takes the focus once its row comes. With the write's answer held while the Documentation field takes the focus, the field keeps it when the row comes. Without the fix, the row's name takes it.
  - `tests/gui/specs/touch-shell-views.spec.ts`: the flow now presses the action bar's `Details` and focuses `Rows per Column` before the frame, which makes the failure certain without the fix.
    - It does so in one evaluation in the page: the click, then the microtasks in which React shows the folded sheet's field, then the focus.
    - After Enter it checks that the field shows 100 and is visible, so the sheet is open, and that the field keeps the focus.
    - The field is found also while hidden (`includeHidden`), as the folded sheet holds it.

No Archi source is involved.

## Validation

- `pnpm check` passed: 3295 unit tests, with 1 skipped, and the 20 performance tests.
- The two new web tests of the sheet and the property list fail without their fix, the head's button and the row's name taking the focus.
- On fresh smoke stacks, HealthyData at `origin/main` `f6071c6`:
  - without the fix in `openSheet`, the flow `touch-shell-views` failed on touch-phone, as it does in CI: the field lost the focus;
  - with the fix, `pnpm test:gui --trace off` for `touch-shell-views`, `touch-shell-edits`, `touch-shell-model`, `touch-shell-picker`, `touch-shell-sheet`, and `touch-shell.spec` in the three touch projects: 43 passed and 5 skipped;
  - after the last change to the flow, its check that the field shows, `touch-shell-views` again in the three projects: 6 passed.

## Known limitations

- A button that takes the focus before such a frame still gives it to the move. A button takes no typing, and a person cannot reach one within a frame.
