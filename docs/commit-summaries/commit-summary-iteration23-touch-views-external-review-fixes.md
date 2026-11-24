# Commit summary: the external review of the views in the touch shell (iteration 23, T6)

## Scope

The fix for the external reviewer's review of `79dda2d` on pull request #192 (#174): one finding, P2.

## Finding and change

**A legend's number field took a fraction or an exponent as its whole part.** `parseInt` turned 1.9 into 1 and 1e2 into 1, so an unexpected setting was stored. The finding stands: the field's own handlers commit the text, so the browser's check of whole steps does not stop it. The field now takes a whole number only (`wholeNumberOf` in `apps/web/src/touch/ObjectFields.tsx`), with a sign and spaces around it. Any other text is refused, and the field shows the stored value again, as a text that is no number already did.

## Tests

New unit tests in `apps/web/test/wholeNumber.test.ts`: whole numbers with a sign and spaces are taken; a fraction, an exponent, an empty text, words, and a hexadecimal number are refused.

## Validation

- `pnpm check`: green (264 test files, 3,066 tests passed and 1 skipped; the 20 performance tests).
- The smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`): `pnpm smoke:integration` 151 of 151 steps, and `pnpm test:gui` with `touch-shell-views.spec.ts` and `touch-shell-model.spec.ts`, 12 passed in the three touch projects. The legend's rows typed beyond their limit are among them. The rest of the GUI suite ran on `72184b6`, and this fix changes only the number field's reading of its text.
