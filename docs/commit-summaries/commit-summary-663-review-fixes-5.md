# Commit summary: an Undo that waited for an edit forgets its text (#663)

Handles the fourth review of the agent on pull request #668, which read the change of the [previous commit](commit-summary-663-review-fixes-4.md) again. It found four things, all P3.

## Findings

1. **A name set in the Properties while an edit in place of the same name waits behind a gesture** is stored after that one, but counted before it, so the label editor begins with the older text until a read shows what is stored. Not fixed: the client has no single order of the edits of a view yet, which issue #567 gives it. ADR-0014 names it with its known limitations, and a comment on that issue gives the acceptance criterion.
2. **ADR-0014 named too few of the names that a rename goes over.** A name that is edited in place again before a read goes over someone else's not only when they gave the concept the name that the view shows, but also when they gave it an own one from between. Corrected in the ADR, in the summary of the previous commit, and in the comment on issue #567.
3. **An Undo that waited for an edit left the text of that edit,** so that an editor began with a text that was undone. The texts were forgotten when the Undo was asked for, which is before such an edit is handed over. They are now forgotten also once an Undo or a Redo is made.
4. **The summary of the previous commit held a placeholder** in place of the result of its check. Filled in.

## Changes

- `apps/web/src/editing/ownTexts.ts`: `stepMade` forgets the texts whose edits were answered.
- `apps/web/src/editing/EditingContext.tsx`: calls it when an Undo or a Redo is answered.
- ADR-0014: the known limitations of the first two findings.

Both shells use these modules, so the fix holds for both.

## Tests

- `labelEditorEnds.test.tsx`: an Undo that waits for the edit of a name and of a note, in both shells. Without the call in `EditingContext.tsx` it fails.
- `ownTexts.test.ts`: an Undo made after an edit, with a later text that still waits.

## Archi

Nothing ported.

## Validation

- `pnpm check` passes: 9,433 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite and the GUI suite were not run here: they run in the pull request's CI, with Trilibre at its current `main`.

## Known limitations

- The first two findings, until #567 settles them.
- WebKit was not tried (#206).
