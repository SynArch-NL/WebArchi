# Commit summary: the review fixes of the IDs and files that the readers cannot handle (#326)

## Scope

The fixes of the first review of pull request #371 (issue #326), the "Claude review" on the pull request: the full form, by three reviewers (correctness, security and tests, documents and rules), with a separate pass that tried to refute every finding and ran each at the head and at `main`. Eighteen candidates, which overlapped, gave twelve findings that held: two P2 and ten P3. None was refuted whole; parts of three were (below, with the finding). Eleven are fixed here, and one needed no change to the repository.

The first workset is [commit-summary-326-unreadable-file-invalid.md](commit-summary-326-unreadable-file-invalid.md).

## The decision of this round

The two P2 findings showed that the rule on IDs, asked of every model that the checker sees, broke what was stored: a model stored with an object ID of `.`, `..`, or more than 200 characters answered `500` at its export and refused every import into it, where both worked on `main`, and the undo of a delete of such an object was refused. The rule is now asked **where an ID comes in, not of what is stored** ([ADR-0007](../adr/0007-rdf-mapping-of-models.md), "Which IDs an object may have", choice 4; [ADR-0014](../adr/0014-operations-api.md), "Undo by inverse operations"):

- **Chosen:** the two rules that only an address asks (`.` and `..`; more than 200 characters) are not asked when a stored model is written to a file, not of the objects that a model held already when a file is imported into it, and not of an inverse (`restore`, an operation that sets `restore`, and `replaceModel`), so that nothing stored gets stuck and a delete can be undone. A restore that a client writes by hand can then store such an ID, as on `main`: the app-api keeps no record of what was deleted and cannot tell the two apart.
- **Not chosen:** the rule everywhere. It leaves stored models that cannot be exported or imported into, and deletes that cannot be undone, which is the loss that the inverses exist to prevent.

White space and half of a surrogate pair, which no file holds, stay refused wherever `main` refused them.

## Changes, by finding

1. **A stored model with such an ID is exported and imported into again** (P2).
   - `packages/core/src/ids.ts`: `isAddressOnlyProblem` names the two rules of an address. `packages/core/src/model-checker.ts`: `checkModel(model, { isStoredId })` does not ask those two of an object that the caller says is stored.
   - `packages/archimate-io/src/write.ts`: `writeArchimateFile` writes a model that exists, so it asks neither; the export of a model and of a template answer `200` again.
   - `apps/app-api/src/models/model-import.ts`: `importModel` and `importCsv` ask the two rules of the objects that the import brings in, not of the IDs that the stored model held; `replaceModel`, the inverse of an import, asks them of none. `packages/model-rdf/src/to-triples.ts`: `modelToTriples` takes the same `isStoredId`, since its own check would refuse the model otherwise. The refuter had prototyped the export; the import into a model is new here.
   - Refuted in part by the refutation: saving such a model as a template was never refused, as a template gets new IDs.
2. **The delete of such an object is undone again** (P2). `apps/app-api/src/models/operations.ts`: the check of the IDs that an operation adds skips a `restore` and an operation that sets `restore` (the inverse of `deleteProfile` is a `createProfile` that does). The test "is refused as the ID of a restored object" said the opposite and is rewritten: such a restore is taken, a create beside it in a compound is still refused, and half a surrogate pair is still `InvalidText`.
3. **`GET /api/models/../events` answers `404`, not `500`** (P3). `apps/app-api/src/routes/model-events.ts` asks `isModelId` before it builds the model's IRI, as the reader does. Every other place in `apps/app-api/src` that builds a model IRI from a request was checked: the reader, the catalog, the templates, and the editor ask `isModelId`; the access routes and the paste's source are reached only behind the authorization, which asks it first, or with IDs that `copySourcesOf` filtered; the import and the template import make their IDs themselves. Only the events route was open, and only without end users.
4. **The router's limit is set through `routerOptions`** (P3), `apps/app-api/src/app.ts`: the top-level option is deprecated in the installed framework and warned at every start.
5. **The catch of the XML library's base error at the parsing is gone, and the one at the validation is narrow** (P3), `packages/exchange/src/exchange/validate.ts`. Read in libxml2-wasm 0.7.2: the parsing raises `XmlParseError`, a subclass of `XmlLibError`, for every document that it refuses, and the base class only from the library's own accessors or for an option that this call never passes, so no file reaches that catch. The validation raises the base class with the one message "Invalid input or internal error" for a document that libxml2 cannot validate at all, which is the DOCTYPE case of the issue; the catch there now takes that message only, and any other base error stays a failure. libxml2 gives the same answer for a failure of its own at that point, which the library does not tell apart; the header comment says so. Refuted in part: "Schema is null or failed to allocate memory" comes from compiling the schema, outside both `try` blocks, and was never turned into a verdict.
6. **A property test of the IRI escaping itself** (P3), `packages/model-rdf/test/iris.test.ts`: for every object of a generated model, the IRI of its kind and ID is one segment below the model, reads back to that kind and ID (`refOf`, `decodeIriSegment`), and is the IRI of no other object; and a list of IDs of which one is the escaped form of another gives as many IRIs. The test counts the IDs that the escaping changed, so it fails if the generator stops drawing them.
7. **A route test of an exchange file with a refused ID** (P3), `apps/app-api/test/unreadable-file.test.ts`: an identifier of 201 characters answers `400` `ModelCheckFailed` with `InvalidIdentifier`, with and without `format=exchange`, and one of 200 is imported.
8. **The router's own answers have an issue** (P3): the first summary pointed at #308 for the `414` beyond 400 code units, which does not cover it. It links [#373](https://github.com/SynArch-NL/WebArchi/issues/373) now, and the index row "The limits of the app-api's entry points" names the router's limit. That sentence of the first summary is corrected in place, and says so.
9. **The index shows the decision** (P3): the rows of the first table of `docs/adr/README.md` hold the titles of the ADRs without such notes, so the decision has a row in "Other decisions", after the nesting depth, which lives in ADR-0007 too.
10. **ADR-0007 says what the code does** (P3, two findings): an object with the ID `.` or `..` could not be read by its address, and was renamed and deleted like any other, as an operation names it in its body; and the pattern of a model ID in the route contracts still takes `.` and `..`, for which every route of a model answers `404` (`403` with end users).
11. **The first summary's limitation** "as it did for an ID with white space" held for white space only. It is corrected in place, and says so; fixes 1 and 2 take the refusal away.

**Not changed in the repository:** the finding that the pull request does more than the issue's scope said. The widening is the investigation of comparable paths that the agreements ask for; the worked scope is recorded on issue #326.

## Tests

`apps/app-api/test/unreadable-file.test.ts` has 49 tests, 19 more:

- **Stored models**, four of them seeded into the storage as an earlier version stored them, one for each kind of ID (`.`, `..`, 201 characters, and `a b`). The test app takes triples to store as they are (`stored` in `apps/app-api/test/operations-app.ts`), since the mapping of today refuses such a model. For each: the export answers as on `main` (`200` with the ID in the file; `500` `StoredModelInvalid` for white space), and that export is refused at a new import, the limitation that remains; an import of CSV files and of a model file into it answers as on `main` (`200`; `400` `ModelCheckFailed` for white space), its inverse puts the content back, and a file that brings in another such ID is refused; and the delete of the folder that holds the object is undone, with the folder read back equal.
- **A model ID of `.` and `..`**, sent over a socket as it is, plain and percent-encoded, since a client library resolves the dots: `404` `ModelNotFound` on the routes of a model, the events and the operations among them.
- **The start of the app** gives no deprecation warning.
- The restore and the exchange file, above.

Unit tests: the checker with `isStoredId` (`packages/core/test/model-checker.test.ts`), the writer with an ID that only an address cannot hold and one that no file holds (`packages/archimate-io/test/write.test.ts`), the mapping with `isStoredId`, and the property of the IRIs (`packages/model-rdf/test/iris.test.ts`).

Mutations, each run against the tests above:

- the events route without its question: the four tests of the model ID fail;
- the router's limit as the top-level option: the test of the start fails;
- `writeArchimateFile` asking every rule: the three exports and the three imports fail;
- the import asking every object, or asking none; `replaceModel` asking every object; the mapping ignoring `isStoredId`: the three imports fail each time, and with "none" also the existing test of a refused import;
- the check of the operations without the exemption of a restore: the four undos and the two tests of a restore fail;
- an encoder that leaves `/` as it is, and a decoder that decodes twice: both new tests of the IRIs fail, each time.

No test takes the removed catch at the parsing, as no file reaches it; the test of the DOCTYPE with an entity pins the message that the catch at the validation takes.

## Validation

- Targeted: `apps/app-api/test/unreadable-file.test.ts` 49 of 49, with the tests of the import into a model, the event streams, the deletion, the templates, the exchange routes, the round trips, and the specializations beside it (148 tests in nine files); the changed test files of `packages/core`, `packages/model-rdf`, `packages/archimate-io`, and `packages/exchange`.
- `pnpm check` passed after the last change to code: the generator check, typecheck, lint, formatting, the documents, the architecture rules, 3814 unit tests with 2 skipped, and the 20 performance tests.
- On a fresh smoke stack with HealthyData at `main` `f6071c6` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 163 of 163 steps. The GUI flows `import-model.spec.ts` and `exchange.spec.ts` passed (4 tests).
- Not run: the other GUI flows, which CI runs on the pull request; the preview rollout, which follows the merge. The smoke suite has no step for a stored model with such an ID: the storage of the smoke stack takes a model only through the app-api, which refuses one now, so the route tests over the seeded storage are the proof.

## Known limitations and follow-up

- A model stored with an object ID of `.`, `..`, or more than 200 characters stays as it is. Its export is refused when it is imported into WebArchi again, while Archi opens it; an object with an ID of more than 200 characters can be named by no route, as before, so it cannot be read, renamed, or deleted alone; a model stored with white space in an ID answers `500` at its export and refuses an import into it, as before. The only repair today is a new model from a template of it. A way to give a stored object a new ID is [#372](https://github.com/SynArch-NL/WebArchi/issues/372).
- An import into a model does not ask the two rules of an object in the file whose ID the stored model already holds: that object is the stored one to the importer.
- A restore, a `createProfile` with `restore`, or a `replaceModel` that a client writes by hand can store such an ID in a model that the client may edit, as on `main`. It harms that model only, in the ways of the first point.
- The router's `414` and `400`, and the HTTP parser's own answers, are outside the error contract: [#373](https://github.com/SynArch-NL/WebArchi/issues/373).
- At the validation of an exchange file, a failure of libxml2 itself is answered as a file that cannot be validated (`400`), since the library gives both the same error.
