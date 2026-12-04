# Commit summary: a file or an ID that the readers cannot handle is refused with a reason (#326)

## Scope

Issue #326, a low finding of the quality review 2026-12 (#333): inputs that fell between the rules. Each was reproduced first, against the packages and through the routes:

- an object with the Archi ID `.` or `..` was imported (`201`) and could not be read by its address: the address `…/concepts/.` is another address to every client and router;
- an object with an ID of more than 200 characters was imported, and every route refused the ID. The router refused an ID in a path from 101 UTF-16 code units already (`414`, outside the error contract), so an ID of 101 to 200 characters, which the contracts take, was unreachable too;
- an ID with half of a surrogate pair made `resourceIri` throw `URIError`: an operation that named such an ID as its folder answered `500`;
- an operation created an object with the ID `.`, `..`, or one with white space (`200`), which the import refuses;
- an exchange file with a DOCTYPE and an entity that its text uses was answered as `500`, when it was named as an exchange file: libxml2 raises its base error class for it, and the validation caught the subclass only;
- text directly in the element of an object was left out without a warning.

The branch is `fix/326-unreadable-file-invalid` from `main` at `7ff3b19`.

## The decision

The issue's open question, whether to refuse the IDs that Archi itself accepts or to encode and carry them, is decided in [ADR-0007](../adr/0007-rdf-mapping-of-models.md), "Which IDs an object may have": every ID is carried as it is, percent-encoded in the IRI and in an address, except white space (as before), half of a surrogate pair, `.` and `..`, and more than 200 characters, which are refused. Archi makes none of these IDs itself (`UUIDFactory.createID`; the XML names of an exchange file in `XMLModelImporter`; `CSVImporter.checkIDForInvalidCharacters`), and reads any text as an ID (`IIdentifier`, `ModelChecker.checkHasIdentifier`). The alternatives, with why not, are in the ADR.

## Changes

- **`packages/core/src/ids.ts`:** `archiIdProblem(id)` with the four problems, `MAX_ARCHI_ID_LENGTH` (200, counted in code points as the contracts count), the sentence part of each problem, and `shownArchiId`, which cuts a long ID off in a message.
- **`packages/core/src/model-checker.ts`:** `InvalidIdentifier` for each problem, with the ID as `objectId`. The model's own ID is in no IRI and no address, so `.`, `..`, and a long ID are no problem there; white space and half a surrogate pair are.
- **`packages/model-rdf/src/iris.ts`:** `encodeIriSegment` answers for every text: half of a surrogate pair becomes the three bytes that UTF-8 would give it, which the encoding of no character gives, so the IRI is that of no other ID and `refOf` reads nothing from it. `isModelId`, `modelIri`, and `modelIdOf` refuse `.`, `..`, and more than 200 characters.
- **`packages/model-rdf/src/to-triples.ts`:** the mapping of a whole model refuses such an ID as `InvalidValue`, for a caller that skipped the checker. The mapping of single objects, which an edit of a stored object uses, does not ask.
- **`apps/app-api/src/models/operations.ts`:** the builder of an operation checks the `mdl:archiId` triples that the operation adds, once for every operation, also within a compound: `400` `InvalidObject`. That covers every way in which an operation makes an object (create, duplicate, restore, paste, add components, generate a view, a new specialization) without a line in each. No new reason code, and no change to a route file.
- **`apps/app-api/src/app.ts`:** `maxParamLength` of 400 code units, twice the 200 characters, so that an ID as long as the contracts take is reached by its address.
- **`packages/exchange/src/exchange/validate.ts`:** libxml2's base error class is a verdict on the file too, at the parsing and at the validation: not valid, with the message "The file cannot be validated: …".
- **`packages/archimate-io/src/parse.ts` and `issues.ts`:** the warning `UnexpectedText`, "Text directly in '<element>' is left out.", once for an element, for text other than white space.
- **`packages/core/testing/model-arbitrary.ts`:** the generator draws the starts of its IDs, half of them from the characters that an IRI, an address, and XML escape (the number after the last `-` keeps them apart); one list of properties in three repeats its first key; and an object lies up to six folders below its top-level folder, far within the nesting limit of 256.
- **Documents:** ADR-0007 (the decision, the two reason codes at the import, the warning), `docs/development-agreements.md` §6 (one line), `docs/testing.md` (the generator, two rows of the smoke suite).

**Deviation from Archi:** Archi's checker asks only that an ID is set, and Archi drops text in an object's element without a word. WebArchi refuses the four kinds of ID above, and warns about the text.

Archi sources studied, none ported anew: `IIdentifier`, `UUIDFactory`, `ModelChecker` (`checkHasIdentifier`), `CSVImporter` (`checkIDForInvalidCharacters`), `XMLModelImporter`, `XMLModelExporter` (`checkID`), `XMLValidator`, and `JDOMUtils` (which refuses every DOCTYPE).

## Comparable places

- **Every way in of an ID:** the import of a model file, of an exchange file, and of a template, a model from a template, and the import of another model or of CSV files into a model all run the model checker on the whole model, so each refuses with `ModelCheckFailed`; route tests cover the model file, the template, the CSV files, and the other model. The operations are covered by the one check above. The way back from an IRI to an ID (`refOf`) reads only what `decodeURIComponent` accepts, as before; the ID of an export is the stored literal.
- **A library's base error class escaping a reader:** the archive readers (`readArchimateFile`, `readTemplate`) wrap every error of the zip library; the XML readers (`parseArchimateXml`, `readXml`) get the XML library's errors through its error handler; the CSV reader wraps what its library throws; images are recognised by their first bytes without a library. Only the exchange validation let one through.

## Tests

- `packages/core/test/ids.test.ts` and `model-checker.test.ts`: each problem, the IDs that only need escaping, 200 characters of one and of two code units, and the model's own ID.
- `packages/model-rdf/test/iris.test.ts`: IDs that need escaping are one segment and read back; an ID that looks like a path stays within its model and kind; half a surrogate pair gets an IRI of its own that reads back as nothing; the mapping of a whole model refuses each ID with `InvalidValue`; the model ID.
- `packages/exchange/test/validate.test.ts`: the DOCTYPE with an entity, an external entity that names a file which the validator itself holds in memory, an entity that expands to a billion characters, and five more texts that must get a verdict.
- `packages/archimate-io/test/parse.test.ts`: the warning, once for an element, and none for white space or the text of a feature.
- `apps/app-api/test/unreadable-file.test.ts`: 30 route tests of all of the above through `POST /api/models/import`, the operations, and `POST /api/templates/import`, and of eleven IDs that are carried: imported, read by their address, renamed, and exported as they were.
- The property tests of the round trips (`packages/archimate-io`, `packages/model-rdf`, `packages/semantic-install`, `apps/app-api`) now run on the new draws. They uncovered nothing.
- `tests/integration/smoke-suite.mjs`: two steps, for the exchange file and for the IDs, the second with an ID of 200 characters through HealthyData.

With the changes to the sources set aside and the tests kept, 32 of the new tests fail: 5 of the checker, 7 of the IRIs, 2 of the validation, 1 of the reader, and 17 of the routes.

## Validation

- `pnpm check` passed: the generator check, typecheck, lint, formatting, the documents, the architecture rules, 3788 unit tests with 2 skipped, and the 20 performance tests.
- Of three runs of `pnpm check`, the first and the last passed. In the second, under load, two tests that this change does not touch ran past the default 5 s (`model-events.test.ts`, a template's deletion; `read-bounds.test.ts`, the views of a concept); both passed alone and in the last run.
- On a fresh smoke stack with HealthyData at `main` `f6071c6` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 163 of 163 steps, the two new ones among them. The GUI flows `import-model.spec.ts` and `exchange.spec.ts` passed (4 tests).
- The run time of the test files that use the generator, the best of three runs each, taken in turn before and after the change to the generator, on a machine under load: `packages/core` 0.53 s before and 0.59 s after, `packages/model-rdf` 0.95 s and 0.98 s, `packages/archimate-io` 0.84 s and 1.03 s, `packages/semantic-install` 2.95 s and 2.90 s, `apps/app-api` 4.87 s and 4.90 s. Single runs varied by a factor of two with the load, in both directions. Five hundred models of one seed hold 12 % more objects than before (37,874 against 33,700), 8,908 of them with an ID that is not `id-<n>`, and 1,223 lists of properties that repeat a key, against 17; the deepest folder is at level 7, against 2.
- The smoke suite ran twice: its step for the exchange file first posted the file without its format, which the reader of a model file refuses, not the validation; the step now names the format, and the second run passed with it (163 of 163 again, without the GUI flows, which the change to the step does not touch).
- Not run: the other GUI flows, which CI runs on the pull request; the preview rollout, which follows the merge.

## Known limitations and follow-up

- A model stored before this change with such an ID is not changed. Its objects are read and edited as before; the checker refuses the model where it is asked about the whole of it, its export and an import into it. An operation could make such IDs until now, an import the IDs `.`, `..`, and long ones. (Corrected by the review: this sentence ended "as it did for an ID with white space", which held for white space only; a model stored with `.`, `..`, or a long ID was exported and imported into before. The review fixes take that refusal away again, [commit-summary-326-review-fixes.md](commit-summary-326-review-fixes.md).)
- The undo of a delete of such an object is refused (`InvalidObject`), as the restore brings its ID in again. (The review fixes take this away too.)
- The route contracts still take `.` and `..` as a model ID by their pattern; the app-api answers `404` for them, as for any model that is not stored. The pattern is part of the generated client, and was left alone.
- An ID in a path of more than 400 code units is answered by the router itself (`414`), outside the error contract of the app-api, as it was from 101 code units before: [#373](https://github.com/SynArch-NL/WebArchi/issues/373). (Corrected by the review: this pointed at #308, which does not cover the router's own answers.)
- The exchange import recognises a file by its content only without a DOCTYPE; one with a DOCTYPE is refused as a model file unless the request names its format. Both refuse it.
