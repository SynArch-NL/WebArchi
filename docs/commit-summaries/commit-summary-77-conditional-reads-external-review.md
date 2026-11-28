# Commit summary: a conditional read answers `304` to `*` once it has found its answer (#77)

## Scope

The fix for the external review of pull request #260 (issue #77) at `cfec739`. Its one finding (P2) stands and is fixed.

## Finding and change

- **`If-None-Match: *` was ignored** (`apps/app-api/src/routes/read-token.ts`, `read-models.ts`). The review fixes had made `*` name no answer, so that a missing object would not get `304`. For an answer that is there, RFC 9110 (13.1.2, 13.2.2) asks for `304`, and the reads answered it in full. A read with `*` now goes on, as whether there is an answer is known only once it has looked:
  - when it finds its answer, it answers `304` with the answer's `ETag` (`namesAny`);
  - when there is none, it answers its error, as before.

  A test reads the tree with `*` and gets `304`. A missing view still answers `404` to `*`, without an `ETag`. Without the change the first test fails. ADR-0011 says so.

No Archi source is involved.

## Validation

- `pnpm check` passed: 3258 unit tests, with 1 skipped, and the performance tests.
- The smoke suite was not run again: no step sends `*`, the unit tests cover it, and the first commit's stack run stands, HealthyData at `origin/main` `f6071c6`. CI runs the full smoke suite on the pull request.
