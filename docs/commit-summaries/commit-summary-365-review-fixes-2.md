# Commit summary: the second review fixes of an edit right after an operation that carries no expected version (#365)

## Scope

The fixes of the second review of pull request #441 (issue #365), the review of its first fix round. The review left 3 findings after the refutation (1 P2, 2 P3), one of them outside the diff in the review's text; no candidate was refuted. All 3 are handled here; none stays. This round changes texts only, no behaviour: the two remedies are follow-up issues, #448 and #449.

## The findings and what changed

- **The new decision rested on "the engine shows its own moves, resizes, and bendpoints at once", which is false for the arrange actions and Delete Bendpoints** (P2). The engine shows its drags at once (a move, a resize, a nesting, a bendpoint dragged), but Order ▸, Align, Match Width, Height, and Size, Default Size, Reset Image Aspect Ratio, Delete from View (keep children), and Delete Bendpoints only after the view's read, and they send the same operation types, so a gesture built on the scene before that read is moved on over them and may undo them (two Bring to Front before the read lose the first; a drag after Match Size stores the size from before), as on `main`. ADR-0014 now says in a decision of its own which own edits the engine shows at once and which it does not, a turn and a reconnect included, that a gesture after the latter may undo them as before, and that #448 is to show them all at once; the first decision no longer says that the engine shows its own moves, resizes, and bendpoints, and names a place given by Order ▸ rather than a dragged one. The table's comment in `packages/editing/src/own-versions.ts` says the same; the unit test that held the table moving a gesture on over an own `setBounds`, `reparentComponents`, `reorderComponents`, or `setBendpoints` is named for what it holds (the table decides by type), with a comment on the edits that send these types and are not shown at once (#448), and its check after an own format change says that no gesture carries a format, as the engine does not show a format change before the read either. The test's assertions are unchanged.
- **The known limitation that the engine could show a turn or reconnect at once was follow-up work without an issue** (P3). A correction of the first fix round's summary (`commit-summary-365-review-fixes.md`): its limitation names the arrange actions and Delete Bendpoints beside the turn and the reconnect and links #448, and its first finding says a gesture after an own drag, not after any own gesture, as the engine shows only a drag at once.
- **The reconnect's dry run is sent without the client's rebase over its own edits** (P3, outside the diff, from before this pull request). A reconnect after an own edit of its connection, before the view's read, meets that edit as a conflict in its dry run (`reconnectAt` in `apps/web/src/views/connectionEdits.ts`), so the table's entry for `reconnect` takes effect only when the dry run reaches the app-api before the own edit. No change here; it is follow-up work, #449, below.

Nothing was ported from Archi.

## Validation

- `packages/editing`: `own-versions.test.ts` 111 of 111.
- `prettier --check` on the changed files; `git diff --check`.
- `pnpm check`: passed (unit tests 5360 passed, 2 skipped, in 367 files; 24 passed in 7 files).
- No stack test in this round: the changes are texts only, and the smoke suite and the whole GUI suite run in the pull request's CI, with HealthyData at its current `main`. The first commit's smoke run used HealthyData `7befee5`.

## Known limitations and follow-up

- A gesture built on the scene before the view's read after an own Order ▸, Align, Match Width, Height, or Size, Default Size, Reset Image Aspect Ratio, Delete from View (keep children), or Delete Bendpoints is moved on over it and may undo it, as on `main`; after an own turn, reconnect, or import it meets a conflict. #448 is to show all of these edits at once (ADR-0014).
- The dry run of a reconnect is not rebased over the client's own edits, so a reconnect right after an own edit of its connection, before the view's read, meets that edit as a conflict: #449.
