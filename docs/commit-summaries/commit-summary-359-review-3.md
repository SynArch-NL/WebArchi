# Commit summary: the review of the second round's fixes of the cost of an operation, without findings (#359)

## Scope

The own review of the second round's fixes of pull request #422 (issue #359), commits `f5c547d` and `f5dcf03`, "Claude review", round 3: the coordinator read `refusedOnlyForListLength` against the second review's finding. No finding; this workset changes nothing but records the review.

## What was reviewed

- `refusedOnlyForListLength` (`apps/app-api/src/models/operations-contract.ts`): the errors of the variant that the value's `type` names; a compound checked without its operations and then each operation alone, a nested compound or a value that is not an operation refused; 413 only when every error is a `maxItems` error, so an invalid stored value anywhere in a list stays 500 `StoredModelInvalid`, and a list longer than its own limit, also inside a compound, is 413. The test that no union inside an operation holds a list with `maxItems` keeps the per-variant check exact.
- The second round's route tests (the stored width of -5 at the twelfth object answers 500; 1,001 bendpoints answers 413, alone and in a compound) and its mutations stand, as do its check and smoke run.

## Validation

- Text only: no tests, smoke run, or HealthyData commit for this workset.

## Known limitations and follow-up

As in the earlier summaries of #359: #425, #426, #427.
