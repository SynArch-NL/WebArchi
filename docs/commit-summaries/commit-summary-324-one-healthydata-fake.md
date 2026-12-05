# Commit summary: one stand-in for HealthyData, typed by its contract, that hides no missing sort (#324)

Closes #324.

## Scope

The quality review of 2026-12 found three hand-written HealthyData fakes in the unit tests, with untyped answers, no validation, and the order of insertion as the order of every read, which is the order of positions for an imported model: three sorts by position dropped from the reader passed every test, and so did a delete that leaves a relationship attached to a deleted relationship. This workset gives the tests one stand-in in one place, typed by the generated client, that answers newest first; tests for every sort by position of what is read; and a unit test that runs a sample of operations against the stand-in validating with the installed shapes.

## Changes

- **One stand-in, `packages/healthydata-client/testing/`** (exported as `@webarchi/healthydata-client/testing`, as `@webarchi/core/testing` is): the HTTP-level HealthyData in memory of the app-api's tests, moved and extended.
  - Its answers and the request bodies it reads are declared with the generated types (`TriplesControllerFindTriplesResponses[200]`, `TriplesControllerFindSubjectGraphsResponses[200]`, `TriplesControllerCreateTripleBatchResponses[201]`, the `…Data['body']` of each write) and, where the snapshot has no schema, with `untyped.ts` (`TransactionResult`, `ValidationCapabilities`, `ValidationResult`). Changing a response type in `types.gen.ts` (a required `total` on the triple collection, `subjectValueListId` renamed) fails `tsc -b` of the package at the stand-in.
  - Its values are complete as HealthyData answers them: `valueListId`, `dataType` and `dataTypeId` of HealthyData's value tables, and `rdfTermType` and `rdfDatatype` only when the read asks for metadata (`includeMetadata`, true by default for `GET /triples` and false for the search, as HealthyData's controllers default). The batch answers `201` as the contract says, where it answered `200`; one assertion of `apps/app-api/test/healthydata-client.test.ts` follows.
  - The reads answer subjects and triples newest first, the reverse of the order of the writes.
  - New for the installer's tests: `POST /validation/dataset`, the capabilities as an option, and `memoryTriple` for a triple in the input form of a write. `validate` may be asynchronous, for the SHACL helper.
  - A write of a triple that is stored already is checked against an index of the stored triples instead of a scan, which kept the installer's tests from slowing down; the index is rebuilt after a transaction's deletes, so that a transaction that deletes a triple and writes it again keeps it (`packages/healthydata-client/test/memory-healthydata.test.ts`, which also tests the order, the paging, the metadata, the conflict of a commit, and the validation through the generated client).
- **The two other fakes are gone.**
  - `apps/app-api/test/fake-healthydata.ts`, a `HealthyDataClient` with its own semantics (a version of the whole store instead of the hash of the touched subjects, matches by value whatever the datatype), is replaced by `apps/app-api/test/memory-client.ts`: the app-api's own client over the stand-in, with `reads()` and `stored()` as before. Nine test files use it; `metamodel.test.ts` writes the term type of its extra triples.
  - `packages/semantic-install/test/fake-healthydata.ts` is replaced by the stand-in in `install.test.ts`, `is-current.test.ts`, and `healthydata.test.ts`: the installer's client is a client with every scope, the requests are the stand-in's audit, and the test of the absent token header reads the header in `beforeCall`.
  - The app-api's tests import the stand-in from the package instead of `./memory-healthydata.ts` (22 files, the import alone).
- **The SHACL helper is shared:** `packages/semantic-install/test/shacl.ts` and `rdfjs-modules.d.ts` moved to `packages/semantic-install/testing/` (exported as `@webarchi/semantic-install/testing`), with `validateTriples` for stored triples. The app-api's `tsconfig.json` includes the declarations of the RDF/JS packages, which ship without types.
- **`apps/app-api/test/read-order.test.ts`:** a model whose lists are in an order that neither names nor IDs give, read through the routes: the properties of a concept, a folder, a view, and the model; the specializations; the label expression of a folder, the first of two features by position, with the first property of a key; the search on a key's values, which decides on the first property with the key; a change of keys and an edit of a property by index, which write the list again; and the children, source and target connections, and export of a view.
- **`apps/app-api/test/operations-shacl.test.ts`:** Archisurance with the stand-in validating every dry run and commit with the installed shapes, and the stored triples validated after every step: a rename, documentation, a property, a new element moved to a user folder, an association with one association ending at it and one starting at it, the delete of that association (which takes both along), its restore, and the delete of the element.
- **`scripts/lib/mutants.mjs`:** ten mutants: each sort by position of the reads (five in `reader.ts`, the property lists of `operations.ts`, the members and the target connections of `packages/model-rdf/src/from-triples.ts`), and the source and target of the relationships that a delete takes along at a deleted relationship (`deletion.ts`).
- **Documents:** `docs/testing.md` describes the stand-in, the order, the typing, and the SHACL test, and names the new mutants; `docs/end-user-authentication-plan.md` and `docs/healthydata-authentication-plan.md` name where the stand-in is now, and the removed files by the commit that has them.

## The choice of the open question

The issue asks whether a periodic run of the same scenarios against the stand-in and the real HealthyData is wanted beyond the smoke suite. Not built here: the smoke suite runs daily against HealthyData `main` (development agreements, "Daily CI run") and covers 42 of the 49 operation types, the stand-in is now held to the contract by its types and to the shapes by the SHACL test, and a second runner of the same scenarios would need a stack in the unit tests. The pull request names it as a choice to look at.

## Validation

- Each new test seen to fail without what it guards:
  - the reads' sorts: `pnpm mutants` on the eight `read-order-*` mutants against `read-order.test.ts`, all killed. Before the new test, with the stand-in answering newest first, `pnpm mutants --packages` against all app-api tests: five killed (the specializations, the search's properties, the property lists of `operations.ts`, the members, and the target connections) and three survived, the three of the issue: the label expression of a folder, the properties of an object, and the properties of a folder.
  - the delete: `delete-relationships-at-relationships-source` and `-target`, killed by `operations-shacl.test.ts`, where the stand-in refuses the dry run (`ValidationFailed`, `sh:class` of `am:source` and `am:target`) as HealthyData would.
  - the stand-in: its order (the reads in the order of writing: three tests fail) and the rebuilt index (left out: the rewrite test fails).
  - the types: a required field added to `TripleCollectionResponseDto` and a field of `SubjectGraphResponseDto` renamed in `types.gen.ts` fail the package's type check at the stand-in.
- `pnpm check`: passed (generated files, type check, lint, format, documents, dependency rules; 348 test files with 5,087 tests passed and 2 skipped; 20 performance tests), after the last change to code; a first run failed only on three paths of the removed fakes in two plans, now corrected.
- No smoke run: the change is to tests, their stand-in, and documents; no code of the app-api, the web, the installer, or a contract changes, and the smoke suites do not use the stand-in. HealthyData `main` at the time: `f6071c6`.

## Known limitations and follow-up

- The stand-in still does not validate by itself: a test that needs SHACL passes `validate`, which costs about half a second per write on Archisurance, so only `operations-shacl.test.ts` does. Its shape rule approximates HealthyData's, as before.
- Its paging is by offset; HealthyData's cursor is the last ID of a page, which a write between two pages affects differently.
- A production import of `@webarchi/healthydata-client/testing` or `@webarchi/semantic-install/testing` is not refused by a rule of `.dependency-cruiser.cjs`; `@webarchi/core/testing` has none either. The rule is [#402](https://github.com/SynArch-NL/WebArchi/issues/402)'s (this link added by the review fixes).
