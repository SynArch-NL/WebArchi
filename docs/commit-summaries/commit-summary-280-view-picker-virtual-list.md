# Commit summary: the touch shell's view picker renders only the rows in sight (#280)

## Scope

Issue #280, found in the agent's review of #279 (#183). The touch shell's view picker rendered every view it had read as a row of its own, each with two buttons. Since #183 it reads the next 5,000 views on request, so a model of many views could put tens of thousands of rows in the page, and every keystroke filtered and rendered them all again. The branch is `feat/280-view-picker-virtual-list` from `main` at `55f0a57`.

## Changes

- **`apps/web/src/touch/ViewPicker.tsx`:**
  - The list of all views is virtual, through TanStack Virtual as the add picker's list is (`AllViewRows`). Only the rows in sight of the picker's scroll element, and ten beside them, are in the page.
  - Each row is measured, so a long name that wraps keeps its height.
  - The list stays a list named "All views". Its rows carry the list's size and their place in it (`aria-setsize`, `aria-posinset`), as most of them are not in the page.
  - The list lies below the recent views and the notes, in the same scroll element. Their height is the virtualiser's margin (`scrollMargin`). A `ResizeObserver` measures it whenever the scroll element or what lies above the list changes size, and again when an element there comes or goes.
  - The recent views, at most five, stay a plain list. The notes and `More views` stay as they were.
- **The web tests' layout** (`apps/web/test/layoutHeight.ts`):
  - happy-dom lays nothing out, and `useLayoutHeight` gives elements their heights. It now also gives the touch shell's scroll element of pickers and lists (`pickerBody`) the test's height.
  - It gives their virtual rows (`virtualRow`) 48 px, the height of a row on a phone, so that a list of a few dozen rows is in the page whole.
  - Six test files stubbed `pickerBody` for themselves; those stubs are gone.
- **Tests:**
  - `apps/web/test/touchShell.test.tsx`, with 10,000 views read in two answers:
    - the list names 10,000 rows and holds fewer than 200 in the page;
    - scrolled to the end it shows the last view, still with fewer than 200;
    - "map 1" typed filters them in the browser to 1,111, with fewer than 200 in the page.
  - `apps/web/test/touchEdits.test.tsx`: the add picker's test of #183 now looks for `Show all n matches` alone. With rows of 48 px the picker's `Show all types` is in the page too.
  - `tests/gui/specs/touch-shell-many-views.spec.ts` (#183), on the phone:
    - the list holds fewer than 200 rows in the page throughout, with the first 5,000 views and with all 5,002;
    - scrolled to the end, it shows "Map" last and the last view of the one name before it;
    - "capability" typed filters the 5,002 views read to 5,001, with fewer than 200 in the page, and the last of them opens after a scroll to the end;
    - the second part scrolls to the end before it opens "Map".
- **Documents:** `docs/touch-shell-plan.md` §2.2 and `docs/testing.md`.

No Archi source is involved: the view picker has no counterpart in Archi.

## Validation

- `pnpm check` passed: 3288 unit tests, with 1 skipped, and the 20 performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`: `pnpm test:gui --trace off` for the flows of the view picker, `touch-shell-many-views`, `touch-shell.spec`, `touch-shell-views`, `touch-shell-model`, and `touch-shell-back`, in the three touch projects: 42 passed and 3 skipped, and `touch-shell-many-views` in `touch-phone-alone` in 14.4 s, where it took 27.0 s with every row in the page (#183).
- Not tested: a real phone, which the user tries on the preview.

## Known limitations

- A row that scrolls out of sight leaves the page, and with it the focus of a keyboard on one of its buttons, as in the add picker's list.
