# Commit summary: fixes of the second review of the edits that read first (#567)

Refs #567. The second review of pull request #676 looked at [the fixes of the first one](commit-summary-567-edits-that-read-first-review-fixes.md). It had 8 findings, 3 at P2 and 5 at P3. None could be refuted. Seven are handled here, and one is an issue of its own.

## The findings

- **A second rename in the model tree was refused right after the user's own rename, or its Undo** (P2), when the row did not show the own name yet. **So was one after the user's own import had given the name** (P3). The fixes of the first review had made a name in the model tree a conflict when it was neither the row's nor an own one. The own names that the editing keeps are dropped while the open folders of the tree are still being read, and an import does not tell which names it gives. That rule was the agent's addition and in no finding, so it is taken out again: `apps/web/src/model/treeRename.ts` is as in [the first commit](commit-summary-567-edits-that-read-first.md). A rename in place in a view keeps its comparison.
  - **What that leaves,** as on `main`: a rename in the model tree goes over a name that someone else gave just before its field opened, and that the row does not show yet. That is #677, with what this attempt taught.
- **The pull request said that a rename in the model tree follows the rule of one in place** (P3). It does not any more, and the text is gone.
- **ADR-0014 and a comment said that only what comes after an image waits for its upload** (P2). That holds for its dry run. The edit then uploads an image that the model does not hold yet once more, and holds back the reads, a view that opens, and the question of a delete as every edit under way does. It did so on `main` too. The texts say it now, and so does the summary of the first fixes.
- **No test held that an import whose file cannot be read gives its place up** (P2). `importModel.test.tsx` does, for both dialogs. Without it, all that the user does afterwards would wait for ever.
- **A new view with a viewpoint in the touch shell told a user who may no longer edit so twice** (P3). The viewpoint is not asked for then (`apps/web/src/touch/TouchModel.tsx`). When the app-api is not reached, there are still two notices, as they say two things: whether the view was created is not known, and the viewpoint was certainly not set.
- **No test held that the label editor goes by the read that is on the canvas for the own names too** (P3). `labelEditorEnds.test.tsx` does, in both shells.
- **Import CSV stays at "Importing…" when the user may no longer edit** (P3). It is so on `main` and has nothing to do with this change, so it is #678.

## Archi

Nothing ported.

## Tests

- New: two cases in `importModel`, one in `touchViews`, and one per shell in `labelEditorEnds`. Each fails without its rule (four mutations).
- Gone with the rule of the model tree: its four cases in `rename`. `rename`, `keptWaits`, and `storedView.ts` are as in the first commit.

## Validation

- `pnpm check`: green. 475 test files, 9,813 tests passed and 4 skipped; performance suite: 7 files, 32 tests. After it only this line changed.
- The smoke suite and the whole GUI suite run in the pull request's CI. The source that this changes was in the runs of the first two commits, with Trilibre `main` at `fd524bf`: the model tree as in the first commit, and the rest as in the second but for one condition in the touch shell.

## Known limitations

- #677 and #678.
- Those of [the first fixes](commit-summary-567-edits-that-read-first-review-fixes.md).
