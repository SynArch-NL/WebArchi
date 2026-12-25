# Commit summary: a control shows the value whose edit waits behind a gesture

Refs #510, pull request #559. It builds on `docs/commit-summaries/commit-summary-510-undo-across-views.md` and on the shared controls of `main` (#305, pull request #555), which were merged into the branch before it.

## Scope

What the two changes do together. Since #305 a swatch or a number field keeps showing the value applied until the editing is at rest, and then the stored one. Since #510 a direct edit asked for while a gesture waits takes its turn behind it, before it reaches the command stack. The editing did not count such an edit as under way, so a notice or a read in the meantime put the old value back in the control until the edit was made and read.

## Main changes

- `apps/web/src/editing/EditingContext.tsx`: a step that waits for its turn counts as under way for the rest of the editing (`queue`), from when it was asked for until the command stack has it. The stack itself is not busy for it, so the reads that the gesture waits for go on.
- `apps/web/test/appliedValue.test.tsx`: a control shows the value applied while its edit waits, never the old one, and the stored value after the read; for a swatch and for a number field.

## Archi

Nothing ported.

## Validation

- The new test fails when the waiting steps are not counted.
- `pnpm check`, with `main` at `57994084` merged in: passed, with 6,015 unit tests (2 skipped) and 32 performance tests.
- Not run: the smoke suite and the GUI tests, which the pull request's CI runs. No Trilibre commit was tested in this round (`main` was `0c7ab0c`).

## Known limitations and follow-up

None beyond those of the earlier summaries.
