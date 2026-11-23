# Commit summary: the action bar does not cover the expanded details sheet in the touch shell (iteration 23, #186)

## Scope

Issue #186, a bug of T3 (#171) found on a phone on the preview, on the branch `fix/186-touch-action-bar-sheet` from `main` at `7e3e850`. Below 1024 px the details sheet rises from the bottom edge when it is expanded. The action bar of the selection, docked at the bottom on a phone and floating beside the selection on a tablet, stayed over it, hid its sections, and covered them with buttons that act on the view.

## Changes

- **What lies at the bottom gives way to the expanded sheet below 1024 px** (`touch/TouchView.tsx`, `touch/TouchModel.tsx`):
  - the action bar, docked or floating;
  - `⤢`;
  - the message after an edit, whose Undo stays in the bar as `↶`.

  They come back when the sheet folds. From 1024 px the sheet is a panel at the right and they stay as they are.
- **The comparable places** that the issue names were checked:
  - the menus and the picker are modal and lie over the sheet when asked for;
  - the banner of Select Several lies at the top;
  - the label editor lies over its figure.

  None covers the sheet.
- **`touch/compact.ts`** gives the expanded width (`useExpanded`, from 1024 px) beside the compact one, from one hook of a media query.

## Tests

- `apps/web/test/touchEdits.test.tsx`, 2 new tests:
  - at 500 px the expanded sheet takes the action bar and `⤢` away until it folds;
  - at 1024 px they stay.

  The first fails without the fix.
- `tests/gui/specs/touch-shell.spec.ts`: in the phone and tablet projects the action bar and `⤢` give way to the expanded sheet and come back when it folds; on the PC the bar stays.

## Archi sources

None.

## Validation

- `pnpm check`: green (259 test files, 3,034 tests passed and 1 skipped; the 20 performance tests).
- A clean smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`): `pnpm test:gui touch-shell`, 11 passed and 4 skipped, in the phone, tablet, and PC projects. The smoke suite and the classic shell's GUI suite were not run: the fix touches only the touch shell's view and model screen, and the CI runs them.

## Limitations and follow-up

None.
