# Commit summary: the own review of the second review fixes of the dry runs that read again (#455)

## Scope

The own review of the fix commit `3166a31` of pull request #495. That commit changes which refusals read the model again: `needsRereading` now goes by the answer, not by the error's class. The coordinator read the diff of `apps/web/src/editing/EditingContext.tsx` and the new tests. This summary records the review; it changes no code.

## Review and outcome

No finding.

- **`MISSING_CODES`** names the app-api's `404` codes for a model or an object of one: `ModelNotFound`, `FolderNotFound`, `ConceptNotFound`, `ViewNotFound`, `ImageNotFound`, `ObjectNotFound`. The app-api's other `NotFound` codes (`TemplateNotFound`, `UserNotFound`, `IdentityNotFound`) are not the content of a model, so leaving them out is right.
- **The edits that were sent**, and the dry runs, fail with an `OperationFailure`. They behave as before. Any other `AppApiError` with `409` now reads again too, which a conflict calls for.
- **`reasonOf`** uses the same rule, so the notice and the reading again cannot drift apart.

## Validation

- The fix agent's full check at `3166a31` passed.
- HealthyData: no stack ran in this review. The branch's smoke run used `7befee5`.

## Known limitations

None new.
