# Commit summary: iteration 5, refinement

## Scope

Workset 1 of iteration 5 (read models and model library), on the branch `iteration05` from `main` at `fca3dea`, which the user asked for on 2026-10-10. The iteration is refined into nine worksets, based on:

- HealthyData `main` (`a896b3c`);
- the RDF mapping of ADR-0007;
- the Archi sources that the plan names.

This workset changes documentation only.

## Sources studied

- `docs/development-plan.md` (iteration 5) and the development agreements:
  - §2: read models make a bounded and measured number of HealthyData calls;
  - §5: the generated HealthyData client;
  - §9: reading writes nothing, and the performance budgets.
- `docs/technology-choices.md` (`openapi-typescript` and `openapi-fetch`), `docs/archi-analysis.md` §6 and §10, and ADR-0007 and ADR-0009.
- HealthyData `main`:
  - the routes;
  - the OpenAPI document at `/docs/openapi.json`;
  - the subject search (`POST /triples/subjects/search`): patterns with a set of objects each, at most 100 subjects per page.
- **Archi sources:**
  - `views/tree/TreeModelViewer` (order, labels, unused concepts);
  - `views/tree/search/SearchFilter`;
  - `ArchiLabelProvider.getLabel`;
  - `ArchimateModelUtils.getAllRelationshipsForConcept`;
  - `DiagramModelUtils.findReferencedDiagramsForArchimateConcept`;
  - `propertysections/UsedInRelationshipsSection` and `UsedInViewsSection`;
  - the tree preferences in `PreferenceInitializer`.
- **A probe of targeted reads** against the smoke stack with the demo model. It is a scratch script and not committed.

## Findings

- **Routes under the model.** Archi IDs are unique only within a model. Archisurance uses short IDs such as `11f5304f`, and the smoke stack holds it twice (the demo model and an import). The plan's `/api/concepts/:id` and `/api/views/:id` are therefore ambiguous, and the routes move under `/api/models/:modelId`.
- **Targeted queries** are possible for every route. The relevant parts of the mapping:
  - `mdl:container` for folder and view contents;
  - `am:source` and `am:target` for relations;
  - `mdl:archimateElement` and `mdl:archimateRelationship` for "used in views";
  - `mdl:archiId` with `mdl:model` for a set of resources. A literal object needs an explicit `xsd:string` datatype, because HealthyData reads `"2"` as an integer.

  Measured:
  - 7–60 ms per call;
  - the contents of all 26 folders of Archisurance: 4 calls, 0.12 s;
  - a view's content: 3 calls, 25 ms;
  - a concept's relations: 2 calls, about 20 ms;
  - the whole model: 9 calls, 0.17 s.
- **HealthyData has no read of a set of subjects, no text search, and no count.**
  - A set of subjects is read through `mdl:archiId`.
  - The search filters names and documentation in the app-api.
  - Whether a subfolder has contents takes one call per subfolder.
  - The dataset fingerprint of the read smoke has to come from the generic API. ADR-0011 chooses how.
- **The HealthyData OpenAPI** is 3.0, with Dutch descriptions. The generated client leaves them out, because repository content is in English.
- **Archi's tree, search, and analysis behaviour** is recorded in the plan, and ADR-0011 turns it into contracts:
  - folders first, top-level folders in model order, the rest sorted by label;
  - default names for unnamed concepts;
  - "name (source - target)" for relationships;
  - italics for concepts that no view uses;
  - the search criteria;
  - the sets behind "Model Relations" and "Used in Views".
- **Out of scope:**
  - the predicates of the last change (ADR-0009) stay with the first mutation contract (iteration 9);
  - the "large model" of the acceptance is the largest generated model within the capacity budget (197,051 triples).

## Worksets

1. this refinement;
2. ADR-0011, read models over HealthyData;
3. the generated HealthyData client and the contract check;
4. read decoding in `model-rdf`, and the tree labels and order in `core`;
5. the app-api read layer with counted calls and `Server-Timing`;
6. the routes and contracts under `/api/models/:modelId`;
7. the read smoke with a dataset fingerprint;
8. the measurements and budgets;
9. the close.

## Main changes

- `docs/todo.md`:
  - iteration 5 with its worksets and the next step;
  - iteration 4 and its follow-up are condensed to their pull requests.
- `docs/development-plan.md`:
  - the refinement of iteration 5;
  - the capacity budget of 200,000 triples in what iteration 5 inherits.

## Validation

- `pnpm format:check` and `git diff --check`: passed. Documentation only, so no tests were run.
- **Smoke tests:** not affected. **Preview:** no update needed.
