# Commit summary: iteration 5, the app-api read layer

## Scope

Workset 5 of iteration 5: the read models of ADR-0011 in the app-api, as a module without routes, with counted HealthyData calls and tests against the in-memory model as the oracle. The routes, their OpenAPI, and `Server-Timing` follow in workset 6.

## Main changes

- **`apps/app-api/src/models/read-contract.ts` (new):** the TypeBox contracts of the read models:
  - the route parameters under `/api/models/:modelId`;
  - the node of the model tree;
  - references to concepts and views;
  - the model with its properties, the tree and a folder, a concept, its relations and views, a view, and the search query and result.

  The view itself is the object of the in-memory model of `@webarchi/core`, with a loose schema (`eClass` and `id` required).
- **`apps/app-api/src/models/reader.ts` (new), `createModelReader`:** the eight read models with the query plans of ADR-0011. Independent searches run in parallel, and every read is decoded with `triplesToObjects`.
  - **`model`:** the model resource and its direct contents, without the folders (2 calls).
  - **`tree`:** the top-level folders in model order, with whether each has contents (1, plus one per folder).
  - **`folder`:** one folder and its contents in the order of Archi's model tree (5, plus one per subfolder, as follows).
    - Labels and default names come from `core`.
    - "name (source - target)" for relationships, with the ends read by `mdl:archiId`.
    - The specialization (primary profile) of each concept.
    - `usedInViews` for every concept.
    - `hasChildren` for every subfolder, left out above 100 subfolders.
  - **`concept`:** with properties, specializations, ends, and the attributes of access, influence, and association relationships and of junctions (3 calls).
  - **`relations`:** "Model Relations", the relationships with the concept as source or target, sorted by text (3 calls).
  - **`conceptViews`:** "Used in Views", by walking up the containers of the referring components, one search per level (3, plus one per level).
  - **`view`:** the whole view, level by level, with the concepts (with their specialization) and views it refers to.
  - **`search`:** Archi's `SearchFilter` without regular expressions.
    - Text in the name, the documentation, or property values, optionally for chosen property keys.
    - Concept types, specializations, and views.
    - Match case.
    - Folders can match too.
    - Every match carries its path of folders.
  - **Errors:** `ModelReadError`, with the reasons `ModelNotFound`, `FolderNotFound`, `ConceptNotFound`, `ViewNotFound`, `InvalidSearch`, `StoredModelInvalid`, and `StorageUnavailable`.
- **`apps/app-api/src/healthydata/call-log.ts` (new):** the HealthyData calls of one request (count and summed duration), kept per request through `AsyncLocalStorage`, and their `Server-Timing` value.
- **`apps/app-api/src/healthydata/client.ts`:**
  - every call is recorded in the call log of the running request;
  - `subjectGraphsMatching` searches with any patterns, also with literal objects, optionally only the first page (for `hasChildren`);
  - a pattern without objects makes no call.
- `apps/app-api/src/models/catalog.ts`: `summaryOf` is exported for the model read.
- **ADR-0011:** the bounds of the view (4, plus one per further level) and the search (plus up to five) follow the implementation, and the plan of a view describes how its descent ends.
- `docs/todo.md`: workset 5 is done, and workset 6 is next.

## Tests

- **`apps/app-api/test/memory-healthydata.ts` (new):** HealthyData in memory at the level of HTTP. It supports `GET /triples` and `POST /triples/subjects/search` with every pattern, literal datatypes, and paging with a cursor, so the tests count real calls, pages included.
- **`apps/app-api/test/reader.test.ts` (new):** Archisurance is stored twice (`m1` and `m2`). The oracle is the in-memory model of the same triples.
  - **The model:** its properties, metadata, and profiles, in 2 calls.
  - **The tree and every folder:** nodes, order, labels, relationship texts, `usedInViews`, `hasChildren`, and specializations; the tree in exactly 1 + 9 calls, every folder within 5 plus its subfolders.
  - **Every concept:** its details within 3 calls.
  - **Every concept's relations:** the same set as Archi collects, with directions and texts, within 3 calls.
  - **Every concept's views:** the same set as Archi finds, within 3 calls plus the nesting depth.
  - **Every view:** equal to the view of the whole model, with exactly the concepts and views it refers to, in exactly the number of calls of ADR-0011.
  - **Two models:** both read the same and stay apart.
  - **The search:**
    - names, with and without match case, with the folder paths of every match;
    - concept types and views without text;
    - on a model built for the criteria: documentation, property values, property keys with Archi's rule that the first property with a chosen key decides, a type filter combined with text, and matching folders;
    - an empty or invalid search fails.
  - **Errors:** `ModelNotFound` on every read for a missing or invalid model, the missing folder, concept, and view, and `StorageUnavailable`.

## Archi sources

The read layer rebuilds behaviour (strategy rebuild, `archi-analysis.md` §10); no code is ported:

- `views/tree/TreeModelViewer`;
- `views/tree/search/SearchFilter`, including `shouldShowObjectWithProperty`, where the first property with a chosen key decides, and folders that match themselves (`isElementVisible`);
- `ArchimateModelUtils.getAllRelationshipsForConcept`;
- `DiagramModelUtils.findReferencedDiagramsForArchimateConcept`.

## Deviations from Archi

- **No regular expressions in the search** (ADR-0011).
- **The order of "Model Relations" and "Used in Views":** by text or label, where Archi takes the order of a hash set.
- **Canvas views:** they belong to an Archi plug-in outside `archimate.ecore`, which the RDF mapping does not store. The reader does not look for them.

## Validation

- `pnpm check`: exit 0 (664 unit and contract tests, plus the performance budgets).
- **Smoke tests:** not affected, because no route uses the read layer yet. Workset 7 adds the read smoke.
- **Preview:** no update needed, because no route changes. The client change (call recording) only counts.
- HealthyData commit for reference: `main` `a896b3c`; no stack test in this workset.

## Limitations and follow-up

- **The schema of the view:** the view is the in-memory model of `core` with a loose schema in OpenAPI. A schema generated from the metamodel would make it a typed contract for the web client; that belongs to the web iterations (7).
- **Size of the module:** the read layer is one module of some 1,000 lines. It can be split per read model once the routes exist.
