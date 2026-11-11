# Commit summary: the remaining guard flows of quick edits

## Scope

Issue #107 of the performance plan (the rest of its workset A2), on the branch `test/107-guard-flows` from `main` at `7004759`, after issue #69 (pull request #110) built the behaviour: GUI flows that guard an edit while ARM's question is open, and an edit whose outcome is not known. Nothing of the web or the app-api changes.

## Changes

- **`tests/gui/specs/quick-edits.spec.ts`:** two flows beside the six of issues #67 and #69, with the same holds of the view's reads and of the writes:
  - **A read while ARM asks.** A drag of Client is stored and the read after it is held; Customer Information Service is moved into Handle Claim, and ARM's question opens; the held read is let through while the question is open. The service must stay where it was dropped and the question must stay open; after OK, the service is stored in Handle Claim with the realization that ARM added, and no change of the service's place came from a read. Before #69, the read was shown during the question and took the move off the screen.
  - **An edit whose answer is lost.** The service's relations are on the screen first (the Analysis tab). The move into Handle Claim with ARM's relationship reaches the app-api, which stores it, and then its connection fails (`route.fetch()` and `route.abort()`); the reads after it are held. The notice says that whether the move was done is not known; a drag of the service changes nothing while the view's read is held; the model is read again at once, so the service's relations list shows the realization while the view's read is still held; once that read arrives, the service is stored in Handle Claim and a drag works again. Then a drag of Client is answered `503 StorageUnavailable` without reaching the app-api, and the read after it fails twice, the first attempt and the query's own retry, so that the view's own retry a second later is the read that succeeds: the screen keeps the drag and takes no change meanwhile, and that read shows the place before the drag, what is stored.
  - `Holds` answers the next requests of a kind in order (`loseNextWrite`, `failNextViewReads`, beside `refuseNextWrite`); `storedParentOf` reads an object's parent from the view's content. `insideHandleClaim`, `fromHandleClaim`, `dragTo`, and `HANDLE_CLAIM` move from `arm.spec.ts` to `tests/gui/support.ts`, shared by both files (the review's finding).
  - The first flow of the issue, a drag that waits behind a refused edit, is in the flow of the refused drag since issue #69 (its drags 3 and 4) and is not built again.
- **`docs/testing.md`:** the flows beside those of #67 and #69.

## Archi sources

None. Archi's editor works on the model in memory and has no read after an edit; nothing is ported.

## Validation

On the `webarchi-smoke` stack, rebuilt from clean in one stack session (`pnpm stack:session`) and taken down afterwards, with HealthyData `main` `5cd8efb` (`pnpm healthydata:check`):

- The two flows alone, in a first session: both passed up to their check of the stored parent, which compared the object's parent with Handle Claim's concept ID where the view's content holds its object ID; with the object ID, in the second session, both pass.
- `pnpm smoke:integration`: 138 of 138 steps.
- `pnpm test:gui`: 120 of 120, the eight flows of `quick-edits.spec.ts` among them (the six of #67 and #69 and the two of this issue).
- `pnpm lint`, `pnpm format:check`, and `pnpm typecheck` pass. `pnpm test`, `pnpm generate:check`, and `pnpm depcruise` were not run: no package, generated asset, or dependency changed.

Not performed: a preview rollout, as nothing that the preview runs changed; a run of the two flows against the code before #69, which this branch does not hold.

## Limitations and follow-up

- The flows hold and lose answers, so they prove the behaviour at any speed; they do not fail on `main` before #69 in this branch's history, as #69 is merged: the first flow was run against the reasoning of the plan's section 4.3 (a read shown during the question takes the move off the screen), not against the old code.
- The flow of the lost answer checks the relations of the moved concept on the screen; the tree, which a relationship also changes, is read again by the same reread and is not checked here.
- A drag while the view takes no change selects and says nothing: the notice of the unknown outcome says that the view takes no change until it shows what is stored, and only a text edit gets a notice of its own. Whether a press should say so again is a question for the budgets and messages of later worksets.
