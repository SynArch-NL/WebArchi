# Commit summary: the fix of the external review of the Validator's IDs to repair (#459)

Refs #459.

## Scope

The external review of the pull request for #459 raised one finding (P2, `apps/web/src/model/idRepair.ts`): a repair of a view that is open changes its stored ID, but the classic workbench keeps the old ID in its tab and the touch shell in its route, so the open view reads an ID that names nothing until the user opens it again; Undo and Redo change the ID back and forth the same way. It holds, and is fixed here in both shells, together with the comparable places that hold an ID.

## Which views it concerns

A view can be open with an ID that no new object may have only when an address can name it: an ID with white space. A view whose ID is `.` or `..`, holds half a character, or has more than 200 characters cannot be read by its address, so it is not open before its repair; it can be after it, and then an Undo gives back an ID that no address names.

## The finding and what changed

- **Who follows the change** (`apps/web/src/model/idRepair.ts`). The repair announces the change of the ID (model, kind, old and new ID) when the operation is made, and again from the hooks of its Undo and Redo. The shell that shows the model follows the announcements (`useIdChanges`), not the Validator, as an Undo or Redo also comes after the Validator closed, or after a switch to the other shell, which keeps the command stack (ADR-0020). `addressable` says whether an address names an ID: white space aside, `archiIdProblem` of `@webarchi/core` finds none.
- **The classic workbench** (`apps/web/src/workbench/Workbench.tsx`). The tab of the view is replaced by a tab of the new ID at its place in its area, in front when the old one was, with its title; the panel that was active stays active, so the Validator keeps the focus. A tab of the new ID that is open already stays, and one whose new ID no address names closes. The selection, which Properties and Hints show, takes the new ID: the object itself, and the view or the component that a figure was selected in (`withChangedId` in `apps/web/src/model/selected.ts`).
- **The touch shell** (`apps/web/src/touch/TouchModel.tsx`, `TouchView.tsx`). The route moves to the new ID, or to the model without a view when no address names it; the sheet of an object and the components selected in the view take the new ID. The view no longer counts as gone when its read of the old ID finds nothing after this client changed the ID away (`isChangedAway`), and no longer when that read failed before and the view is read again, as when an Undo gives the ID back: before, both left the view with "the view is gone" and overtook the route's move.
- **ADR-0007**, choice 10, records where the old ID is held, and why another client is not told.

## The comparable places

- **An element or relationship whose ID changes:** the selection follows it (above). Other open views that show it as a figure read again after `changeId` (its reads are everything but the images), so they hold the new ID; the model tree reads its folders again and loses only its own selection of the old ID, not the workbench's.
- **A diagram component:** the selection of both shells follows it; the classic view editor's own selection drops the old ID when it reads the view again.
- **A change by another client** (ADR-0019): stays. The live updates carry what changed, never content, so another client cannot know the new ID; it meets the old one as an object that another user deleted: the touch shell leaves the view with its message, the classic tab says that the view could not be read. Telling the new ID would need content in the events, which ADR-0019 rejects.

## Tests

- `apps/web/test/workbench.test.tsx`: the tab of a repaired view moves to the new ID at its place, in front, with the Validator still active, back on Undo and forward on Redo (fails without the shell's listener; and without giving the active panel back); the view selected in the model tree keeps its properties under the new ID (fails without the selection's change); a tab is closed when Undo gives back an ID of more than 200 characters (fails with `addressable` left out).
- `apps/web/test/touchTools.test.tsx`: the route follows the repair, its Undo and its Redo (fails without the route's move, without `isChangedAway`, and without the condition that the view is not being read again).
- `apps/web/test/validator.test.tsx`: `addressable` for each problem, also white space beside a long ID, and `withChangedId` for an object, its view, its component, and an object of another kind with the same ID.

## Validation

- Targeted: `validator.test.tsx` (22 tests) passes, and `workbench.test.tsx` and `touchTools.test.tsx` with `touchViews`, `touchModel`, `touchShell`, and `liveUpdates` (92 tests in six files); every mutation named above makes its test fail. `pnpm docs:check` passes.
- `pnpm check`: see the pull request's validation (run after this commit was made).
- No smoke run in this round: the smoke suite and the whole GUI suite run in the pull request's CI. The last local smoke run was the one of the first commit, with HealthyData `7befee5`.

## Known limitations and follow-up

- Another client does not follow a new ID (above, and ADR-0007, choice 10).
- A tab of the view `.` or `..` in the classic shell reads the address that the browser makes of it, which is not the view's: found while testing this fix, outside it, and reported for an issue of its own.
