# Commit summary: an Undo made elsewhere that has to do with what waits (#567)

Refs #567. The review of [the first review fixes](commit-summary-567-web-on-the-line-review-fixes.md) of pull request #675 had nine findings, of which two were named twice. The refutation refuted none, and a second try before each fix refuted none either. Four of them had one cause, and are fixed by one rule.

## The rule

A view that asks a question behind another tab steps aside with its edits that wait. An Undo or a Redo made elsewhere is stored before these. That is right only when the two have nothing to do with each other. Otherwise the waiting edits were made on something that the step changed, and nothing noticed it. A drag of an object that the Undo had put back in its group was stored with a place on the canvas in that group (u-1). The Undo of a waiting nesting went back to a scene from before the step (u-2). An object that the Undo had taken away was drawn again (u-3).

Now the view compares what the step changes with what each waiting edit changes (`changesMeet` in `sceneChange.ts`). They have to do with each other when one changes a component that the other changes, or that a component of the other stands in or ends at, or when both set the Connection Router. Then all that waits in the view is dropped, as behind a refused edit: its question closes, with the message that the view asks something, and one message says how many edits were not made. Otherwise each leaves the same in either order, and what waits stays, as before.

- **Edits that the view shows only in their turn** (`willChange`): a reconnect, a turn of relationships, and a Cut tell what they will change when they are asked for. They hand over the function that shows them later (`after`), so there is no second description of the change.
- **The other edits that wait** add something or name what they change by its ID: a connection drawn, a new element, what is dropped or pasted, a format, and a name. They are right on what the step leaves, or are refused with a message.
- **What is dropped stays dropped,** also when the step is refused in its turn, loses its answer, or has nothing to do.
- **A step that is taken off the scene** again goes by the same rule, for what was made on it since.

The check of the rule found one more case. A view comes back while the Undo still waits for an edit elsewhere. The user answers, and the edit that asked was handed over before the view knew the Undo. So the Undo was shown on top of it and dropped nothing. An edit whose question is answered now waits until the Undos and Redos before it are over (`ViewEdits.ask`). Mostly they are over long before.

## The other findings

- **The two tests that did not hold what they name** (u-4, u-5). The Undo of a nesting that waited is looked at with the reads held. The test of an Undo that is refused or lost holds the status of each edit and where the object is stored. For an Undo that has to do with the nesting, a lost answer made that a conflict; it is dropped now.
- **Two rules without a test** (u-6): what the waiting edits store, and the scene that a refused one goes back to. Both rules are still needed for what stays, and have a test.
- **ADR-0014:** the warning before a reconnect does need its close (u-7). The general rules for a step that is refused, lost, or empty name the exception of a view that stepped aside (u-8). Two choices are named as proposals until the owner has answered on #567: one line for two views, and a copy made while a question of its view is open (u-9). That is also so in [the summary of the second part](commit-summary-567-web-on-the-line.md), which called them settled.

## Choices

These are the agent's.

- **What is dropped. Chosen:** all that waits in the view, once the step has to do with one edit of it. **Not chosen:** only the edits from that one on, so that the question may stay. Each waiting edit was made on those before it, and the view drops them as one everywhere else.
- **When. Chosen:** only when the two have to do with each other. **Not chosen:** at every step that changes something in the view. That needs less code, as nothing would have to be drawn again under the waiting edits. But an Undo is mostly of what the user did last, often in the view that they came from, so it would close most questions for nothing.
- **Not chosen: working out each waiting edit again on what the step leaves.** A drag into a container that is gone has no answer to that, and the place of a drop would be a guess.

## Tests

- **`apps/web/test/lineOfTwoViews.test.tsx`:** a second kind of random sequence, 24 of them. In three rounds each, a view asks behind the other tab, with edits before the question and behind it: drags in and out of the group, a drag of the group and of what was dropped in the view, a drop, and a delete of the group. Undos and Redos are made meanwhile, some refused. The reads for the screen are held, and what the view draws is compared with what is stored before one could correct it. Before this change 36 of the first 300 sequences fail, 2 of these 24 among them. With it all of these pass, and 300 others that were run once. Of the first kind, 276 more were run once, and pass.
- **`apps/web/test/asideEdits.test.tsx`:** 20 tests more. One for each kind of edit that waits and each way in which a step has to do with it; a step that is refused, lost, or empty after it dropped them; a step that has nothing to do with what waits, or only with an edit that is over; and a view that comes back behind a step.
- **`apps/web/test/storedView.ts`:** the stored view refuses a move into a container that is gone, as the app-api does.

Each rule was taken out by itself, 24 in all, and a test in `asideEdits.test.tsx` fails for each:

- what has to do with each other: the components, what they stand in or end at, on both sides of a change and for both changes, and the router (7);
- that such a step drops what waits, that no other step does, that a message says so, and that the screen does not go back to an older scene, neither at the drop nor when the step is refused after it (5);
- what the edits that do not show yet tell, for each of the three kinds, and that it is forgotten once the edit is handed over, came to nothing, or was dropped (7);
- what stays: what the edits store, the scene that they go back to, that a step is taken off below them, and what was made on it since (4);
- that an edit whose question is answered waits for the steps before it (1).

The random sequences fail for eight of these too. One of the 24 had no test at first and has one now: two steps that come at once drop what waits only once.

## Archi

Nothing ported. Archi has no edit that waits, and so none that steps aside.

## Validation

- `pnpm check`: green. 474 test files, 9,659 tests passed and 4 skipped; performance suite: 7 files, 32 tests.
- Not run for this change: the smoke suite and the GUI suite. It changes what a view does behind another tab, and nothing of a view by itself. They ran for [the first review fixes](commit-summary-567-web-on-the-line-review-fixes.md), with Trilibre `main` at `fd524bf`, and the pull request's CI runs both in full.
- Not run: the comparison with Archi's images, as nothing is drawn in another way.

## Known limitations

- **The order of the children of a container** is not compared, as no version tells of it. An Order ▸ that waits, and an Undo that puts an object back in that container, may leave another order than the view showed.
- **What the view does not show of a step,** such as an Undo of an import, is not compared. The versions decide then: a waiting edit of something that it changed is refused as a conflict, with a message. One case has no conflict: a Delete from View of a container that waits also takes along what the step put back in that container unseen, as the version of a container does not tell of its children.
- Those of [the second part](commit-summary-567-web-on-the-line.md) and of [its first review fixes](commit-summary-567-web-on-the-line-review-fixes.md).
