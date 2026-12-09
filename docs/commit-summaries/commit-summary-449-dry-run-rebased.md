# Commit summary: a dry run is moved on over the user's own edits, as its edit is (#449)

Closes #449.

## Scope

A reconnect in a view first sends a dry run to learn which other views it changes, so that Archi's warning can ask first (`reconnectAt` in `apps/web/src/views/connectionEdits.ts`). That dry run went to the app-api with the connection's version as the view read it, without the client's move over its own earlier edits (`OwnVersions.rebase`, ADR-0014) that the edit itself gets at its turn in the command stack. A reconnect right after the user's own change of the same connection (a bendpoint dragged, a format), before the view was read again, was therefore refused by its dry run as a conflict, and the user saw a failure about a change of their own. Found by the second review of pull request #441 (#365). This workset sends every dry run that the web sends before an edit as the edit will be sent.

## Changes

- **`dryRun` of the editing** (`apps/web/src/editing/EditingContext.tsx`): a new action beside `run`. It waits until the edits handed over so far are done (`stack.settled()`), then sends the operation moved on by the provider's `OwnVersions` (`rebase`), with `dryRun: true`. It records nothing: no versions, no entry for Undo. So the dry run meets a conflict only where the edit would: an own change that the edit depends on (`notOver`, such as an own reconnect of the same connection that the view shows only after its read) still keeps the version read, and another user's change still conflicts.
- **The reconnect** (`connectionEdits.ts`, `reconnectAt`): waits for the view's edits handed over before it (`edits.settled()`, which also waits for a gesture still being prepared in the view's order), then asks `editing.dryRun`. The edit runs as before.
- **The delete** (`apps/web/src/editing/deletes.ts`, `prepareDelete`): the comparable place. Its dry run, for the impact that Archi's question shows, is sent through the `dryRun` that the caller passes, the editing's in both callers (Delete from Model in a view, `views/viewEdits.ts`; the model tree's Delete, `model/removeAndDuplicate.tsx`). Its versions are read when it starts; a read that began before an own edit of the object was answered gave the version before it, which the dry run now follows as the delete does when it runs.
- **ADR-0014** gets a bullet that a dry run before an edit is moved on as the edit is.
- `packages/editing/src/own-versions.ts` is unchanged.

### The comparable places

Every `applyOperation(..., { dryRun: true })` in `apps/web/src` was checked:

- `views/connectionEdits.ts`, the reconnect: fixed.
- `editing/deletes.ts`, the delete's question: fixed (above).
- `editing/imageChoice.ts`, the `addImage` that answers the path of bytes the model already holds: an `addImage` expects no version (`NO_OBJECT_VERSIONS` in `OWN_VERSIONS_OF`), so there is nothing to move on; left as it is.

No other dry run is sent by the web.

## Tests

- `apps/web/test/views.test.tsx`, "reconnecting in a view": over an app-api route that keeps the connection's version and refuses an operation that expects another one as a conflict.
  - A bendpoint dragged on the serving relationship from Claim Registration Service to Insurant, and at once, before its answer and before the view is read again, its target end dragged onto Client: the dry run waits for the bendpoint's answer, and the dry run and the edit both expect the version after it; the reconnect is made (Undo Change Target Connection), and no failure shows.
  - With the connection changed by someone else since the read: the dry run expects the version read and meets the conflict, the failure shows, and no edit is sent.
- `apps/web/test/editing.test.tsx`, "a dry run after an own edit": a rename, and at once a dry run of a delete of the same concept with the version read: the dry run is sent after the rename's answer and expects the version after it; Undo still offers the rename only.
- `apps/web/test/removeAndDuplicate.test.tsx`: the direct call of `prepareDelete` passes a plain dry run.
- Mutations: with `reconnectAt` sending the dry run with `applyOperation` as on `main`, the first reconnect test fails (the dry run meets the conflict; one reconnect request instead of two). Without `own.rebase` in `dryRun`, the first reconnect test and the editing test fail. Without both waits (`edits.settled()` in `reconnectAt` and `stack.settled()` in `dryRun`), the first reconnect test fails (the dry run goes before the bendpoint's answer); without `stack.settled()` alone, the editing test fails.

## Validation

- `pnpm exec vitest run` in `apps/web` of `views.test.tsx`, `editing.test.tsx`, `removeAndDuplicate.test.tsx`, `touchMenus.test.tsx`, `figureImage.test.tsx`, `specializationsManager.test.tsx`, `tree.test.tsx`, and `touchModel.test.tsx`: 168 passed.
- `pnpm check`: green; the unit suites 374 files, 5454 tests passed and 2 skipped; the performance suite 7 files, 24 tests passed.
- Smoke on a fresh smoke stack with HealthyData `main` at `7befee5`: `pnpm smoke:integration`, 168 of 168 steps passed; the GUI specs `connections.spec.ts` and `acceptance.spec.ts` (the reconnects and Delete from Model), 18 passed. The rest of the GUI suite was not run locally; CI runs it.

## Known limitations and follow-up

- A dry run refused as a conflict shows the notice of a refused edit, which says that the model has been read again, but the dry run does not read it again, on `main` as here: a reconnect or a delete refused by its dry run leaves the view as it was until the next read. That is not this defect; it is reported for an issue.
- The scene still shows some own edits only after the view's read; that is #448, separate work.
