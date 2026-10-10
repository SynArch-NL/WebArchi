# Commit summary: iteration 5, the read smoke

## Scope

Workset 7 of iteration 5: the read smoke on `webarchi-smoke`, with a dataset fingerprint that proves that reading writes nothing (development agreements §9, acceptance of iteration 5). It also fixes a bug of the read layer that the smoke found.

## Main changes

- **`tests/integration/read-smoke.mjs` (new):** a group of smoke steps, on the demo model and on the imported kitchen sink, each against the in-memory model of its file:
  - **the tree and every folder:** the nodes in Archi's order with their labels, relationship texts, `usedInViews`, `hasChildren`, and specializations;
  - **every concept:** name, type, documentation, folder, properties, specializations, and ends;
  - **the relations and "Used in Views" of every concept:** the same sets as Archi collects;
  - **every view:** its components, bounds, connections, bendpoints, and the concepts it shows;
  - **a search on names:** the same matches as Archi's filter, with the folder path of each.

  Every read stays within 10 seconds. The HealthyData calls of `Server-Timing` stay within the bounds of ADR-0011, and each step reports the highest count.
- **The dataset fingerprint** (`datasetFingerprint`): the number of triples, the highest triple ID, and a SHA-256 of all triple IDs. It pages by offset through `GET /triples`, 16 pages in parallel. It is taken before the first read step and compared after the last.
- `tests/integration/smoke-suite.mjs` runs the read smoke after the imports and round trips, before the second audit of the dataset.
- `docs/testing.md`: the read smoke and the fingerprint in the table of smoke steps.
- `docs/todo.md`: workset 7 is done, and workset 8 is next.

## Bug fixed: the properties of a folder appeared in the model tree

The read smoke found it on the kitchen sink, whose folder "Roles" has a property.

- **Cause:** in Archi, a folder has properties and features of its own, and the mapping stores them in the folder (`mdl:container`). The read of a folder's contents took everything in the folder, so the property became a node without a name. The probe of whether a subfolder has contents counted properties too, so a subfolder with only properties had `hasChildren: true`.
- **Fix** (`apps/app-api/src/models/reader.ts`): the contents of a folder and the probe are read by the classes of the tree (`TREE_CLASSES`: folders, the concept types, and the views), with an `rdf:type` pattern in the same search. That costs no extra call.
- **Comparable paths, checked:**
  - the top-level folders were already read by type;
  - the search reads properties by their owner on purpose, because a folder may match on its properties, as in Archi;
  - a concept, a view, and the model decode everything they contain into their own lists.
- **Regression tests** (`apps/app-api/test/reader.test.ts`): a folder with a property of its own and a subfolder with only a property. They show the contents without the properties, `hasChildren: false` for the subfolder, and an empty folder. Both tests fail without the fix.
- **Why the unit tests missed it:** none of the folders of Archisurance has properties. The kitchen sink is in the smoke for that kind of coverage.

## Validation

All stack tests use HealthyData `main` `a896b3c` (`pnpm healthydata:check`: OK).

- `pnpm check`: exit 0 (672 unit and contract tests, plus the performance budgets).
- **Smoke suite** on a clean smoke stack: `pnpm smoke:integration` passes all 36 steps. The read smoke ran:
  - **Demo model:** 26 folders (at most 7 calls), 296 concepts (at most 3 calls each), relations and views (at most 3 and 6 calls), 17 views (at most 8 calls, slowest 176 ms), and a search with 143 matches in 17 calls.
  - **Imported kitchen sink:** 12 folders, 97 concepts, 15 views (slowest 129 ms), and a search with 59 matches.
  - **Fingerprint:** 41,474 triples before and after.
- The first run of the read smoke failed on the folder "Roles" of the kitchen sink, which led to the fix above.
- **Preview:** `pnpm stack:preview:update` after the commit, for the fix of the read layer. The data and the install variant are kept.

## Limitations and follow-up

- **Duration:** the read smoke adds about 40 seconds to the suite, most of it the relations and views of every concept, at most 8 reads at a time.
- **The large model:** the read smoke covers models of the reference set. The large generated model is measured in workset 8.
