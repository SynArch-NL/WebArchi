# Commit summary: iteration 1, analysis of Archi and development plan

## Scope

A detailed development plan for WebArchi, based on an analysis of the Archi source code. Principle: Archi is the functional reference. Per feature it was assessed whether the code (data, algorithm, or behaviour) is adopted or whether WebArchi deliberately implements it differently. No code was changed.

## How the analysis was done

Studied in the submodule `archi-master/` (upstream `fbfa447`):

- **Size per plug-in:** 23 plug-ins, ±155,000 non-blank lines of Java.
- **Functional surface:** the contributions in all `plugin.xml` files (views, editors, commands, preference pages, properties tabs, extension points). In addition, the class inventory per package of the editor and the model, the 96 help topics, and the 110 hint pages.
- **The domain model from `archimate.ecore`:** classes, attributes, references, and defaults, the feature keys, and the enumerations (access type, text position and alignment, the line and arrow bitmask).
- **Core algorithms, read in the source:**
  - `RelationshipsMatrix` and `ArchimateModelUtils` (relationship rules including junctions);
  - `ViewpointManager`/`Viewpoint`;
  - `DiagramModelUtils` (bounds, the bendpoint formula, hidden nested connections);
  - `ui/textrender` (the label expression grammar);
  - `CopySnapshot` (paste semantics), `GenerateViewCommand`, `DeleteCommandHandler`;
  - `ModelChecker` and the compatibility rules;
  - `UUIDFactory` and `ArchiveManager`.
- **Exchange formats:** `.archimate` serialisation, the archive, the exchange format, CSV, templates, and the HTML report.
- **Tests and test data** per test plug-in, as a source of test cases.
- **The Archi command line** as a possible test oracle.
- **Licences:** Archi (MIT), draw2d/GEF (EPL-2.0, external dependency), and the Open Group XSDs.

## Main changes

- **`docs/archi-analysis.md` (new):**
  - Archi's architecture and its translation to WebArchi;
  - the domain model and the defaults;
  - core algorithms with a verdict;
  - file formats;
  - the UI inventory;
  - Archi's tests;
  - Archi as a test oracle;
  - licences and provenance;
  - the adoption strategy per part (generate, port, rebuild, improve, defer, drop), linked to iterations.
- **`docs/development-plan.md` (new):**
  - principles;
  - four milestones: Viewer after iteration 8, Editor MVP after 14, Archi parity after 19, Collaboration after 22;
  - a dependency diagram;
  - iterations 2 to 22, each with goal, contents, Archi sources, acceptance, tests, dependencies, and size;
  - decision points for all open decisions;
  - the design direction for the domain model in RDF;
  - test strategy, way of working per iteration, risks, and what is out of scope.
- **`docs/development-agreements.md`:**
  - §13 now refers to the development plan instead of its own outdated iteration list;
  - §12 refers to the decision points in the plan;
  - the number of relationship rules is corrected to the actual 11,569 allowed combinations.
- **`AGENTS.md`:**
  - working rule that Archi is the functional reference and that an adoption strategy is chosen deliberately per feature;
  - prohibition on copying or translating EPL code (draw2d/GEF);
  - references to the plan and the analysis.
- **`README.md`:** status updated to iteration 1, a roadmap based on the milestones, and the new documents in the documentation overview.

(The documents were written in Dutch in this workset and translated to English in a later workset of the same iteration, see `commit-summary-iteration01-english-documentation.md`. The file names above are the current English names.)

## Affected Archi sources

Only studied, nothing ported. The main sources are listed per topic in `docs/archi-analysis.md`.

## Validation

- `git diff --check`: no whitespace errors.
- `pnpm check` (typecheck, lint, formatting, depcruise, test): the first run had one timeout in `apps/app-api/test/health.test.ts` while the machine was under heavy load. Two repeats were fully green (34/34). This workset touches no code; the cause in the test setup was fixed in a separate workset (`commit-summary-iteration01-health-test-cold-start.md`).
- The numbers in the documents were counted directly from the source:
  - lines per plug-in;
  - 61 element types and 11 relationship types;
  - 62 source concepts, 3,844 source/target combinations, and 11,569 allowed relationships;
  - 25 viewpoints;
  - 104 figure classes;
  - 110 hint pages.
- **Smoke tests:** not affected; this is a documentation change without behavioural impact. **Preview:** no update needed, because app-api, web, contracts, and data are unchanged.

## Limitations and follow-up

- The plan is a proposal. Decisions D (relationship rules as data plus enforcement in the app-api) and NS (RDF namespaces) are taken at the start of iteration 2.
- The kitchen sink reference model (iteration 3) requires an Archi 5.x desktop installation (decision R). The same applies to the reference output through the Archi command line (iterations 8 and 17).
- The size per iteration is expressed in worksets, not in time. After iteration 2 the estimate can be calibrated.
- The licence terms of the Open Group XSDs must be checked before redistribution (iteration 17).
