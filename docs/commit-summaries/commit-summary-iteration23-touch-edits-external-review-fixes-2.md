# Commit summary: fixes after the second external review of the touch shell's edits (iteration 23, T3)

## Scope

The external review of pull request #184 at `c607973` has one finding, which survived the attempt to refute it and is fixed here.

## Changes

- **A creation in a view that takes no change says so to its caller** (P2, `views/viewEdits.ts`).
  - After an edit whose outcome is not known, the view takes no change until a read after it is shown. `createAt` then asked `guardedInOrder`, which starts nothing and shows its notice, but still answered that the edit was asked for.
  - The touch shell's picker therefore remembered the type as used. The classic shell's palette put its tool away, though nothing was made; the code moved unchanged in `commit-summary-iteration23-view-edits.md`, so the classic shell behaved so before as well.
  - `createAt` now answers what came of it (`CreateOutcome`): `asked`; `unready`, without the engine or the class's top-level folder; or `frozen`, which it checks first and says with the view's notice.
  - The picker remembers only an `asked` type and adds its own message only for `unready`.
  - The classic shell puts the palette's tool away only for `asked`: a frozen view keeps the tool in hand, a deliberate change of the classic shell for the same cause, as `AGENTS.md` asks of a bug's comparable places.
  - A preparation that a refusal before it drops later, after the picker closed, still cannot be told to the picker; the type was chosen, and the refusal's notice says why nothing was made.
- **Tests:** `apps/web/test/touchEdits.test.tsx`, 1 new test: in a view frozen by a lost answer, the picker's `New` sends nothing, shows the view's notice and not its own, and remembers no type.

## Archi sources

None.

## Validation

- `pnpm check`: green (259 test files, 3,030 tests passed and 1 skipped; the 20 performance tests).
- A clean smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`): `pnpm test:gui` of the touch shell's flows and the classic shell's that create objects (`diagram-editing`, `quick-add`, `arm`), 27 passed and 4 skipped. The smoke suite and the rest of the classic shell's GUI suite ran at `2a9c717`; this fix touches the answer of a creation only.

## Limitations and follow-up

None beyond those of `commit-summary-iteration23-touch-edits.md`.
