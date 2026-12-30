# Commit summary: the owner's choice on a step whose edit is not made (#567)

Records the owner's answer of 2026-12-29 to the question that pull request #674 raised. Documents only: the pull request built what the owner chose.

## Decision

An Undo that is pressed while the last edit is still being saved **does nothing** when that edit turns out not to be made: when it is refused, changes nothing, or has its answer lost. The same holds for a Redo, for a second Undo or Redo right behind one that is refused, and for a Redo right after a new edit, also when that edit changes nothing. Not chosen: undoing or redoing the edit before it, as until now, which can take an older edit away that the user did not mean.

## Changes

- ADR-0014: the bullet on the edit that a step is bound to says that the owner chose it.

## Validation

- `pnpm docs:check` and Prettier.
- `pnpm check` passes with `main` at `657c83b9` merged in, which has the change of #663: 9,499 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite was not run here: it runs in the pull request's CI, with Trilibre at its current `main`.

## Known limitations

Those of the first part, which the next two pull requests of #567 settle.
