# Commit summary: the review fixes of the moves by the arrow keys behind a refused edit (#568)

## Scope

The review of this issue's change (correctness, security, tests, and documentation, by one reviewer) left three findings, all small. Two are fixed, and one stays as a known limitation.

## Changes

- `apps/web/test/movesAtARefusal.test.tsx` has a row for a Cut and one for Delete from Model, which the view shows at once too. Both passed as the code was, and fail without it.
- `commit-summary-568-moves-at-a-refusal.md` no longer makes an exception for the plain drag: its test fails without the change as the others do.

## Not fixed

- **Moves by the keys just before the edit that is refused** are dropped with those after it, and the notice counts them as an edit after it. It takes an edit asked for and refused within the 400 ms in which the keys come to rest. When the refusal came later, such moves were lost before this issue too. To tell them apart, every edit of the view would have to report the moves as it is asked for, which changes the order of the edits for every gesture, for a case that a user hardly meets and is told of. ADR-0014 names it under the known limitations of the order.

## Archi

Nothing ported.

## Validation

- `pnpm check`: 10,045 tests passed (4 skipped), and the 32 of the performance suite.
- Not run here: the smoke suite and the GUI flows, which run in the pull request's CI. So no Trilibre commit was used.

## Known limitations

The one under "Not fixed".
