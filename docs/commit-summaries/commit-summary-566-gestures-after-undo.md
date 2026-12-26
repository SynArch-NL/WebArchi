# Commit summary: a view shows at once what an Undo or a Redo leaves, and a gesture right after it stands (#566, #585)

Closes #566 and #585, which are decided together: what a view does with a gesture between an Undo or a Redo and the read that follows it.

## Scope

An edit of a view shows at once (#448), but an Undo or a Redo of it showed nothing before the view had read itself again. A gesture in between was built on a scene that no longer held:

- A drag was stored at a wrong place without a conflict, or refused as a change "perhaps by someone else".
- An Order ▸ or a Delete from View (keep children) named a sibling as it was before the step, and was refused.

The view shows now at once what an Undo or a Redo leaves of its edits, as Archi does, and follows the versions that the step leads to. So a gesture right after it is stored where it was dropped. The two gestures that name every child of a container are made on a read of their own after every Undo and Redo. This holds in both shells, which share this code.

## Main changes

- **What an edit changed on the scene, both ways** (`apps/web/src/views/sceneChange.ts`, new). It tells what differs between the scene before an own edit and the one after it, as the app-api stores it: containers, places in them, the order of the children, ends and bendpoints, the router, and the components that left or came. It puts either side on the scene as it is then.
- **The steps as the open views follow them** (`apps/web/src/editing/historySteps.ts`, new, and `EditingContext.tsx`). A view hears of a step when it is asked for, when it is handed over to the command stack, when its turn comes, and when it ended. What a view showed of an edit is kept with the edit, so it is there when the view was closed and opened again.
- **The view's edits** (`apps/web/src/views/viewEdits.ts`). The view shows the step, keeps its reads away while the step is under way, and goes back when it is refused, with the edits made after it dropped and counted. A gesture that is built on the scene is refused with a notice while a step waits for its turn. `OwnStored` and `storedBy` moved to `ownScene.ts` unchanged.
- **The command stack** (`packages/editing/src/command-stack.ts`): `next` tells what an Undo or a Redo asked for now will apply to, from the history and from what waits. `undo` and `redo` tell in their turn what they do apply to.
- **The own versions** (`packages/editing/src/own-versions.ts`): `followStep` takes the place of `forget`. The versions of views and components are followed after a step, and a component that no view shows as the step leaves it keeps meeting the conflict. The versions of other objects are forgotten, as before. After a step whose answer was lost, those of what it names are forgotten: without that, every later drag of the object was refused.
- **Every Undo and Redo counts until the read** for Order ▸ and Delete from View (keep children) (`apps/web/src/editing/addedObjects.ts`). `bringsObjects`, which told the ones that count before, has no use any more and is removed; the app-api's tests hold `mayBringObjects`, which tells it of another tab's changes, in its place.
- **The notice of a gesture that could not read the view** no longer speaks of new objects alone, as the gesture now reads the view after every Undo and Redo.
- **ADR-0014** has a bullet for the choice with the alternatives, and no longer lists the two cases as known limitations. `docs/testing.md` says where the tests hold what.

## Choices

- **What a view does with such a gesture. Chosen:** show at once what the step leaves. A user does not notice the time between the step and the read, as in Archi. What bounds the risk of a scene that the web works out:
  - The app-api takes a step only when everything that the edit changed still has the versions that the edit left, so it goes back to what the view showed before.
  - The gestures that depend on more, the order among all children, read the view themselves.
  - The scene lasts until the read right after the answer, and a refusal takes it back with what was built on it.
- **Not chosen:** taking no gesture until the read. A user who undoes and goes on loses the gesture each time.
- **Not chosen:** letting the gesture meet a conflict. The notice blames someone else for the user's own Undo, and the whole model is read again.
- **Order ▸ and Delete from View (keep children). Chosen:** every step counts until the read, as #585 proposes, at one read more for such a gesture in that short time. **Not chosen:** only the steps that bring objects, now that the scene is right after the others too. These gestures write the place of every child, and the web cannot know the stored place of a sibling that the undone edit did not know.
- **While a step waits for its turn** behind an Order ▸ that waits itself. **Chosen:** a gesture that is built on the scene is not made, with a notice. **Not chosen:** working out what the step will apply to from what every view has not handed over yet, for a case that takes four actions within one write.
- **A gesture under way at the Undo. Chosen:** it ends without a result, as in Archi. Moves by the keys that have not come to rest are reported first, and the Undo undoes them.
- **An Undo whose outcome is not known. Chosen:** the view takes no change until it is read, as after an edit, with a notice. That includes Order ▸, which was made before in that case; it still is in a view that shows nothing of the step.

## Archi

No Archi code was ported. The behaviour follows Archi's one command stack per model (`EditorModelManager.createNewCommandStack`), whose Undo and Redo change the diagram at once, and GEF's tools, which end a gesture when the command stack changed (`AbstractTool.handleCommandStackChanged`; GEF is EPL, and its code is not used).

## The neighbours

- **#507** (the entries of the menus before the read) stays open for new objects. What an Undo or a Redo of the view's own edits brings back is on the scene now, so the menus count it.
- **#567** (an Undo overtakes an edit that waits) stays open, but for moves by the keys that have not come to rest, which an Undo undoes now ("an Undo right after moves by the keys undoes them" in `afterUndo.test.tsx`).
- **#568** (moves by the keys at a refusal) stays open for refused edits. For a refused Undo or Redo they are dropped and counted.
- **#586** and **#587** are not touched. A view that was closed and opened again shows an Undo at once too, which #587 does not ask.

## Tests

- `apps/web/test/afterUndo.test.tsx` (new, 53 tests, over the view as stored): a drag right after the Undo and after the Redo of a nesting, a drag out of a group, Delete from View (keep children), a drag of its group, and an Order ▸ in its group, each while the step is under way and once it is answered and neither the edit nor the step is read. And the other cases above, among them several Undos in a row, a refused one, a lost answer, a mistaken expectation, a waiting one, and a view opened again. Order ▸ and Delete from View (keep children) after the Undo of a create, of a drag, of an Order ▸, and of a format, and after the Redo of a delete and of a drag out of the group.
- 42 of the first 45 of them fail on the code of `main`. The other three are the Redo of Delete from View (keep children) with neither read, and the two gestures after the Redo of a drag out of the group, which counted before.
- `apps/web/test/touchMenus.test.tsx`: the drag after an Undo and after a Redo, and Order ▸ after the Undo of a move, in the touch shell.
- `apps/web/test/ownScene.test.ts`: what each of twelve edits changed, both ways, and on a scene that someone else changed since.
- `apps/app-api/test/own-versions.test.ts`: eight edits that a view shows at once, each with its Undo, Redo, and Undo on a stored model. A gesture built on any read before or after them expects the stored version, and the app-api takes it.
- `packages/editing/test`: `next` against what a step does apply to in random sequences, and `followStep`.
- `apps/web/test/addedObjects.test.tsx` (#506): the ways that a view shows now at once say so, and its helpers moved to `apps/web/test/layeredView.tsx`. Two tests changed with the behaviour: Order ▸ after a lost answer uses an Undo in the model tree, which no view shows, and Order ▸ is made on the view as shown only once the view has read an Undo that brings nothing.
- `tests/gui/specs/diagram-editing.spec.ts`: a drag right after an Undo with the view's reads held, and the view opened again from what is stored. Its flow with Align Left right after the Undo of Send to Back found that a step which only orders the children left their versions behind, so that the Align was refused; the versions are followed now, and the unit tests have the kind.
- `tests/gui/specs/connections.spec.ts`: it waits for what is stored after the Undo of a reconnect, as the view shows it before that.
- Mutations, before the kind of Order ▸ was added, over `afterUndo`, `addedObjects`, `touchMenus`, and `ownScene`, and the tests of the versions and the stack where they apply. Each of the 25 fails at least one test:
  - nothing is shown of a step: 47 fail; what a step deletes stays: 8; a step keeps nothing for the next one: 8; the step is shown only in its turn: 36;
  - the versions are forgotten, as before: 17 of the web's, 5 of the editing package's, 6 of the app-api's; what no view shows is moved on: 1; a lost answer keeps them: 1; what comes back has no version: 1;
  - a step that brings nothing does not count (#585): 2;
  - nothing is dropped when a step is of another edit than expected: 1; a refused step leaves the scene: 1; a lost answer freezes nothing: 1; gestures are taken while a step waits: 1; a drag under way goes on: 1; moves by the keys are not reported first: 1;
  - reads are shown while a step is under way: 1; an edit that waits goes back to the scene without the step: 1; the stored sizes stay: 2; the shells do not hear of what came back: 1; a name is edited without its text: 1;
  - the order of the children is not kept: 7; what is nested does not move along: 6; a connection without its end is shown: 1; the stack does not count what is under way: 5; it counts what was dropped: 1.
- Two of the listed mutants of the command stack (`scripts/lib/mutants.mjs`) name the line as it is now; both are killed.

## Validation

- `pnpm check`: green. Unit suites: 413 files, 6,706 tests passed and 2 skipped; performance suite: 7 files, 32 tests.
- Smoke on a fresh smoke stack with Trilibre `main` at `0c7ab0c`: `pnpm smoke:integration`, 173 of 173 steps passed; the GUI specs `diagram-editing`, `connections`, `acceptance`, `clipboard`, `quick-add`, `quick-edits`, `touch-shell-edits`, and `touch-shell-menus`: 46 passed and 2 skipped, and 10 passed in the projects of the tests that run alone. The rest of the GUI suite was not run locally; CI runs it.
- A first smoke run, before the versions of an undone Order ▸ were followed, failed two of these flows: the one that found that, and the one in `connections.spec.ts` that read the app-api too soon after an Undo. Both are corrected, and the check and the smoke run above came after that. That first run also passed `arm.spec.ts` and `live-updates.spec.ts`.
- Not run: the comparison with Archi's images (`pnpm compare:archi`), as this changes no figure, connection, or text. Undo and Redo were not timed; a view works out what an edit changed on each edit now, and the performance suite passes.

## Known limitations and follow-up

- What a step changes that no view showed of its edit, such as an object deleted in the model tree, still shows only after the read. A gesture on it meets the conflict, or counts it, as before.
- The name of an object that an Undo brings back can be edited in place, and its properties seen, only once the view has read it.
- An edit whose answer was lost, and that had given an object an earlier version back, leaves the client's versions of it as they were, so the next edit of the object may be refused. Found in the code and not tried; it is so on `main` too, and only an Undo and a Redo are corrected here.
