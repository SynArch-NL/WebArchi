# Commit summary: the review fixes of a reader's refused drag (#357)

Refs #357.

## Scope

The agent's own review of the pull request for #357 (reviewers for correctness, security, tests, and documentation and the rules of this repository, then a refutation of each finding). Five findings held after the refutation, all P3; the candidates that the refutation rejected are not listed here. Three are fixed in this commit, all in text; two stay, as follow-up issues outside the issue's scope. No behaviour changes.

## Findings

Fixed:

- **The known limitation links no issue, and its reason overstates what the browser forbids** (`commit-summary-357-reader-drag-refused.md`). The statement that the browser cannot read a drag's data before its drop was true of the data but not of its types, which can be read while the drag is over the view; the limitation (an editor's view takes a drag of another model's tree and adds nothing at the drop, where Archi refuses it at drag-over) is still work. The first summary's statement is corrected there and links #414.
- **The summary's GUI step named the wrong drag** (`commit-summary-357-reader-drag-refused.md`). It said the reader drags Customer onto the view and onto Processes; the step drags Customer onto the view and Asset Management from Functions onto Processes, as its Validation section says. Corrected in the first summary.
- **The comment of `isTreeDrag` said the drag is of this model** (`apps/web/src/workbench/views/ViewEditor.tsx`). It tests the format only; the comment now says so, and that the model is known only at the drop, where `dropAt` ignores another model's objects (#414).

Not fixed:

- **A reader can still drag a row of the Properties tab, refused only after the drop.** A comparable place outside #357's scope (the model tree and the view); follow-up #412.
- **The touch folder view keeps a handle drag's label when the user becomes a reader during the drag.** Pre-existing and outside #357's scope (the touch shell is unchanged); nothing is moved or read. Follow-up #413.

## Validation

- `pnpm check`: passed (348 test files, 5109 tests passed, 2 skipped; the scripts' 20 tests).
- No smoke run: the fixes change a comment and two commit summaries, no code, test, or flow. HealthyData: not used in this round (the first commit's stack tests ran at `f6071c6`).

## Known limitations

- #412, #413, and #414, above.
