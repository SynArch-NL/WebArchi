# Commit summary: a rename in the model tree meets a name of someone else that its row does not show (#677)

Closes #677. A user who renamed an object in the model tree could overwrite a name that someone else gave it just before, while the row still showed the earlier one. That is a conflict now, with the usual notice, and the model is read again.

## What holds

- As the field opens, the version that the rename expects is read, as before, and now with the name that is stored. No read is added.
- **The rename is a conflict** when that name is neither the one that the row shows nor one that the user's own edits can have given since the read of that row began.
- **The user's own edits** are every edit, Undo, and Redo that was answered since then, wherever it was made: in the tree, in a view, in the Properties, by a replace, or by an import. Of those that the read of the version holds, only the last one counts. So an earlier own name that someone else gave back is a conflict too.
- **An import, its Undo, and its Redo** do not tell the names that they give. Any name of an object that one of them changed counts as the user's own until the row is read again, and so does any name at all after an edit whose answer was lost.

[ADR-0014](../adr/0014-operations-api.md) has the rule and what was not chosen, in place of the known limitation.

## Why the first attempt refused own renames

It was taken out of #567 again ([that summary](commit-summary-567-edits-that-read-first-review-fixes-2.md)). It went by the texts that the editing keeps until it comes to rest, and that does not wait for the open folders of the tree. An import does not tell its names, and every name that was ever the row's or an own one counted. Now nothing is forgotten, and the order of events decides what a row cannot show yet: when its read began, and when each edit was answered.

## Main changes

- `apps/web/src/editing/ownTexts.ts`: keeps what every answered edit gave, in order, and answers whether a name can be the user's own (`mayHaveGiven`).
- `apps/web/src/editing/EditingContext.tsx`: hands it the objects that an answer names as changed, and the answers that were lost.
- `apps/web/src/model/treeRename.ts`: reads the name with the version, and compares it in the turn of the rename.
- `apps/web/src/api/queries.ts`: the start of a read was kept for the views alone. `readStartOf` now gives that of the model, its folders, and a search too.
- `apps/web/src/workbench/tree/ModelTree.tsx`, `FilteredTree.tsx`, and `TreeRows.tsx`: tell when the read of a row began.
- `docs/adr/0014-operations-api.md`.

## The other shell

The touch shell renames an object in its details, whose rename expects the version that they show. So it meets every change by someone else already, and nothing changes there.

## Archi

Nothing ported. Archi has one user per model, so its rename meets nobody else's.

## Tests

- New: `treeRenameNames.test.tsx`, on the whole workbench with an app-api that keeps the name. The tree is held, so the row shows the earlier name, also once all other reads are done.
  - The rename is stored after each own way, after its Undo, and after its Redo; when someone else changed another field since; after a lost answer; in the tree that a search filters; and for the model.
  - It is a conflict for a name of someone else: before and after an own one, for an own name that they gave back, and in the filtered tree.
- New cases in `ownTexts.test.ts` for the order of the reads and the answers.
- `keptWaits.test.tsx`, `rename.test.tsx`, and `storedView.ts`: their versions carry the name, as the contract has it.
- Each of these mutations fails some of them: no comparison; an import counted as one that tells its names, or the objects of its answer not handed over; lost answers left out; every own name since the row was read counted, or only the last one; the start of the row's read not known, in either tree, or taken as now; and the names forgotten when the editing comes to rest, as in the first attempt.

## Validation

- `pnpm check`: passed (476 test files, 9,845 tests passed and 4 skipped; then 7 files with 32 tests).
- The smoke suite on a clean smoke stack with Trilibre at `main` (`fd524bf`): 174 of 174 steps.
- The GUI flows `editing`, `live-updates`, `quick-edits`, and `diagram-editing`: 32 of 32. The rest of the GUI suite was not run here; CI runs it.
- `main` with #678 (the dialog of Import CSV) was merged in after these runs, without a conflict. The type check of the web and its whole test suite were run again on the result: 127 files, 3,441 tests passed and 2 skipped.

## Known limitations

- While a row does not show yet what the user's own import changed, or what an edit left whose answer was lost, a name of someone else for it is gone over, as every one was before.
- A workbench that is closed and opened again on the same model does not know what was under way in the one before (#423), so it takes such a name for someone else's until the row shows it.
