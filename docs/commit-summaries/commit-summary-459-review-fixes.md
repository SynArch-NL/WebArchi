# Commit summary: the review fixes of the Validator's IDs to repair (#459)

Refs #459.

## Scope

The agent's own review of the pull request of #459 (reviewer agents for correctness, documentation and the rules, and security and tests; then a second agent that tried to refute every finding; posted as a comment review on `620a4f9`). Of ten candidates none was refuted; two described the same defect and were merged, so nine findings stand: two P2 and seven P3. All nine are handled here: six by a change of code and tests, three by a correction of the documents.

## Findings and what changed

- **With every rule off, no IDs to repair show** (P3, `ValidatorPanel.tsx`, `ValidatorSheet.tsx`). Stays in the code: the web validates only with at least one rule on, and an empty `checks` asks the app-api for every check, so a validation without checks would need a change of the contract, which #459 does not hold. The documents now say so: the text with every rule off (`validator.noRules`) says that no IDs to repair are listed, ADR-0007 (choice 9) says it, and choice 1 of the first commit summary, which said that the rules do not turn the list off, is corrected there.
- **A refused `New ID` keeps the stale version** (P3, `apps/web/src/model/idRepair.ts`). The Validator now validates again after every repair, also a refused one, so the list holds the object's version of now (or no longer holds it) and a retry is not refused again. ADR-0007 (choice 9) says so. Test: a repair refused with `ConflictingChange` reads the validation again, and the retry sends the new version (fails with the old condition `result !== undefined`).
- **"Everything is OK" under the IDs to repair** (P3, both shells). When Archi's checks find nothing but IDs are listed, the OK row of the classic tree and the OK note of the touch sheet now say "The checks find nothing else." (`validator.invalidIds.nothingElse`); without IDs to repair they still say "Everything is OK". This also resolves the known limitation that the first commit summary recorded for the classic shell. Tests in both shells (fail when the OK text is always Archi's).
- **The intro states the wrong consequence** (P3, `packages/texts/src/en.ts`). It now says that the model cannot be exported with such an ID, or its export is refused when it is imported again: with white space or half of a surrogate pair the export itself fails (ADR-0007, choice 7). The comment on the touch count and choice 5 of the first commit summary are corrected the same way.
- **Choice 3 holds for the classic shell only** (P3, the first commit summary). Corrected there: the classic Validator says "The model has changed since." after an Undo; the touch sheet keeps its result until Validate, as after every edit.
- **The ADR index does not name choice 9** (P3, `docs/adr/README.md`). The row "Which IDs an object may have" now names the repair with `New ID` in the web's Validator and issue #459.
- **The shortening of a long ID and the ID beside a named object are untested** (P2). Both shells' tests now assert `ID <the first 60 characters>… (250 characters)` beside the named object, and a new test shows that an ID of 70 characters outside the Basic Multilingual Plane is counted in code points and not cut inside one. They fail with the shortening switched off, and with the ID split into UTF-16 code units.
- **The touch count's level is untested** (P2). The touch test now asserts the error icon on the count when the only error is an ID to repair besides warnings; it fails without the term that counts them as errors.
- **The waiting of `New ID` is untested** (P3). A test of each shell holds the operation's answer and asserts that the buttons are disabled while the repair runs; each fails without its `disabled`.

## The first commit summary

Besides the corrections named above, its validation now states the result of the smoke run that had not finished when the first commit was made: 169 of 169 smoke steps and `validator.spec.ts` 3 of 3, with HealthyData `main` at `7befee5`.

## Validation

- Targeted: `apps/web/test/validator.test.tsx` (20 tests) and `apps/web/test/touchTools.test.tsx` (11 tests) pass; every mutation named above makes at least one of them fail. `pnpm docs:check` passes.
- `pnpm check` on the head of these fixes (838dc49): passed, 5,526 tests and 2 skipped; the performance budgets 24 of 24.
- No smoke run in this round: the smoke suite and the whole GUI suite run in the pull request's CI. The last local smoke run was the one of the first commit, with HealthyData `7befee5`.

## Known limitations and follow-up

- With every rule of the Validator off, the IDs to repair are not listed; turning one rule on shows them. A validation that asks for no check would need a change of the app-api's contract, which is not planned.
