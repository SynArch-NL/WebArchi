# Commit summary: the second review fixes of the dry runs that read again (#455)

## Scope

The fixes of the second review of the pull request for issue #455, after `commit-summary-455-review-fixes.md`. The review left three findings after its refutation (one P2, two P3). All three are fixed here: a missing test, a missing object that a read before an edit found but that did not read the model again, and a sentence of ADR-0014 that did not match the notices.

## Findings and what changed

- **The read of `report` after a `403` before anything was sent had no test (P2).** The `403` test of the first round sends a dry run, whose error `check` reads again for, so `report`'s own read for a failure before sending was not covered. `apps/web/test/editing.test.tsx` gets a failure before the delete with an `AppApiError` `403` `Forbidden`: it sends nothing, says "Delete was not done: You may not change this model" without "read again", and reads the model's details again.
- **A read before an edit answered `404` `ConceptNotFound` did not read the model again (P3).** The reads before an edit (a concept before its rename in a view, a relationship before Invert Connection Direction, the relationships before a connection or a drop) reject with the client's `AppApiError`, not an `OperationFailure`, so `needsRereading` was false: the notice said "Rename was not done: No concept ..." and the view kept showing the deleted concept. `apps/web/src/editing/EditingContext.tsx` now decides by the answer, not the error class: `needsRereading` holds for a `409` of any `AppApiError` and for a missing object (`isMissing`): an operation's `404`, as before, or a `404` with one of the app-api's codes for a missing model or object (`ModelNotFound`, `FolderNotFound`, `ConceptNotFound`, `ViewNotFound`, `ImageNotFound`, `ObjectNotFound`). A `404` without such a code, such as the answer to a route that does not exist (`NotFound`), is no missing object. `reasonOf` uses the same tests, so such a refusal reads "what it changes no longer exists" and, through `report`, "The model has been read again." Sent edits and dry runs are unchanged, as their refusals are `OperationFailure`s.
- **ADR-0014's #455 bullet said that a failure before anything is sent says only that the edit was not done (P3).** One that found a conflict or a missing object also says that the model has been read again. The bullet now says which failures before sending read again (a conflict or a missing object, answered by an operation or a read, and no access), that the notice of a conflict or a missing object says so, and that every other failure before sending, no access included, says only that the edit was not done.

## Tests

- `apps/web/test/editing.test.tsx`, "a dry run refused": "before it was sent, with no access, reads the model and its access again, as a sent edit does". With `rereadsBefore` returning only `needsRereading(error)`, it fails.
- `apps/web/test/views.test.tsx`: "reads the model again when the concept to rename was deleted since the view was read, as its notice says (#455)". The concept's read answers `404` `ConceptNotFound` when the editor opens; the commit sends nothing, shows "Rename was not done: what it changes no longer exists. The model has been read again.", and reads the model's details again. With the former `needsRereading` (an `OperationFailure` with `409` or `404` only), it fails.

## Validation

- Targeted: `apps/web/test/editing.test.tsx` and `apps/web/test/views.test.tsx`, 140 tests passed.
- `pnpm check`: passed (383 test files, 5,678 tests passed and 2 skipped; the scripts' 7 files, 32 tests; lint, formatting, types, dependency-cruiser, `pnpm docs:check`, and `pnpm generate:check`).
- No smoke run in this round: the pull request's CI runs the smoke suite and the whole GUI suite. The notices of the GUI specs do not change: a failure before sending with a code for a missing object now reads "what it changes no longer exists" in place of the app-api's message. HealthyData commit of the first commit's smoke run: `7befee5649575969492edeeb7a3d47a11d9b09bf`.

## Known limitations and follow-up

- None from this round.
