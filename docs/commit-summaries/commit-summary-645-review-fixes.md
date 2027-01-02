# Commit summary: the review fixes of the version after an Undo (#645)

## Scope

The review of this issue's change (correctness, security, tests, and documentation, by one reviewer) left four findings: three in the documents and one missing test. The code stays as it was.

## Changes

- **ADR-0014** said that the place of a feature is the one thing that an inverse may leave different. Two inverses leave more, and a version tells of it: that of an import, which numbers the places anew, and that of a value that a file holds in another form than the app-api writes. Both were so before this issue. The ADR names them as a known limitation.
- **Issue #705**, new, holds both cases, with the steps to reproduce them.
- **The first commit summary** links it. It also said that Archi does not write a default out. It can: a Grouping with a solid line keeps the line style as a feature when it gets another type, whose default that is.
- **`apps/app-api/test/versions.test.ts`:** two features of one name give the same version in whatever order the triples are read. No test failed when the version followed that order instead of the places; this one does.

## Archi

Nothing ported.

## Validation

- `versions.test.ts` passes, and its new case fails with the places left out of the order. Formatting, lint, the type check, `pnpm docs:check`, and the static checks pass.
- The full `pnpm check` ran on the commit before, and nothing but this test and the documents changed since. The pull request's CI runs it again, with the smoke suite and the GUI flows. So no Trilibre commit was used.

## Known limitations

- The two cases of issue #705.
