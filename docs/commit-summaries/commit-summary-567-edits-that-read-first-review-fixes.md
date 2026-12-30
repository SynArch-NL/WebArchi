# Commit summary: fixes of the review of the edits that read first (#567)

Refs #567. The review of pull request #676, of [the edits that read before they are known](commit-summary-567-edits-that-read-first.md), had 18 findings, two of them a repeat of another, so 8 at P2 and 8 at P3 are left. None could be refuted, and all 16 are fixed.

## The findings about what the user sees

- **An image chosen for several objects, one of which cannot have an image, was refused as a whole** (P2). An edit of a format skips the objects that do not have that format, as before the first commit (`useFormatEdit` in `apps/web/src/views/componentEdits.ts`). The control of the image is one for both shells.
- **Behind an Undo that was asked for while a replace still read, the label editor began with a text that the Undo does not leave** (P2). `apps/web/src/editing/ownTexts.ts` keeps the edits and the steps in one line, in the order in which the user asked for them, and works out what an Undo leaves when it is asked, no longer once beforehand. So a text that is known only later is in its place at once.
- **A second rename in place went over someone else's name that the canvas did not show** (P2). While an edit of the view is under way, a read that came since does not show yet. The rename goes by the read on the canvas now (`ReadOfView` in `apps/web/src/views/viewEdits.ts`), so such a name is a conflict. Both shells rename with it.
- **The same in the model tree,** which the finding did not name: a rename whose field opened after someone else gave the object another name, and before the tree showed it, went over that name. It is a conflict now (`apps/web/src/model/treeRename.ts`). [The next commit](commit-summary-567-edits-that-read-first-review-fixes-2.md) takes this out again, as some own names were a conflict too. The model tree is of the classic shell. The touch shell renames in the details of an object, which expect the version that they show, so it needs no change.
- **While an image was uploaded, no view was read again, and one that opened did not show** (P2), for up to 60 s. **And the question of a delete waited for the upload** (P2). An image takes its place in the line and is handed over only once its dry run is answered, as a paste is that waits for its copy. So during the dry run only what is asked for after it waits. The edit then uploads an image that the model does not hold yet once more, and holds back what every edit under way does. This too is one control for both shells.
- **An Undo while an import read its file was of the edit before the import** (P3). Import Model and Import CSV take their place before they read, and give it up when the file cannot be read. Both shells open the same dialogs.
- **An Undo of a new view in the touch shell, before the answer to its create, gave a notice of a second edit that was refused** (P3). The viewpoint is set by an edit right behind the create, which reads the view in its turn (`apps/web/src/touch/TouchModel.tsx`). So the Undo is of the viewpoint, and when the create is refused, its notice is the only one. The classic shell sets no viewpoint with a new view.

## The findings about tests

- **No test held that a move in the model tree, or a property of several objects, reads its versions in its turn** (P2). Two tests in `lineOfEdits.test.tsx` do.
- **No test held that a replace that is refused is told, nor why one in a view cannot be made** (P2). `findReplace.test.tsx` holds both, for the dialog in each shell.
- **No test held that a name from the Properties or the model tree counts for the texts from when it is asked for** (P3). `labelEditorEnds.test.tsx` does.
- **Three tests waited for a read that the first commit made unneeded** (P3). The waits are gone.

## The findings about texts

- **ADR-0014 on the time limits** (P2) names every read that has a limit now, and that an edit that reads in its turn has one limit for all of it.
- **"Every other read keeps 10 s"** (P3) was not so for an image of another model, whose bytes were read within the 60 s. Now it is: the read of the bytes has 10 s, for a file as for an image of another model, and the dry run after it 60 s. ADR-0014 names both kinds.
- **The choice of what happens behind an edit whose read fails** (P3) has in ADR-0014 who made it and what was not chosen.
- **Comments that were untrue** (P3, two findings) in `apps/web/src/session/session.ts`, `apps/web/src/model/propertyEdits.ts`, and `apps/web/src/api/queries.ts`. The call of `mayBeLost()` in a frozen view, of which one spoke, had lost its purpose and is gone.

The first summary is changed in four places where it was wrong: the text behind the Undo of a replace, the time of an image of another model, the imports, and the viewpoint of a new view. ADR-0016 names the imports among the edits that a sign-out waits for.

## Choices

- **Other edits that read in their turn count as under way while they read,** so a view that opens and the question of a delete wait for them, 10 s at most. Chosen by the agent; ADR-0014 says why, and what was not chosen.
- **A new view with a viewpoint in the touch shell** is still two edits, so it takes two Undos: the first takes back the viewpoint, the second the view. One Undo for both would need a viewpoint in the operation that creates a view, which is a change of the contract.

## Archi

Nothing ported. Archi has the model in memory, so none of its commands reads or waits.

## Tests

- Changed or new: `ownTexts`, `rename`, `labelEditorEnds`, `lineOfEdits`, `findReplace`, `importModel`, `figureImage`, `wholeValues`, `touchViews`, `touchCreateWhileRead`, and the list `readFirst.ts`, in `apps/web/test/`. The mocks of `storedView.ts` and `keptWaits.test.tsx` answer the names with the versions, as the contract has it.
- Each rule above was taken out once, 23 mutations in all, such as an image that is handed over at once, a version that is read when the edit is asked for, or an import without its place. Each fails a test. So do 16 mutations of the first commit in the source that these fixes changed.

## Validation

- `pnpm check`: green. 475 test files, 9,812 tests passed and 4 skipped; performance suite: 7 files, 32 tests. After it only this summary changed.
- The smoke suite on a clean smoke stack with Trilibre `main` at `fd524bf`: 174 of 174 steps.
- The GUI specs `images`, `find-replace`, `import-model`, `csv`, `diagram-editing`, `editing`, `tree`, `properties`, `properties-manager`, `live-updates`, `touch-shell-views`, `touch-shell-edits`, `touch-shell-style`, and `touch-shell-model` on it: 81 passed and 4 skipped, which are not for the device that they would run on. The pull request's CI runs the whole GUI suite.
- Not run: the comparison with Archi's images, as nothing is drawn in another way. Not tried: the upload of an image of 8 MiB over a slow connection; the tests hold that its limit is 60 s.

## Known limitations

- Behind an image that is uploaded, an Undo waits, and a gesture on the view is then refused with the notice that it has to wait, as behind every Undo that waits.
- Those of [the first summary](commit-summary-567-edits-that-read-first.md), without the one on a new view in the touch shell.
