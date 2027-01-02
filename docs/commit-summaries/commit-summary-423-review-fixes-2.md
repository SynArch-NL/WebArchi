# Commit summary: the second look at a model that is opened again, and the full review (#423)

## Scope

The fixes of the review changed behaviour, so they got a review of their own. It left three small findings (P3).

Both reviews were done by one reviewer for every angle, without anyone who tried to refute the findings. This repository asks for more of a change to code. So the whole change, with the fixes of those three, was reviewed again: three reviewers with one angle each (correctness; security and tests; documentation and the rules of this repository), and a separate reviewer who tried to refute each finding. Correctness and security had none. Three small findings (P3) held. All six are handled here.

## Changes

From the second look:

- **A connection that the closed workbench deleted was not counted,** so a nesting in the model opened again left out the connection of the relationship, without a notice. The rule went by the kinds of change that can bring something. Every edit that is answered after its model was closed counts now, whatever it did, as an Undo does (`changesChildren` in `apps/web/src/editing/EditingContext.tsx`). It is one condition less, and costs a gesture one read more in the short time before the view has read itself.
- **An Undo that is answered after the model was closed** counts, but no test held it. It has one now.
- **ADR-0014** said that what a closed edit changed counts as another tab's change does, which was not so for a reconnect and a turn. It says what holds now, and the comment of `packages/editing/src/adds-objects.ts` with it. The follow-up that the summary of the first fixes named is a known limitation of ADR-0014 already, and is named so.

From the full review:

- **How the stale reads of several edits go together** (`staleTogether` in `apps/web/src/editing/staleReads.ts`) was held by no test for the views, the relationships, and whether they only confirm a gesture. `staleReads.test.ts`, new, holds each, in both orders. The code needed no change.
- **Issue #423** names in its scope and its criteria what was answered before the model closed and not read yet, and the text of the pull request names what that costs.

## Archi

Nothing ported.

## Tests

- `modelOpenedAgain.test.tsx` (2 more, 21 in all): a nesting after such a delete, which adds the connection again, and Order ▸ after such an Undo.
- The first fails when the edits after the close are judged by their types, as before; the second when an Undo is judged so too, which no version did.
- `staleReads.test.ts` (6): it fails when one of the five values is taken from the last edit alone.

## Validation

- `pnpm check`: 10,058 tests passed (4 skipped), and the 32 of the performance suite.
- Not run here: the smoke suite and the GUI flows, which run in the pull request's CI. So no Trilibre commit was used.

## Known limitations

Those of the first two summaries.
