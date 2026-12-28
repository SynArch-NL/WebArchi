# Commit summary: the second review fixes of a panel that keeps what it shows (#596)

The second own review of the pull request for #596, of the [first round of fixes](commit-summary-596-panel-keeps-content-review-fixes.md). Eight findings stood after the check of each: one P1, five P2, and two P3. Seven of them were about a second edit in a panel that could not be read again. The owner decided on 2026-12-28 that nothing can be changed there ([summary](commit-summary-596-panel-keeps-content-read-only.md)), which settles these: the rules of both rounds for such an edit are gone, with their tests.

## Scope

What counts as a read without an answer.

## Main changes

- **A read that the browser holds while it is offline counts as one without an answer** (`apps/web/src/api/panelReads.ts`), from the moment that it is held until it ends. The note says "The browser is offline."
- `packages/editing/src/own-versions.ts`, `apps/web/src/editing/EditingContext.tsx`, `apps/web/src/model/propertyEdits.ts`, and `apps/web/src/views/styleControls.ts` are as pull request #616 (`ce8cc91c`) has them.
- The Style tab of the touch shell has the note, beside the message over the view, which the sheet can cover on a phone.

## Findings

Settled by the owner's decision, as no edit is made there:

1. **After a write that failed for a moment, every later text in the field was refused** (P1).
2. **A read of another object that failed kept a field from its own newer version** (P2).
3. **An option of a legend after an Undo stored the undone one again** (P2).
4. **After an Undo of another edit of the same concept, the next text conflicts** (P2).
5. **Rules without a test** (P2).
6. **Default of the font was refused** (P3).
7. **The message of an own conflict was not right in two cases** (P3).

Fixed:

8. **A read that waits for the connection did not count** (P2). It counts, and the note shows.

## Tests

- `keptContent.test.tsx`: a held read, until it ends.

## Validation

- `pnpm check` passed on the commit of this round: 7,932 unit and component tests (2 skipped) and the 32 of the performance suite. The smoke suite passed on a fresh smoke stack with Trilibre `main` at `337f3a1`: 174 of 174 steps, and 35 of 35 flows of the GUI specs `properties`, `touch-shell-sheet`, `formatting`, and `touch-shell-style`.
- What holds now was validated again with the summary of what waits.

## Known limitations and follow-up

The limitations are those of [the summary of what waits](commit-summary-596-panel-keeps-content-read-only.md).
