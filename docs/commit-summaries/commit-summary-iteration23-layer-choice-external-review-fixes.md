# Commit summary: the external review of the add picker's choice of layer (#227)

## Scope

This commit fixes the one finding of the external review of fc74dda (`commit-summary-iteration23-layer-choice.md`).

## The finding

**P2: the device decided, not the input.** After a choice of layer, the search field took the focus again when the device's first pointer was fine (`(pointer: fine)`). A device with both a mouse and a touch screen, such as a convertible or a PC with a touch screen, answers that for a finger's tap too. The tap then opened the screen's keyboard over the list, which a finger's choice was to keep in view.

It held: it could not be refuted.

## The fix

The input that made the choice decides (`apps/web/src/touch/AddPicker.tsx`). The picker notes the last pointer's type and the keyboard, on the window, before the page's handlers see them:
- after a choice by a mouse or the keyboard, the search field takes the keys again;
- after a choice by a finger or a pen, it does not.

## Tests

- `apps/web/test/touchViews.test.tsx`: a layer chosen by a finger leaves the search field unfocused, and one chosen by a mouse gives it the focus.
- `tests/gui/specs/touch-shell-picker.spec.ts`: a finger's choice leaves the search field unfocused in the three touch projects, the PC with a touch screen among them, whose first pointer is a mouse.

## Validation

- **`pnpm check`** passed: 3187 unit tests, with 1 skipped, and the performance tests.
- **On the smoke stack**, with HealthyData at `origin/main` `f6071c6`:
  - `touch-shell-picker.spec.ts` twice per touch project: 12 of 12;
  - the views and connect flows, which choose in the list: 12 of 12.
