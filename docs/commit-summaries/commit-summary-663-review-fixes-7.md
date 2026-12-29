# Commit summary: the text of an Undo whose answer is lost counts (#663)

Handles the sixth review of the agent on pull request #668, which read the change of the [previous commit](commit-summary-663-review-fixes-6.md). It found two things, both P3.

## Findings

1. **An Undo or a Redo whose answer is lost was taken for one that was not made.** When it was stored after all, a label that was edited again before a read began with the text that the Undo took back. Such a step now counts as made, as it already does for the reads (`end` in `apps/web/src/editing/historySteps.ts`). That is also what the client expects of the versions: it forgets them for such a step, so the next content of a note is accepted only when the step was stored. An edit whose answer is lost still counts as not made, for the same reason: its versions are kept.
2. **After an import, an edit of a note that it changed, and an Undo of both, the editor begins with the imported text,** as the Undo of an import does not say which texts it gives. Not fixed: it takes all of that within one read of the view, and the next read ends it. ADR-0014 names it with its known limitations.

## Changes

- `apps/web/src/editing/EditingContext.tsx`: the text of a step with an unknown outcome counts.
- ADR-0014: the bullet on the own texts, and the known limitation.

Both shells use this module, so the fix holds for both.

## Tests

`labelEditorEnds.test.tsx`: an Undo that is stored but whose answer is lost, for a name and a note in both shells. It fails without the change.

## Archi

Nothing ported.

## Validation

- `pnpm check` passes: 9,458 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite and the GUI suite were not run here: they run in the pull request's CI, with Trilibre at its current `main`.

## Known limitations

- The second finding, and those of the two commits before.
- WebKit was not tried (#206).
