# Commit summary: the third review fixes of what a view shows after an Undo or a Redo (#566, #585)

Refs #566, #585, and #567. It builds on `commit-summary-566-review-fixes-2.md`. The third review of pull request #597, of the second round of fixes at `bd22283`: four findings after the refutation (two P2, two P3).

## Scope

One finding is fixed in the code. The other three are limits of the order that `main` has too or that an issue of its own ends; ADR-0014 names them now.

## Findings and what changed

1. **A replace in the view, asked for while an Undo waited for its turn, stored the text from before that Undo over it, without a notice** (third-1, P2). What a gesture reads waits for the steps that the command stack has, and that Undo is not there yet. The replace is now not made while an Undo or a Redo waits, with the notice of the other gestures, and so are a rename in place and Delete from Model, which waited in the same way: `refusedForStep` of `apps/web/src/views/viewEdits.ts`, which the Find/Replace of a view asks too (`apps/web/src/views/viewFind.ts`), in both shells.
2. **An Undo that waits for a question in a view behind another tab stops the gestures of every open view, and the direct edits wait without a word** (third-2, P2). It stays, and ADR-0014 names its reach. The Undo has to wait there: what it undoes else is an older edit. What the user lacks is to see the question, which is #573.
3. **ADR-0014 and a header said without an exception that an Undo never undoes an older edit** (third-3, P3). An edit that reads the versions that it expects first, such as a rename in place, is in the order only once it has them. Both say so now; it is so on `main` and is part of #567.
4. **After an Undo that went at once while an older edit still waited, the Redo is gone once that edit is stored** (third-4, P3). It is so on `main` too, ADR-0014 names it, and it is part of #567.

## Choices

- **A replace, a rename in place, and Delete from Model while an Undo waits. Chosen:** not made, with the notice. **Not chosen:** letting them wait until no Undo waits. The same wait serves the edits that read in their own place in the view's order, and one of those would wait for an Undo that waits for it.
- A rename in place of a component's own text, such as the content of a note, reads nothing, but is not made either: the text that the user would change may be the one that the Undo takes back.

## Tests

- `apps/web/test/afterUndo.test.tsx`: the three among the gestures that are not made, with a notice, while an Undo waits (95 tests in the file). Each fails when its refusal is taken away.

No Archi source was ported.

## Validation

- `pnpm check`: green. Unit suites: 426 files, 7,277 tests passed and 2 skipped; performance suite: 7 files, 32 tests.
- `pnpm smoke:integration` and the GUI specs that the pull request touches, on the code of the second round (`bd22283`), on a clean smoke stack with Trilibre `main` at `f1d63cd`: 174 of 174 steps, and 67 GUI tests passed with 2 skipped (diagram editing, connections, acceptance, clipboard, quick edits, ARM, live updates, find and replace, and the touch shell's edits and connections). The flow "quick moves by the keys keep their place", which failed once in the first round, passed. After it, this round changes only what is refused while an Undo waits; the pull request's CI runs the whole suite.

## Known limitations and follow-up

- #567: the direct edits, an edit that reads its versions first, and the Redo after an Undo that went at once.
- #573: a question in a view behind another tab.
