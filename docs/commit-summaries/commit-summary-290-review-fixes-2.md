# Commit summary: the second review fixes of the nesting limit (#290)

## Scope

The first round of review fixes changed what an import answers (a problem code and a message of its own for the limit, the exchange reader's error mapped), so pull request #336 got the agent's own review again, at its head `20e909c`, which holds `main` with pull request #334 merged in: six findings, posted as a comment review with one inline comment each. Each was tested against the code before anything changed. Five held and are fixed; one held and stays, described as it is.

## The findings and what changed

1. **The own-limit answer was given whenever any problem was the nesting,** also for a file with errors that Archi refuses too, such as a canvas model that nests too deep as well, and the message was then every error joined by line breaks. **Changed:** `ArchimateParseError.ownLimitMessage` is the limit's sentence only when the limit is the file's one error, and nothing otherwise; it replaces `ownLimit`. A file with another error stays "no model that Archi opens".
2. **The new branch for the exchange reader's own error was said to be unreachable and is not:** a valid exchange file with a DOCTYPE passes the validation, as the XSDs do not see a DOCTYPE, and the reader refuses it; that answered 500 before the first round. No test reached the branch. **Changed:** the comment says what gets there, and a route test posts Archi's sample exchange file with a DOCTYPE and expects `400 InvalidFile` with the problem `XmlError`, "A DOCTYPE is not allowed.". The test of a file that nests too deep now asserts the `SchemaViolation` that answers it.
3. **The documents said that every uploaded XML file that nests too deep is refused with `NestingTooDeep`.** Only a model file is: an exchange file is refused by its validation, as `InvalidFile` with a `SchemaViolation` in libxml2's words, and a template's manifest as a manifest that cannot be read. **Stays, described as it is:** the index row, ADR-0007, and `docs/testing.md` say which file answers how. The exchange file's answer is what it was before this pull request, as libxml2's limit held already; giving it the limit's own sentence means reading the file before validating it, or recognising libxml2's message, and is no part of this issue.
4. **`readXml` failed in two ways:** the depth stopped the reading, while a DOCTYPE and an XML error only noted the failure and read on to the end of the document. **Changed:** every refusal stops the reading where it is found; a test with a DOCTYPE and with an XML error on the first line of two million elements ends within 200 ms, at line 1.
5. **The same choice of message was written out at three places.** **Changed** with finding 1: each is `error.ownLimitMessage ?? '…'`, and the rule is in the one getter.
6. **Figures in comments and documents disagreed with the measurement:** "for minutes" where 55.8 s was measured, and 4.5 MB where the fixture's file is 4.6 MB. **Changed:** `xml-limits.ts` and ADR-0007 say "most of a minute" for a hundred thousand nested elements; the test's comment says 4.6 MB. The first summary's 3.8 MB is the file of the first measurement, which had shorter tags, and stays.

## Changes

- `packages/archimate-io/src/issues.ts`: `ownLimitMessage`.
- `apps/app-api/src/models/import.ts`, `templates.ts`, `model-import.ts`: the message by it; the comment of the exchange branch.
- `packages/exchange/src/xml/read.ts`: one `refuse` for every refusal, which stops the reading.
- Tests: a canvas model that nests too deep (the reader and the route), the DOCTYPE in an exchange file (route), the reader that stops at the first refusal.
- `docs/adr/0007-rdf-mapping-of-models.md`, `docs/adr/README.md`, `docs/testing.md`, `packages/archimate-io/src/xml-limits.ts`.

No Archi source is involved.

## Validation

- `pnpm check` passed on the branch with `main` merged in: 3385 unit tests with 2 skipped, and the 20 performance tests.
- Not run again: the smoke suite and the GUI flows, which passed on `71fb181` before `main` was merged in (HealthyData `main` `f6071c6`, 155 of 155 steps). This commit changes which message a file with several errors gets and where the exchange reader stops; route and reader tests cover both, and CI runs the smoke suite and every GUI flow on the pull request.

## Known limitations and follow-up

- An exchange file that nests too deep is answered in libxml2's words (finding 3). With the wide file at the limit and the nesting that the operations do not limit, it belongs to the limits of an import: issue #294.
