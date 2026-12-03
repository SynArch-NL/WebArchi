# Commit summary: the review fixes of the nesting limit (#290)

## Scope

The agent's own review of pull request #336, the fix of issue #290, at its head `4492742`: nine findings, posted as a comment review with one inline comment each. Each was tested against the code before anything changed. Seven held and are fixed; two held and stay as limits of the change, recorded where they belong.

## The findings and what changed

1. **The limit bounds the parser's cost per element at 256 lookups; it does not remove it.** Measured by the review: eight million empty elements at depth 256, 32 MB of XML from a 31.5 kB archive, take 19.8 s and are accepted; at depth 3 they take 1.4 s. **Stays:** the limit removes the growth with the square of the depth, which was the issue, and leaves a factor of at most about fourteen for a file that is both wide and as deep as allowed. What bounds that is how much an archive may unpack to, which is issue #294; the measurement is noted there. Removing the lookup itself means resolving namespaces outside the parser in both readers, a larger change than this issue.
2. **WebArchi can export a file that its own import refuses:** a model that reached more than 254 nested folders, or objects nested that deep, through operations. The first summary said a limit on one operation's JSON would close it; the depth builds up over many flat operations too. **Stays, corrected:** the consequence is in ADR-0007 with the limit, and issue #294 has the corrected note: it needs a check of the depth that a create, a move, or a reparent leaves.
3. **The exchange import did not map the reader's own error:** `readExchangeFile` caught `ExchangeImportError` only, so a document that the validation accepted and `readXml` refused would have answered 500. Not reachable today, as libxml2 refuses the same depth first. **Changed:** an `XmlReadError` is a refusal of the file, `400 InvalidFile` with the problem `XmlError`; a route test posts an exchange file that nests one element too deep and expects `InvalidFile`.
4. **The answer said "The file is no model that Archi opens" for a refusal that is WebArchi's own.** **Changed:** the limit has a problem code of its own, `NestingTooDeep`, and `ArchimateParseError` tells with `ownLimit` that the refusal is no judgement of Archi's; the three places that open a model file then answer the problem's own sentence, "The file nests its elements deeper than 256 levels.".
5. **The limit was tested through nested folders only.** **Changed:** tests for a hundred thousand nested elements that the reader leaves out, inside a root that it refuses, and inside a text element, each ending in `NestingTooDeep`; and the template whose model nests too deep is also posted to the import of a model, which opens a template too.
6. **Two time bounds also measured the test's own work** (the compression of the archive, the building of the text). **Changed:** both are built before the clock starts.
7. **"One limit of an import is fixed and has no variable" was not true:** the unpack limits are fixed too. **Changed:** `docs/testing.md` names the three limits that no variable changes, with #294 for the unpack limit.
8. **The decision was a row of the second table, where a decision on security and a contract belongs in an ADR.** **Changed:** it is in ADR-0007 under "The import", beside the import's other refusals and the image limit of decision K, with its reason and the two consequences it accepts; the row of the index points there. An ADR of its own for one number of the import was the alternative; the import's limits are in ADR-0007 already.
9. **The file of the issue was written out four times.** **Changed:** `nestedFoldersXml(levels)` in `@webarchi/core/testing`, beside `nestedFoldersModel`, serves the three tests and the smoke step.

## Changes

- `packages/archimate-io/src/issues.ts`, `parse.ts`: the code `NestingTooDeep` and `ownLimit`.
- `apps/app-api/src/models/import.ts`, `templates.ts`, `model-import.ts`: the message of a refusal by the limit; the exchange reader's `XmlReadError` mapped.
- Tests in `packages/archimate-io`, `packages/exchange`, and `apps/app-api` as above; `packages/core/testing/nested-model.ts`; the smoke step.
- `docs/adr/0007-rdf-mapping-of-models.md`, `docs/adr/README.md`, `docs/testing.md`.

No Archi source is involved. The deviation from Archi is the limit itself, as the first summary says.

## Validation

- `pnpm check` passed: 3369 unit tests with 2 skipped, and the 20 performance tests.
- On a fresh smoke stack with HealthyData at `main` `f6071c6` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 155 of 155 steps; the step for the file of the issue got `NestingTooDeep` with the problem's sentence as the answer's message in 15 ms. The GUI flows `import-model.spec.ts` and `import-results.spec.ts` passed (2 tests).
- Not run: the other GUI flows, which CI runs on the pull request.

## Known limitations and follow-up

- Findings 1 and 2, on issue #294.
