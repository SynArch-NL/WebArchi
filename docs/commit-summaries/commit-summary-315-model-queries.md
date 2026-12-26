# Commit summary: the reader, the editor, and the deletion share one module of model queries (#315)

Refs #315: the first of a few pull requests, with the first item of the issue's scope. The split of `apps/app-api/src/models/operations.ts` along its dispatch follows.

## Scope

- The reader, the editor, and the deletion each wrote their own queries over Trilibre: resources by their IDs, the descent of a subtree, and the search by a set of objects in chunks.
- Beside those, helpers were written more than once: the value of a predicate, stored triples to RDF, the check that a read saw one state, the hash of sorted triple keys, base64, "open a model file and check it", and the mapping of a failure of Trilibre to a domain's error.
- Each exists once now. Where the copies differed, the shared one does what is listed below.

## Changes

- **`apps/app-api/src/models/model-queries.ts`,** the queries over a client: `searchByObjects`, `resourcesById`, `byIds`, `resourcesAt`, `contentsOf`, `ownedBy`, and `subtreeOf`, with the chunk of 200 objects and the patterns that every caller wrote out (`inModel`, `ofClasses`, `iriObject`, `textObject`). `modelQueries(client)` gives them over any client, the overlay of a compound included, so that a part of the editor can take them through a small dependency object, as `model-import.ts` takes what it needs.
- **`apps/app-api/src/healthydata/permits.ts`:** `withPermits` runs a read or an edit with permits of its own, and `withinPermits` gives the client whose calls take them. The reader and the editor each had this in another form.
- **`apps/app-api/src/healthydata/stored-triples.ts`:** `valueOf`, the value of a predicate. It takes the place of seven writings, those of the users and the grants included.
- **`apps/app-api/src/models/versions.ts`:** `rdfOf` and `storedRdf`, over one conversion of a stored triple, and `contentVersion` beside the versions, over one key and one hash.
- **`apps/app-api/src/models/one-state.ts`:** `readOneState`, the check that a read saw one state, for the read models and the read of a whole model.
- **`apps/app-api/src/models/storage-failure.ts`:** `ofStorageFailure`, what a failure of the storage is to the errors of the reader, the editor, the catalog, the import, and the templates. The editor maps it once, around a whole edit; the wrapper around each of its 54 reads is gone, from the dependency objects of `model-import.ts` and `change-id.ts` as well.
- **`apps/app-api/src/models/base64.ts`** serves the thumbnails of a template, the file of an import into a model, and the images of a view's image too.
- **`apps/app-api/src/models/uploads.ts`:** `openModelFile`, `openTemplate`, and `refuseProblems` for the three imports.
- ADR-0011 records the module and where the permits are taken, ADR-0015 what a failure of the storage is.
- `eslint-suppressions.json`: one long function fewer in the editor, as `buildRestore` no longer passes the limit. The casts through `unknown` are as many as before.
- `scripts/lib/mutants.mjs`: four new mutants, and one that follows a renamed function.

`operations.ts` goes from 6,685 lines to 6,281, `reader.ts` from 2,840 to 2,641.

## Where the copies differed

The review was made at `1d6aafd`. Two of its remarks no longer held: the reads of an edit share 12 permits since issue #294, and the operations have one pair for base64 since issue #134.

| Helper | The difference | The shared one |
| --- | --- | --- |
| Search by a set of objects | The editor made one search, however large the set, for the places taken in containers, the siblings and connection ends of a restore, the connections of relationships, and those that end at a component; the others searched in chunks | In chunks. More than 200 objects take more calls, at once; Trilibre refused one search above its limit of 10,000 objects |
| The same | A subject that two chunks found came back twice, as a concept with two of more than 200 specializations, whose use was then counted twice | Once, as one search answers it |
| Resources by their IDs | The editor searched the chunks one after another for the references of a restore, the other ends of relationships, and the IDs of copies, and asked for an empty ID in place of an IRI that is none of the model | At once, and such an IRI is not asked for. A duplicate refused for an ID in its first chunk makes the calls of its other chunks too |
| Descent of a subtree | The reader tells each level to its caller, the editor did not need it | Tells it when asked |
| Contents of a class | The reader named the class first in some searches, the editor the container | The container first, which selects the most |
| Permits | The editor started no call that still waited when the edit had answered, the reader did | None is started |
| Stored triples to RDF | The editor left out a class outside the mapping, such as the one that marks a template; the reader, the deletion, and the read of a whole model kept it. The decoding ignores it | Leaves it out. The export and the templates ask for the class of a template by name (`storedExtra`) |
| One state | The read models repeat a read that failed after a write came in between, the read of a whole model did not | Repeats it, until the review: `commit-summary-315-review-fixes.md` |
| Base64 | A thumbnail was decoded without a check of its length | Checked as the images are |
| A model file | The import of a template dropped the line of a problem where the file is read, the other two kept it | Kept there; the templates' answer leaves it out, as before |
| The same | The import into a model does not refuse the problems of Archi's model checker in the file | Still so, on purpose: the model that the import gives is checked instead |
| Failure of Trilibre | The editor and the model store took every error for one, a defect of the app-api's own code included | Only an error of Trilibre's client or of the store |

`accessFailureOf`, the mapping for users and grants, stays: it speaks in the user's words with codes of its own, and maps the same errors already. The read of the capacity before an import into a model stays a failed read (`StorageUnavailable`), where the other imports answer it as the failed write that it is for.

## What a caller reads differently

- A defect of the app-api's own code within a read of an edit, a read of a whole model (the export, the validation, a template), or a write of the store answers `500 InternalError` and not `503 StorageUnavailable` (`storage-failure.test.ts`).
- A thumbnail whose base64 lacks its padding is refused with `400 InvalidThumbnail` (`templates.test.ts`).
- An export or a validation whose read failed after a write came in between is read again. The review took this back (`commit-summary-315-review-fixes.md`).
- The use of a specialization is counted once per concept above 200 specializations (`model-queries.test.ts`).

## Archi

Nothing ported.

## Validation

- `pnpm check` passes, with `main` merged in (`ba5208d`): 6,277 unit tests (2 skipped) and 32 performance tests.
- The existing tests pass unchanged. New are `model-queries.test.ts`, `one-state.test.ts`, and `storage-failure.test.ts` in `apps/app-api/test`, and one test in `templates.test.ts` there.
- The counts of calls and round trips that the tests pin are the same, and no bound of ADR-0011's route table changes.
- The four new mutants are killed by the new tests. By hand, each undone: the queries with permits of their own leave a descent waiting for good (three tests time out); a class of a template that the export does not ask for fails six tests of the templates; a level told before the search of the next fails the test of the descent and the one of the view's round trips; and an unchecked thumbnail and a store that maps every error fail their tests.
- The smoke suite passes on a fresh smoke stack with Trilibre at `0c7ab0c` (`origin/main`): 170 of 170 steps, before that merge, which brings nothing of the app-api.
- Not run: the GUI flows, which run in CI; nothing of the web changes. Of the contracts, one takes less than it did: a thumbnail needs the padding of its base64.

## Known limitations and follow-up

- The split of `operations.ts`, with a recorded size for the files of `apps/app-api/src/models`: the later pull requests of #315.
- The check that a stored resource is a model is still written out in each builder of the editor. It goes with the split.
