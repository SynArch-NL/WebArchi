# Commit summary: an undo or redo refused as busy stays in the history (#487)

## Scope

Issue #487, on branch `fix/487-undo-kept-when-busy` from `main`. The web's command stack (`CommandStack.step` in `packages/editing`) took a command off its history before it sent the inverse, and did not put it back when the app-api refused it. So an undo or a redo that the app-api answered with `503` for a reason that passes, such as `FileReadBusy` while the reading process is busy, was lost for good. This workset keeps such a command in the history, at its place, and tells the user to try again. A step refused with `409`, `404`, or `403`, or for any other reason, keeps today's behaviour: it leaves the history with the message it had.

## Changes

- **`packages/editing/src/command-stack.ts`:** the stack takes `keeps`, which says which failures of an undo or redo pass (none, without it). On such a failure `step` puts the command back where it was, and `HistoryStepFailed` carries `kept`. The steps run one after another, so nothing came above the command meanwhile; a change by someone else meanwhile meets the retry as a refusal that does not pass, which takes the command off as before.
- **`packages/editing/src/view-reads.ts`:** `PASSING_CODES` and `refusalPasses(error)`, beside the list of refusals: an app-api answer with `503` and one of `LayoutBusy`, `LayoutTimeout`, `FileReadBusy`, `FileReadTimeout`, `MetamodelUnavailable`, `ValidationTimeout`, `WritesDisabled`. Not on it: `FileReadOutOfMemory`, `LayoutOutOfMemory`, and `LayoutTooDeep`, which fail again for the same request, and `StorageUnavailable`, which may follow a stored commit.
- **`apps/web/src/editing/EditingContext.tsx`:** the stack of the open model keeps the steps that `refusalPasses` lets pass, and the notice of a kept step is `editing.undoKept` or `editing.redoKept` ("Undo Rename was not possible now: <reason>. It stays in the undo history; try again."), new in `packages/texts/src/en.ts`. A kept step reads nothing again, as the refusal says that nothing was stored.
- **ADR-0014,** "Undo by inverse operations": the rule, with what was chosen and what not.

The comparable places: every undo and redo of the web goes through the one stack of the open model (`EditingProvider.step`), which both shells share: the classic shell's Undo and Redo buttons (`EditingControls.tsx`), Ctrl+Z, Ctrl+Y, and Ctrl+Shift+Z (`useUndoKeys`), Undo and Redo of a view's menu (`ViewEditor.tsx`, `viewMenu.ts`), and the touch shell's `↶` and `↷` and the message after an edit that offers "Undo" (`TouchHistory.tsx`). Every kind of command is kept the same way, so the fix covers every inverse that the app-api can answer with one of these codes: on `main` today any write can meet `ValidationTimeout` and `WritesDisabled`, an inverse that asks the relationship rules or the viewpoints can meet `MetamodelUnavailable`, and from pull request #486 on the undo and redo of an import (`replaceModel`) meet `FileReadBusy` and `FileReadTimeout`. `LayoutBusy` and `LayoutTimeout` are reached only by a new Generate View, whose inverse is a delete and whose redo a restore, but they pass all the same. No other history exists in the web: the text fields keep the browser's own undo.

## Tests

- `packages/editing/test/command-stack.test.ts`: an undo and a redo refused with a failure that passes stay at their place and succeed when sent again; a change by someone else meanwhile then takes the command off; the existing refused undo is not kept.
- `packages/editing/test/view-reads.test.ts`: which answers pass (`503` with a passing code) and which not (`StorageUnavailable`, the out-of-memory and depth codes, `409`, `404`, `403`, a `503` without a code, a failed fetch); every passing code is a refusal.
- `apps/app-api/test/refusal-codes.test.ts`: every code with `503` of the operations route is placed, as passing or not, so that a new one is placed on purpose.
- `apps/web/test/editing.test.tsx` (the classic shell's controls): an undo answered with `503` `FileReadBusy` stays as "Undo Rename" with the message, and a second try undoes; a redo answered with `503` `FileReadTimeout` stays as "Redo Rename" and a second try redoes. The existing test of an undo answered with `409` is unchanged.
- `apps/web/test/touchEdits.test.tsx` (the touch shell): the undo of Delete from View from the message after the edit, answered with `503` `FileReadBusy`, stays on `↶` with the message, and `↶` then undoes; answered with `409`, it leaves the history as before.
- Mutations: without putting the command back in `step`, the three tests of a kept step fail; with every failure kept (`keeps` always true), the two tests of a `409` undo fail.

## Validation

- `pnpm check` passed: 5,598 unit tests passed and 2 skipped, and the scripts' 31 tests passed.
- The smoke suite passed on a fresh smoke stack with HealthyData `7befee5` (`origin/main`, confirmed by `pnpm healthydata:check`): `pnpm smoke:integration` passed all 169 steps.
- The GUI specs `editing.spec.ts`, `touch-shell-edits.spec.ts`, `import-model.spec.ts` and `csv.spec.ts` passed: 28 tests, 2 skipped. The rest of the GUI suite runs in CI.

## Known limitations and follow-up work

- A command whose inverse keeps meeting a refusal that passes stays on top of the history, and the commands under it are reached only after it succeeds. The user can still make new edits. (Corrected by the review fixes, `commit-summary-487-review-fixes.md`: this no longer holds for a timeout such as `FileReadTimeout`, which now keeps the command for one more try only; it holds for a process that stays busy and for storage that takes no changes.)
- The stack does not retry by itself; the user does, as the message says.
