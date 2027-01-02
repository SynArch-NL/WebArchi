# Commit summary: the review fixes of the touch shell that matches, reads, and reports as the classic one (#307)

## Scope

The review of this change (correctness, security, tests, and documentation, by one reviewer) found no wrong behaviour. It left two small findings, both handled here.

## Changes

- **Where it is recorded that a part out of sight does not hold the sheet** (P3): the relations and the views of a concept keep the sheet from being changed while they could not be read again, as every read of a panel does (#596), but only while they are in sight. Only a commit summary and `docs/testing.md` said so. ADR-0016 says it beside the rule now, with the classic panel's Analysis tab, for which it held already, and so does decision 22 of the touch plan.
- **A plain connection reads no relationships** (P3): no test held it for the object that it comes over, nor for the classic shell. `relationshipsBefore.test.tsx` draws one, and one of a relationship beside it, from an object with a concept and from a note.

## Archi

Nothing ported.

## Tests

The new test fails when a plain connection reads the relationships of where it starts, and when it reads those of what it comes over.

## Validation

- `pnpm check`: 10,042 tests passed (4 skipped), and the 32 of the performance suite.
- Not run here: the smoke suite and the GUI flows, which run in the pull request's CI. So no Trilibre commit was used.

## Known limitations

None beyond those of the first summary.
