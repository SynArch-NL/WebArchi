# Commit summary: the mapping's lists of connections cost work linear in their entries (#450)

## Scope

The mapping of a model to triples builds, for each object, the list of the connections that end at it (`targetLists` in `packages/model-rdf/src/to-triples.ts`), and looked up every connection in its target's list with `list.includes`. Its work therefore grew with the square of the connections that end at one object: about 0.5 s for 22,000 connections at one figure, on the thread of the requests, in every import and in the count of the triples that a read makes since #358. This workset makes that work linear, with the same triples in the same order, and checks the other walks of the mapping and of the reader that test membership in a list per item.

## Changes

- `packages/model-rdf/src/to-triples.ts`: each list of connections keeps the set of its entries beside it; a connection that its target's list misses is found in the set and appended to the list, as before. The lists, and so the positions and the triples, are unchanged.
- `packages/model-rdf/src/from-triples.ts`, a comparable place: the reading of triples drops a value that the triples give twice for one subject and predicate, and found it by a walk of the values read before it (`objects.some(sameObject)`), per value. A predicate with many values on one resource (a concept with thousands of profiles, which the mapping writes as one triple per profile) cost work in the square of them. A predicate with more than one value now keeps the keys of its values in a set beside them; a predicate with one value, nearly all of them, gets no set. Two values are the same as before: an IRI by its value, a literal by its datatype and its value. `sameObject` gave way to `objectKey`.
- The other comparable places, checked and left:
  - The rest of the mapping (`to-triples.ts`, `from-triples.ts`, `change.ts`, `plan.ts`) tests membership in maps and sets; `from-triples.ts` filters the contents of a container once per containment feature, a fixed number of times.
  - The reader of the app-api (`apps/app-api/src/models/reader.ts`): the folder path of an object (`folderPaths`, and `treePath`) tests each folder against the path above it, which `MAX_XML_DEPTH` (256) bounds, as it bounds the depth of a model's folders. The label context of a view's labels (`viewLabels`) filters all the read relationships for each call of `relationships`; that is the label context that #501 changes, so it is left to that issue.

## Tests

- `packages/model-rdf/test/mapping.test.ts`, "the work of the lists (#450)": the entries that the walks of lists (`includes`, `some`, `indexOf`, `find`) look at are counted, not timed, while the mapping runs.
  - Storing and counting the triples of a model with 2,000 and 4,000 connections that end at one figure, listed there in reverse and not listed: twice the connections cost less than 2.5 times the work. The read model lists them as before: in the list's order, or after the listed ones in the order of the objects.
  - Reading a model with a concept of 2,000 and 4,000 profiles: the same bound. A profile that the triples give three times is read once, and the profiles keep their order.
- Mutations: `entry.listed.has` made `entry.list.includes` again fails the first test (16,008,110 entries against a bound of 10,010,382); the set of `from-triples.ts` made a walk of the values (`objects.some`) fails the second (8,022,107 against 5,027,767).
- `packages/model-rdf/test/triple-counts.test.ts` is unchanged and passes: the triple counts of the reference models are the same.

## Validation

- `packages/model-rdf`: 174 unit tests passed; typecheck of the tests, ESLint, and Prettier passed.
- `pnpm check` passed: 5,736 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- `pnpm smoke:integration` on a fresh smoke stack with HealthyData at `main` (7befee5): 169 of 169 smoke steps passed. No GUI spec was run: the change is inside the mapping and changes no GUI flow; CI runs the GUI suite.

## Known limitations

- The label context of a view's labels walks the read relationships per call (above); #501 changes it.
