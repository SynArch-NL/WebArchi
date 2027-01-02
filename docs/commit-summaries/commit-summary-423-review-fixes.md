# Commit summary: the review fixes of a model that is opened again (#423)

Closes #423.

## Scope

The findings of the agent's review on pull request #701, after the [change itself](commit-summary-423-model-opened-again.md). Of four candidates none was refuted: two P2 and two P3. All four are fixed.

The closed editing told the open one of each answer that brought an object, and of the rest after the last answer. What it did not tell was the cause of the first three findings. When a model was edited last is now kept per model and not per editing, so there is nothing to tell: a view that opens, and a gesture that counts what came, go by it whichever editing got the answer, and whenever it came.

## The findings

- **a-1, a nesting of the closed workbench was not counted** (P2), so that Order ▸ stored a wrong order without a notice. An edit that is answered after its workbench closed is judged as another tab's change now (`mayBringObjects`), as no view shows it at once any more.
  - **Connections** (#603) had the same fault. A nesting in the model opened again added a second connection beside the one that the closed workbench had drawn. That one counts by the same question, as the event of another tab does.
  - **A relationship turned, or a connection moved to another object,** is not among what that question counts. The closed editing knows the whole operation, so it asks for these too (`connectionsChangedBy`).
- **a-2, a view that opened between two answers showed its last read at once** (P2), and a gesture on it was refused as a conflict with the user's own move. It waits from each answer on now. The other reads still wait for the last answer.
- **a-3, an edit that was answered and not read when the model closed was unknown to the model opened again** (P3). The view that opens waits for its read now. An object of another tab's change that was told and not read yet counts for the gestures as well.
- **a-4, the commit summary of the change said that ADR-0014 lost two known limitations** (P3). It did not: both are there, reworded. That sentence is corrected, and so is the one that said that every object of the closed workbench counts.

## Changes

- `apps/web/src/editing/openEditing.ts`: `LastEdits`, when a model was edited last and when the children of a container changed last, by the query client and the model. The open editing hears only of what is to be read again.
- `apps/web/src/editing/modelEdits.ts` and `addedObjects.ts`: both keep their time there, and nothing else of them changed.
- `apps/web/src/editing/EditingContext.tsx`: which answers count as having changed the children of a container, before and after the end.
- ADR-0014 says what holds after this, and `docs/testing.md` names the tests.

## What changes for a user

A view whose last read is from before the last edit of the model says that it is being read as the model opens again, also when that edit did not concern it. That is one read, and the rule that already held for a tab that is closed and opened again in an open model (#587).

No Archi source was ported.

## Tests

- `apps/web/test/modelOpenedAgain.test.tsx` (7 tests more, 19 in all): Order ▸ after a nesting that is answered or loses its answer; a nesting beside a connection that the closed workbench drew or turned; a view that opens between two answers, with a drag on it that is stored; a view of an edit that was answered and not read before the model closed; and Order ▸ after such a change of another tab. All seven fail on the code of the first commit.
- `apps/web/test/openEditing.test.ts` (1 more): what the editings of a model share, by client and model.
- Each of these changes makes at least one fail: judging an edit after the end as one before it, leaving out the connections that moved, and a time of its own for each editing, of the answers or of the children.

## Validation

- The full check passes (`pnpm generate:check`, `pnpm format:check`, `pnpm docs:check`, `pnpm depcruise`, `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm test:performance`): 10,050 tests passed and 4 skipped, and the 32 of the performance suite.
- Not run: the smoke suite and the GUI flows, so there is no Trilibre commit to name. The pull request's CI runs both. No step or flow of them closes a model and opens it again in the same page with an edit that is not read yet, so none had to change.
- Not tried in a browser against a slow app-api.

## Known limitations and follow-up

- Until an edit of the closed workbench is answered, the model opened again does not know of it, and what it changed may be read twice, as the [first summary](commit-summary-423-model-opened-again.md) says.
- A reconnect, a turn, or a delete of a connection that another tab makes is not counted for the connections of a nesting that follows before the view has read it, as `mayBringObjects` does not count these. That is not new, and ADR-0014 names it among its known limitations (#603).
