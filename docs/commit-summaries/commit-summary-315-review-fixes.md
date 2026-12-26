# Commit summary: the review fixes of the shared model queries (#315)

Refs #315. The review of pull request #579 at `1e9986d`: a full review by angle (correctness; security and tests; documents and rules), after which another reviewer tried to refute each finding. 11 findings held, and no candidate was refuted. Two are about the behaviour when Trilibre fails, four about tests, and five about documents and leftovers.

## Scope

All 11 findings are fixed.

## Changes of behaviour, all when Trilibre fails

- **A failure of the storage ends a read of several calls at once** (correctness-1, `apps/app-api/src/models/one-state.ts`). `readOneState` throws it on as it is, without the check of the state and without a repeat. So the log names the call that failed, and a Trilibre that does not answer costs one timeout and not two.
  - Before this pull request the read models checked and repeated such a read, and the read of a whole model (the export, the validation, Save As Template) threw it at once. The first commit gave both the way of the read models. Both have that of the whole model now.
  - A read that failed for another reason is still checked, and repeated when a write came in between: it may have seen half of that write, as a relationship without its end.
  - The line between the two is the class of the error. Trilibre's client throws a `HealthyDataError` for every call of a read that fails, and nothing else in a read throws one. No write makes such a call fail: the reads ask by a filter (`GET /triples` and the search of subjects), which answers nothing for what a write removed. Trilibre answers `404` for a triple or a value that it does not find by its ID; the app-api asks for none by its ID, and a write deletes triples and never a value. A cursor is a place in the order of the IDs, so a removed triple does not break it (read in Trilibre's source at `0c7ab0c`). What half of a write can bring about is an error of the mapping or of the reader itself.
  - What is given up is the repeat of a read that timed out while a write kept Trilibre busy.
- **The error that a route answers has the error of Trilibre's client as its cause** (security-tests-1, `apps/app-api/src/models/storage-failure.ts`), in the reader, the editor, the catalog, the import, the templates, and the model store. The log then shows the stack of the call: the search, the query, and, within its ten frames, the read or the single operation that made it. The operation within a compound can lie beyond them. The error for users and grants had it already. The message stands twice in that line, as the logger joins the messages of the causes; the body of Trilibre's answer is not in it, and no client reads more than before.

## Tests

- **`apps/app-api/test/two-models.test.ts`** (new, security-tests-2): a query of a model answers objects of its own model only, for the five queries that had no such test. They are the use of the images in their list and for a delete, the images with the source of a new SVG, the specializations, and the properties with a key.
- **`conditional-reads.test.ts`:** a read that writes interrupted at both attempts answers no `ETag` (security-tests-3).
- **`one-state.test.ts`:** triples in another order cause no second run (security-tests-4). A failure of the storage leaves the read as it is, after one run and no check. The test that such a read of a whole model is repeated after a write is now the test that it is not.
- **`failure-answers.test.ts`:** the violations of a template, an import, and a new model that the shapes refuse (security-tests-5). Every line of a failure of the storage names the client's error, and the lines of two reads and two operations whose search failed tell them apart.
- **`templates.test.ts`:** a template file whose model Archi would not save is refused in the words for a template (security-tests-5). `refuseProblems` has no default for its message any more, so the compiler asks each caller for one.
- **`storage-failure.test.ts`:** the cause, behind each of the eight reads and writes of the domains.
- **Mutants:** twelve more in `scripts/lib/mutants.mjs`, 16 for this pull request now.

## Contract, documents, and leftovers

- **The contract of `POST /api/templates`** says that the base64 of a thumbnail has its padding, and what is answered otherwise (docs-rules-1). Only a description changes, no type and no pattern. The review of the images up to 8 MiB had left the check of the thumbnails apart, as the shared one would change this contract (`commit-summary-images-up-to-8-mib-review-fixes.md`, item 6). The first commit made that change, for one strictness of base64 in every request; the contract says it now.
- **`ARCHI_ID`** comes from `apps/app-api/src/models/mapping.ts` in `catalog.ts` and `change-id.ts` too (docs-rules-2). The two private copies in `packages/model-rdf` are another package's and stay.
- **The first commit summary** is corrected where it was wrong: the reads of a whole model answer `500` for a defect too (docs-rules-3), the fifth set that the editor searched in one search (docs-rules-4), and the contract that takes less (docs-rules-1). Two of its lines point here, for the repeat that is gone.
- **`docs/testing.md`** names the rules of the mutants of #315 (docs-rules-5).
- ADR-0011 has the rule for a failure of the storage, and ADR-0015 the cause.

No Archi source was ported.

## Validation

- `pnpm check`: passes, with 6,299 unit tests (2 skipped) and the 32 timed tests.
- `pnpm mutants` for the 16 of this pull request: 16 killed. By hand, each undone: the reader, the catalog, or the editor's read of the capacity without the cause fails tests of `failure-answers.test.ts`.
- Not run: the smoke suite and the GUI suite, which run in the pull request's CI, so no Trilibre commit was used for tests here.

## Known limitations and follow-up

- The later pull requests of #315, as the first summary says.
