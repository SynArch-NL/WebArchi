# Commit summary: fixes after the external review of the expanded details sheet (iteration 23, #186)

## Scope

The external review of pull request #188 at `1cb473f` has one finding, which survived the attempt to refute it and is fixed here.

## Changes

- **The message after an edit outlives a change of the view again** (P2):
  - `1cb473f` moved `UndoOffer` into `TouchView` to place it by the view's sheet. `TouchView` is keyed by its view, so leaving a view within the five seconds of an offer, for another view or the screen without one, unmounted the message. The new one began from the command stack as it was and offered nothing. Before, the open model's message outlived the view.
  - `TouchModel` again shows the one message of the open model (`touch/TouchModel.tsx`). It now also keeps whether the details sheet is expanded, which `TouchView` takes as a prop, so that the message is hidden under the covering sheet below 1024 px and keeps beside the panel from them.
  - Another view starts with the sheet folded, as it did when the view kept it.
- **Tests:** `apps/web/test/touchEdits.test.tsx`, 1 new test: an edit's message stays when the view is left within its time, here for the screen without a view, whose picker opens over it. It fails at `1cb473f`.

## Archi sources

None.

## Validation

- `pnpm check`: green (259 test files, 3,036 tests passed and 1 skipped; the 20 performance tests).
- A clean smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`): `pnpm test:gui touch-shell`, 11 passed and 4 skipped, in the phone, tablet, and PC projects. The CI runs the smoke suite and the classic shell's GUI suite.

## Limitations and follow-up

None.
