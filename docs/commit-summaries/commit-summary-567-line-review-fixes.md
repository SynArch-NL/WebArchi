# Commit summary: the review fixes of the line in the command stack (#567)

The agent's own review of [the first part of #567](commit-summary-567-line-in-the-command-stack.md), pull request #674, had four findings (2 P2, 2 P3), and the refutation refuted none. All are fixed here. It found nothing wrong in what the code does, and this round changes no behaviour: tests, documents, and two comments.

## Findings

1. **No test held that a gesture under way ends, and that moves by the keys are dropped and counted, when a step turns out to have nothing to do** (P2). The tests that `main` had for this were rewritten for an edit of which the view shows nothing, so they did not come into that branch of `begin` in `views/viewEdits.ts`. `apps/web/test/afterUndo.test.tsx` has both again behind an Undo that is refused and stays in the history. The drag is held without a read of the view, and another drag right after it is stored where it was dropped.
2. **The scene after a refused edit whose Undo does nothing was compared only after the read** (P2), which puts a wrong scene right. The test holds the reads now, compares the scene before them, and makes a second drag of the same object then, which has to be stored from the old place.
3. **ADR-0014 and the choices left out two cases in which a step does nothing** (P3): an edit whose answer was lost, and a Redo right behind a refused Undo, or an Undo right behind a refused Redo. ADR-0014 names both, with when a view takes back what it showed, and so does the header of `command-stack.ts` for the first. The first commit summary has them under its choices.
4. **The comment of `undo` in `EditingContext.tsx` promised too much** (P3) for an Undo that waits in a view: it undoes the edit before when the one that it waits for is dropped there. The comment says so, as a known limitation, until the next pull request.

## Choices

- **An Undo of an edit whose answer is lost. Chosen:** it does nothing, as the first part does. The user has the message "Whether … was done is not known", and the read after it shows what is stored. Tried in the web's tests: an edit that is there after all is changed back by hand, and Undo takes that back again. The next Undo is of the edit before the lost one; when both changed one object, the app-api refuses it as a conflict, and it leaves the history. **Not chosen:** undoing the edit before it at once, as `main` does, which the user did not mean.
- **A step right behind the opposite one that is refused. Chosen:** it does nothing, as the two are of one edit. The next one finds what was there before. **Not chosen:** a step of an older edit, as `main` does.

## Tests

- `apps/web/test/afterUndo.test.tsx`: the two tests of finding 1, and that of finding 2. The two tests of an edit that does not come into the history have a third case, a lost answer.
- `packages/editing/test/line.test.ts`: a step right behind the opposite one that is refused.

Each of these was taken out of the code by itself, and fails in `afterUndo.test.tsx`:

- reporting the moves by the keys: the test of the keys;
- ending the drag: the test of the drag, and without both, both tests;
- leaving the scene alone when the step was shown on one that is gone: the test of finding 2;
- the binding of a step in its turn: 12 tests there, the lost answers among them, and 9 of `line.test.ts`, the new ones among them.

## Archi

Nothing ported.

## Validation

- `pnpm check` passes: 9,351 unit and component tests (2 skipped) and the 32 of the performance suite.
- By themselves: `afterUndo.test.tsx` (101 tests) and `line.test.ts` (16), ESLint on the changed files, the types of the web and of the editing package, and `scripts/check-docs.mjs`.
- The smoke suite was not run here after this change, which touches no code that runs: it runs in the pull request's CI, with Trilibre at its current `main`.

## Known limitations

Those of the first part, which the next two pull requests of #567 settle.
