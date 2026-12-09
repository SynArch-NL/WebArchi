# Commit summary: the third review fixes of the bounded reading of an uploaded archive (#358)

## Scope

The fixes of the third review of pull request #444 (issue #358), at its head `2d5aacb`, after the second round of fixes. The review gave four candidates, measured or read, and a separate check tried to refute each: all four hold, two P2 and two P3, none refuted. This commit fixes all four; for the last, the time of an import into a model beyond the web's proxy, the fix is to record it as a known limit, with the reason below.

## Changes, per finding

### P2

- **The count of the left-out list entries missed the lists of objects that share an ID** (`packages/model-rdf/src/to-triples.ts`). The mapping keeps one list of the connections that end at an object per ID, but the count took from each list only the entries that the mapping would leave out of it alone: a connection that ends at the ID was kept in every list of the ID. A file of 244 kB whose 3,300 figures share one ID, each listing the same 3,300 connections that end there (10.9 million entries), counted 59,499 triples, passed the reading under the default budget, and held the thread of the requests for 1.9 s in an import into a model, which runs Archi's importer over the file before the model check refuses the ID. Now **every entry of a list of an ID after its first counts**, so that file counts 10,946,199 and is refused where it is read. A well-formed model has one list per ID and counts as before: the count still equals the mapping's triples for every reference model (`triple-counts.test.ts`), and, checked again for this change, for the 24 readable `.archimate` files of the repository and seven models through the exchange format.

  The same file had a second cost that the count does not see: **Archi's importer, as ported, sorted the list of the one figure that the ID finds once for each source figure with the ID** (`#orderTargetConnections` of `packages/core/src/import-model.ts`), whatever their own lists held. 11,000 figures with one ID, each with an empty list, and 11,000 connections that end there count 198,099 triples, within the budget, and that sort took 2.3 of the 2.5 s that the importer held the thread. Now **each object of a rebuilt view is ordered once**, by the first source object with its ID: 0.19 s for the same file. The order is WebArchi's own step (Archi takes the list from a hash table, in no defined order; the deviation is recorded in the file's header), and the change alters only the result of a view whose objects share an ID, which keeps every one of them, so that the model check refuses the model that the import gives.

- **No test covered the failure of HealthyData's capacity call before the reading** (`apps/app-api/test/failure-answers.test.ts`). Every import asks HealthyData for its capacity before the file is read, and answers its failure as the storage's: the import of a model and of a template as that of the write it is for, the import into a model as that of the read of an edit. Removing any of the three mappings made the route answer `500` `InternalError`, and every test passed. The test now makes only `GET /validation/capabilities` fail, the four ways the storage fails, on each of the three routes: the answer has the status, the code, and the fixed message of the failure, `503` `StorageUnavailable`, `500` `StorageRejected`, or `503` `WritesDisabled` for the two imports of a new model or template and `503` `StorageUnavailable` for the import into a model, with nothing of what HealthyData said, one line in the log, and nothing stored.

### P3

- **"Eight hold at most 256 MiB" undercounted the import into a model** (`apps/app-api/src/models/file-reading.ts`, ADR-0010). Its waiting reading holds the upload three times: the body of the request, the operation's base64 text of it (four thirds of the file, on the heap), and the bytes decoded from that, which the job in the queue holds; some 107 MiB for a file of 32 MiB, so eight such imports hold some 850 MiB. The comment of `READ_QUEUE_LENGTH` and ADR-0010 now say what each import holds. Not measured; read from the routes.
- **ADR-0010 and the proxy test said the wait and the reading leave "the write" its 120 s within the proxy's 180 s.** That holds for the import of a model and of a template, whose write is one call: 45 s of the reading at most and 120 s of the write, 165 s, which leaves 15 s for the calls that read around them, within 5 s each. An import into a model writes as an edit does, with a dry run and a commit that each have the write timeout, in up to three attempts that each read the file again: one attempt may take 15 s of reading and 240 s of writing under the default configuration and budget, three some 765 s. ADR-0010 ("Why the limits stop growing" and "What this does not bound") and the test's comment now say so, and record it as a **known limit**: the proxy answers `504` while the import goes on and may store the merged model, which the client finds when it reads the model again. It is not bounded here: the time beyond the proxy's is the write of a change, which every edit has, and a deadline across the attempts would not remove the consequence, as a call that the app-api gives up on does not stop HealthyData's commit.

### Documents

ADR-0010: the count of the lists of objects that share an ID and the importer's order once, the memory of the waiting readings per import, what fits in the proxy's 180 s, and the import into a model as a known limit. `commit-summary-358-review-fixes-2.md`: its statement that the count "counts the lists of objects that share an ID each" said more than the code did, and is corrected there with a pointer to this summary.

## Tests

- `packages/model-rdf/test/mapping.test.ts`: copies of a figure with its ID, each listing the connection that ends there, which the mapping refuses with `DuplicateIri`, count one triple more per entry of each copy's list, and without copies the model counts as the mapping gives it.
- `apps/app-api/test/upload-reading.test.ts`: a file of 500 figures with one ID, each listing the same 500 connections that end there, is refused with `413` `ModelAboveCapacity` by the import into a model (the other two routes refuse the ID by the model check first). The helper `listing` now takes the number of connections and of figures with the ID.
- `packages/core/test/import-model.test.ts`: a view with 20 figures with one ID sorts as often as with one (counted work, not time), and the figure that the connections end at keeps the source's order.
- `apps/app-api/test/failure-answers.test.ts`: the capacity call fails before the reading, on each of the three import routes, the four ways (12 tests).

Each fails without its change. Tried: the count of a list without its entries of a shared ID (the mapping test, and the route test, which answered `400` `ModelCheckFailed` instead of `413`); the importer without the order once (24 sorts against 5); and each of the three mappings of the capacity's failure removed, one at a time (4 tests fail each).

## Validation

- Targeted: `packages/model-rdf` (`mapping.test.ts`, `triple-counts.test.ts`, 34 tests), `packages/core` (`import-model.test.ts`, 11 tests), the app-api's `upload-reading.test.ts` (6) and `failure-answers.test.ts` (126). The shapes of the finding measured directly with the reading and the importer, before and after (above).
- `pnpm check` passed after the last change to code: see the pull request's validation for its numbers. `pnpm exec prettier --check` and `git diff --check` on the changed files.
- No smoke run in this round: the pull request's CI runs the smoke suite and the whole GUI suite, on HealthyData's current `main` (`7befee5` when this was written). No stack test was run for this commit.

## Known limitations and follow-up

- **An import into a model can outlast the web's proxy** (above, and ADR-0010): a known limit, not planned work.
- **The mapping's walk over the lists of a target costs the square of the connections that end at one object** (`targetLists`, `list.includes`, as on `main`): within the default budget some 0.5 s for 22,000 connections that end at one figure, on the thread of the requests in every import and in the reading's count. Not changed here: #450.
- The limitations of the earlier summaries of this issue stand: the CSV import (#446), the importer's square cost (#447), an entry that overstates its compressed size, no share per caller, and the unbounded queue of the layouts of Generate View (#451).

## Merging main

Merging `main` after issue #365 (pull request #441) conflicted in the imports of `apps/app-api/src/models/model-import.ts`: both this change's `UploadRefusal` and #365's `objectVersions` stay.
