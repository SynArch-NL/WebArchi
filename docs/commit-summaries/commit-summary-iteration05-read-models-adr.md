# Commit summary: iteration 5, ADR-0011 on read models over HealthyData

## Scope

Workset 2 of iteration 5: [ADR-0011](../adr/0011-read-models-over-healthydata.md) fixes how the app-api reads a stored model for a client. It builds on the findings of the refinement (`commit-summary-iteration05-refinement.md`). This workset changes documentation only.

## Main changes

- **`docs/adr/0011-read-models-over-healthydata.md` (new):**
  - **The routes** sit under `/api/models/:modelId`, because Archi IDs are unique only within a model: the model, the tree (the top level, and one folder at a time), a concept with its relations and the views that use it, a view, and the search. Each route has a bound on its HealthyData calls.
  - **A query plan per route**, with targeted subject searches that run in parallel where they are independent. Sets of resources are read through `mdl:archiId` with the literal datatype `xsd:string`. There is no cache in the app-api: other writers exist, and the measured costs do not call for one. A read across several calls is not a snapshot; the first mutation contract adds a check on the model's last change.
  - **The labels and order of the model tree** are Archi's:
    - folders first, and top-level folders in model order;
    - the rest by label with a collator;
    - default names for unnamed resources;
    - "name (source - target)" for relationships;
    - a flag for concepts that no view uses.
  - **The search criteria** are Archi's `SearchFilter` without regular expressions. That is a deviation: a regular expression from a request cannot be interrupted in JavaScript.
  - **The error reasons** of the read routes.
  - **`Server-Timing`** with the number and duration of the HealthyData calls.
  - **The dataset fingerprint of the read smoke:** the count, the highest ID, and a hash of all triple IDs, paged through `GET /triples`.
  - **The alternatives weighed:**
    - a whole-model read, which stays the oracle of the tests;
    - a cache;
    - an `mdl:view` reference on diagram components;
    - a generic count in HealthyData.
- `docs/adr/README.md`: ADR-0011 in the index.
- `docs/todo.md`: workset 2 is done, and workset 3 is next.

## Archi sources

The ADR rebuilds the behaviour of these Archi sources (strategy rebuild, `archi-analysis.md` §10); no code is ported:

- `views/tree/TreeModelViewer` (the comparator, the label provider, and the italic font of unused concepts);
- `ArchiLabelProvider.getLabel` and `getLabelNormalised`;
- the default names in the UI providers' `messages.properties`, for example `AssignmentRelationshipUIProvider_0=Assignment relation`;
- `views/tree/search/SearchFilter`;
- `ArchimateModelUtils.getAllRelationshipsForConcept`;
- `DiagramModelUtils.findReferencedDiagramsForArchimateConcept`;
- `PreferenceInitializer`: alphanumeric tree sorting is off by default.

## Deviations from Archi

- **No regular expressions in the search,** for the reason above.
- **The order of "Model Relations" and "Used in Views":** Archi takes them from a hash set, in no fixed order. WebArchi sorts them by label.

## Validation

- `pnpm format:check` and `git diff --check`: passed. Documentation only, so no tests were run.
- **Smoke tests:** not affected. **Preview:** no update needed.
- The default names quoted in the ADR ("Business Actor", "Assignment relation", "View") were checked against Archi's `messages.properties`.

## Follow-up

The workset of the generated HealthyData client (3) and the read decoding (4) come next. The bounds of the route table are tested in workset 5 and measured in workset 8.
