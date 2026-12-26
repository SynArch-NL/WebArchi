# Commit summary: a control shows the value whose edit waits behind a gesture

Refs #510, pull request #559. It builds on `docs/commit-summaries/commit-summary-510-undo-across-views.md` and on the shared controls of `main` (#305, pull request #555), which were merged into the branch before it.

## Scope

What the two changes do together, with the findings of the agent's third review of the pull request on it (five after the refutation, two P2 and three P3; two are fixed in the code, and three are named as limitations). Since #305 a swatch or a number field keeps showing the value applied until the editing is at rest, and then the stored one. Since #510 a direct edit asked for while a gesture waits takes its turn behind it, before it reaches the command stack. The editing did not count such an edit as under way, so a notice or a read in the meantime put the old value back in the control until the edit was made and read.

## Main changes

- `apps/web/src/editing/EditingContext.tsx`: a step that waits for its turn counts as asked for and as under way for the controls and for the rest of the editing (`queue`, `asked`, `underWay`), from when it was asked for until the command stack has it. The stack itself is not busy for it, so the reads that the gesture waits for go on.
- `apps/web/src/model/appliedValue.ts` asks for that instead of the state of the stack. So a value chosen again after Default or Undo is sent also while all three wait, and a value read meanwhile does not take the place of the one that waits.
- `apps/web/test/appliedValue.test.tsx`: three tests of a control whose edit waits, each for a swatch and for a number field.
- ADR-0014 names two more cases of an Undo with edits in two views (#567).

## Archi

Nothing ported.

## Validation

- The tests fail when the waiting steps are not counted: as under way for the rest, as asked for, or as under way for a control.
- `pnpm check`, with `main` at `57994084` merged in: passed, with 6,019 unit tests (2 skipped) and 32 performance tests.
- Not run: the smoke suite and the GUI tests, which the pull request's CI runs. No Trilibre commit was tested in this round (`main` was `0c7ab0c`).

## Known limitations and follow-up

- A text field keeps its own rule (#305): while its edit waits, a read of the view shows the stored text in it until the edit is made and read. The text is stored all the same.
- An Undo with edits in two views within the time of a wait: #567.
