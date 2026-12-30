# Commit summary: the command stack holds one line, and an Undo is of the edit that it was asked for (#567)

Refs #567: the first of three pull requests. The second lets the web take its places in this line, and the third the edits that read first.

## Scope

- The command stack of a model holds one line: every edit, Undo, and Redo has its place in it from when the stack is asked for it, and nothing overtakes. An edit that is not known yet can take its place first.
- An Undo or a Redo is bound to its edit when the command stack gets it. When that edit is refused, dropped, or changes nothing, the step does nothing. Before, it undid the edit before that one.
- The web keeps its orders per view (`apps/web/src/editing/askedOrder.ts`) and takes no place in the line yet.

## Changes

- **`packages/editing/src/command-stack.ts`:**
  - `ask` gives an edit its place. `Place.before` waits for all that was asked for before it, and `Place.end` gives the place up; `run` hands the edit over in its place, or asks for it then.
  - `undo` and `redo` are bound to the edit that `next` tells. In its turn a step tells its edit, or that there is nothing to do (`StepTurn`), and what comes after it waits for that in both cases.
  - `settled` waits for what was handed over before the first edit that is not, so that whoever holds a place never waits for itself.
- **The web, only where the new contract asks for it:**
  - `EditingContext.tsx` and `historySteps.ts` pass on to the open views that a step has nothing to do.
  - `views/viewEdits.ts` takes back in that turn what the view showed of the step, and drops the edits made on that scene. That replaces the branch for a step that turned out to be of another edit, which cannot happen any more. So the views compare no edits, and `HistoryStep` names none.
  - Three comments say that what a step changes, and not which edit it is of, is known only in its turn.
- **Documents:** ADR-0014 (what a step is bound to, what a view does when it has nothing to do, and the known limitations of the order), and `docs/testing.md`.

## Choices

- **A step whose edit is not made. Chosen:** it does nothing, without a notice of its own: a refused edit has one. **Not chosen:** undoing the edit before it. The user meant the last one, and would lose an older one.
- **A second Undo while the first is refused and stays in the history to be tried again (#487). Chosen:** it does nothing, as its own edit lies under one that is still there. **Not chosen:** letting it try the first one again, as before: it was asked for another edit.
- **A Redo right after a new edit that comes to nothing. Chosen:** it does nothing, and what there was to redo is still there for the next one. **Not chosen:** binding it to what would be left then, a second rule for one key.
- **An Undo of an edit whose answer is lost,** which may be stored. **Chosen:** it does nothing. The user has the message that it is not known whether the edit was done, and the next read shows what is stored; an edit that is there after all is changed back by hand. **Not chosen:** undoing the edit before it, as before, which the user did not mean.
- **A Redo right behind an Undo that is refused, or an Undo right behind a refused Redo. Chosen:** it does nothing, as the two are of one edit. **Not chosen:** making an older undone edit again, or undoing an older one, as before.

## Archi

No Archi source was ported. The behaviour follows Archi's one command stack per model (`EditorModelManager.createNewCommandStack`), with waiting added. An edit that changes nothing is not kept, as there; but an Undo that was asked for before that is known is not of an older edit, where Archi knows it before the Undo.

## Tests

- `packages/editing/test/line.test.ts` (new): the places, giving one up, who waits for what, and the edit that a step is bound to; and random sequences of edits and steps, handed over and answered in any order, against a stack that does each at once.
- `packages/editing/test/command-stack.test.ts`: a step tells in its turn also that there is nothing to do.
- `apps/web/test/afterUndo.test.tsx`: an Undo of an edit under way that is refused, and of one that changes nothing; two Undos then; and the Undo behind one that is refused and stays in the history, of which the view takes back what it showed. Seven tests held the old rule and hold the new one now. `relationshipsBefore.test.tsx` had one more.

## Validation

- `pnpm check`: green. 469 test files, 9,345 tests passed and 2 skipped; performance suite: 7 files, 32 tests.
- `pnpm smoke:integration` on a clean smoke stack with Trilibre `main` at `fd524bf`: 174 of 174 steps. The GUI specs of the edits and their Undos on it (`editing`, `quick-edits`, `diagram-editing`, `formatting`, `touch-shell-edits`): 48 passed, 2 skipped. The pull request's CI runs the whole GUI suite.
- Each rule was taken out by itself, and a test failed each time: the binding, the place of an edit, giving a place up, what `settled` and `before` wait for, telling of a step with nothing to do, and the take-back in the view.
- Not run: the comparison with Archi's images, as no figure, connection, or text is drawn in another way.

## Known limitations and follow-up

All of these are #567, for its next two pull requests, and ADR-0014 names them:

- The direct edits still overtake an edit that waits in a view.
- An Undo that waits in a view is bound only when its turn there comes. So it undoes the edit before when the one that it waits for is dropped in the view, and the second of two may meet an edit that was made in another view after them.
- An edit that reads its versions first is in the order only once it has them.
- After an Undo that went at once while an older edit still waited, the Redo is gone once that edit is stored.
