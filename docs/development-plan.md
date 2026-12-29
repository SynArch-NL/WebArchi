# WebArchi development plan

Status: the plan in use since 2026-10-06 (iteration 1). It is updated at the end of every iteration, and with every decision taken (§5). Where each iteration stands is in its [milestone](https://github.com/SynArch-NL/WebArchi/milestones) on GitHub, which the roadmap in the [README](../README.md#roadmap) links; the iterations done before the milestones existed are 0 to 17, 20, and 20c.

This plan describes how WebArchi grows from its technical foundation (iteration 0) into a web version of Archi with central storage in HealthyData. It builds on:

- [archi-analysis.md](archi-analysis.md): what Archi does, how, and the adoption strategy per part (generate, port, rebuild, improve, defer, drop);
- [development-agreements.md](development-agreements.md): architecture, way of working, testing, and environments;
- [technology-choices.md](technology-choices.md): language and tools.

The current state of work is tracked in [GitHub issues](https://github.com/SynArch-NL/WebArchi/issues), with a milestone per iteration or plan.

## 1. Principles of the plan

1. **Archi is the functional reference, not the technical template.** For every feature we look at the Archi code: what does it do, why, and which edge cases are handled. Then we deliberately choose between generating, porting, rebuilding, or improving (archi-analysis §0). We only port pure, well-testable logic: relationship rules, label expressions, geometry, import compatibility, and validation checks.
2. **Compatibility first.** Every model that Archi 5.x can open, WebArchi must be able to import and export again unchanged. From iteration 3 this is guarded by round-trip tests, and after that it is a regression requirement for every iteration.
3. **Data-first.** Every feature follows the order semantics → app-api contract → tests → GUI slice (development agreements §4).
4. **Valuable intermediate results.** The plan first delivers a *viewer* (view and share Archi models in the browser), then an *editor*, then *parity* with Archi, and finally *collaboration*.
5. **Spikes before commitment.** The most uncertain choices (storage granularity, diagram engine) were decided early with measurements (iterations 4 and 6), before much code depended on them.

## 2. Milestones

| Milestone | After iteration | What a user can do |
| --- | --- | --- |
| **M1: Viewer** | 8 | Import an `.archimate` model, browse the model tree and properties, view all views faithfully in ArchiMate notation, export views as SVG/PNG, and export the model unchanged back to `.archimate` |
| **M2: Editor MVP** | 14 | Fully edit models and views in the browser: elements, relationships according to the rules, formatting, label expressions, copy/paste, and undo/redo. Concurrent changes are detected as conflicts. |
| **M3: Archi parity** | 19 | Specializations, validator, Open Group Exchange Format, CSV, model import, templates, and visualiser. Sketch and Canvas after an explicit decision. |
| **M4: Collaboration and production** | 22 | Users and permissions, concurrent work with history, performance with large models, accessibility and multiple languages, production hosting |

## 3. Overview of iterations

```mermaid
flowchart LR
  i2["2 Semantic foundation<br/>and rules"] --> i3["3 .archimate I/O<br/>and reference models"]
  i3 --> i4["4 RDF mapping and<br/>storage spike (A, B, E)"]
  i4 --> i5["5 Read models and<br/>model library"]
  i3 --> i6["6 Diagram engine spike<br/>and notation (C)"]
  i5 --> i7["7 Workbench, model tree,<br/>properties"]
  i6 --> i8["8 Complete view<br/>rendering"]
  i7 --> i8
  i8 --> M1(("M1 Viewer"))
  i5 --> i9["9 Model edits API"]
  i9 --> i10["10 Editing in tree<br/>and properties"]
  M1 --> i11["11 Diagram editing"]
  i10 --> i11
  i11 --> i12["12 Connections<br/>and ARM"]
  i12 --> i13["13 Formatting and<br/>presentation"]
  i13 --> i14["14 Copy, paste,<br/>generate, find"]
  i14 --> M2(("M2 Editor MVP"))
  M2 --> i15["15 Specializations<br/>and images"]
  M2 --> i16["16 Validator"]
  M2 --> i17["17 Exchange"]
  M2 --> i18["18 Visualiser<br/>and sharing"]
  i15 --> i19["19 Sketch and Canvas<br/>(decision)"]
  i16 --> M3(("M3 Parity"))
  i17 --> M3
  i18 --> M3
  i19 --> M3
  M2 --> i20["20 Users and permissions"]
  i20 --> i20b["20b Single sign-on"]
  i20 --> i20c["20c E-mail login<br/>and one-time codes"]
  i20 --> i21["21 Concurrent work<br/>and history"]
  M3 --> i21
  i21 --> i22["22 Production-ready"]
  i20b --> M4(("M4 Collaboration"))
  i20c --> M4
  i22 --> M4
  i20 --> i23["23 Touch shell"]
```

**Size per iteration**, in worksets (a workset = one commit with a commit summary):

| Size | Worksets |
| --- | --- |
| S | 1–3 |
| M | 4–8 |
| L | 9–15 |
| XL | more than 15; split up once the detailed design is in place |

Iterations on parallel branches of the diagram (for example 6 next to 4–5) can run at the same time if there is capacity.

## 4. Iterations

Every iteration below follows the same structure:

- **Goal**
- **Contents**
- **Archi sources** to study; the strategy per part is in archi-analysis §10
- **Acceptance**
- **Tests**
- **Depends on**
- **Size**

At the start of an iteration, the contents are refined into the issues of its milestone, one per pull request, or into one issue with its slices as acceptance criteria. For screens, this follows the GUI slice protocol (development agreements §11).

### Phase A: Foundation

#### Iteration 2: Semantic foundation and ArchiMate rules

- **Goal:** the ArchiMate metamodel, the relationship rules, and the viewpoints as data and as isomorphic TypeScript code, generated from Archi.
- **Contents:**
  - **Generator** (`scripts/`) that derives from the Archi source files:
    - the concept types and their grouping into layers and categories, with the order from `ArchimateModelUtils.get*Classes()`;
    - the attributes per class (source: `archimate.ecore`);
    - the relationship matrix and the viewpoints (sources: `relationships.xml`, `relationships-keys.xml`, `viewpoints.xml`).

    The output is twofold: generated TS tables in `packages/core`, and TTL assets in `packages/semantic-install`. A CI check verifies that the generated output is current.
  - **`packages/core`:**
    - ported: `isValidRelationship` and `isValidRelationshipStart` with the junction rules, `getValidRelationships`, `hasDirectRelationship`, `ViewpointManager.isAllowedConcept`, and the recursive check on connections;
    - Archi-style ID generation.
  - **RDF vocabulary:** namespaces and class structure (design in §6), with SHACL shapes for the structural rules: required fields, cardinality, datatypes, and allowed enumerations.
  - **Installation:** profiles `empty` and `demo` (`demo` only gets content in iteration 4), plus the capability check `SHACL Core 1.0`.
  - **Contract catalogue:** route `GET /api/metamodel` with concept types, relationship rules, and viewpoints, read from OneDB.
- **Archi sources:** `model/archimate.ecore`, `model/relationships.xml`, `model/relationships-keys.xml`, `model/viewpoints.xml`, `util/RelationshipsMatrix.java`, `util/ArchimateModelUtils.java`, `viewpoints/*.java`, `util/UUIDFactory.java`.
- **Acceptance:**
  - All 3,844 source/target combinations from `relationships.xml`, together 11,569 allowed relationships, can be queried through `core` and equal the source.
  - The junction cases from `ArchimateModelUtilsTests` pass.
  - All 25 viewpoints, with their collections, equal the source.
  - `pnpm stack:test:up` installs the `empty` profile, after which `POST /validation/dataset` conforms.
  - A smoke test checks `GET /api/metamodel`.
- **Tests:**
  - unit: table-driven tests against the XML sources and the translated Archi test cases;
  - property-based: every valid relationship from the matrix is accepted, every invalid type is rejected;
  - smoke: installation and metamodel route.
- **Depends on:** iteration 0.
- **Size:** M.
- **Decisions:** D is decided ([ADR-0003](adr/0003-relationship-rules-as-data.md)). NS was decided after the ontology research in the first workset ([ADR-0005](adr/0005-rdf-namespaces.md)).
- **Result (done 2026-10-07, seven worksets, commit summaries `commit-summary-iteration02-*.md`):**
  - Everything above was delivered. The generator also reads Archi's default concept names and the access and junction types, and renders Turtle next to the TypeScript tables; the RDF design is recorded in [ADR-0006](adr/0006-metamodel-in-rdf.md).
  - The installed assets hold 16,368 triples, of which 15,375 are the 3,841 relationship rules. A fresh installation takes about 8 seconds, a repeated one 3 to 4 seconds without writes (after the review fixes; the rules are read without RDF metadata).
  - The app-api loads the installed metamodel in about 1 second after start, in the background; `GET /api/metamodel` serves it from the cache and answers `503` until then.
  - **Deviations from the plan:**
    - the CI generator check came with the generator (workset 2) instead of workset 6;
    - `mdl:` holds only `mdl:Model`, `mdl:model`, and `mdl:archiId`; the rest of the tool vocabulary follows the model mapping of iteration 4;
    - the installation runs as a one-off service in both stacks, before the app-api, and replaces stale asset triples of older versions with the stack's mutation token;
    - Node runs the TypeScript sources of the app-api and the packages directly; the app-api no longer has a build step (technology-choices §7);
    - the HealthyData client is not generated yet: two small hand-written clients serve until the generated client of iteration 5;
    - the profile `demo` equals `empty` until iteration 4 adds the example model.

#### Iteration 3: `.archimate` import/export and reference models

- **Goal:** read and write Archi files without loss, completely independent of storage (pure and isomorphic, in `packages/archimate-io`).
- **Contents:**
  - **In-memory model types** in `core`: model, folder, concept, view, diagram object, connection, bendpoint, profile, property, and feature. Unknown features are kept generically. New objects get IDs from `createArchiId`.
  - **Driven by the generated metamodel** (iteration 2): `METAMODEL_CLASSES` gives the `xsi:type` names (`DiagramObject`, `Connection`, …), which features are XML elements or attributes, and the EMF defaults that Archi leaves out when it saves; `ACCESS_TYPES` and `JUNCTION_TYPES` give the stored values. Parser and serialiser use these tables instead of their own lists.
  - **Parser** for `.archimate`:
    - streaming XML (saxes, which runs in the browser and in Node, so `archimate-io` stays isomorphic);
    - `xsi:type` mapping;
    - `targetConnections`;
    - archive zip with `images/`.
  - **Compatibility and integrity on reading:**
    - port of the five compatibility rules (older model versions to 5.0.0);
    - port of the `ModelChecker`, whose report is returned with the import.
  - **Deterministic serialiser:** fixed attribute and element order, so diffs are stable.
  - **Canonical comparison** of two models, as semantic equality rather than XML text equality.
  - **Reference models (fixtures):**
    - the test models from `archi-master/tests` (Archisurance, `compatibility_test1..3`, `testmodel1`, `model_zipped`, `testCopySnapshot`, `testDeleteHandler`, `testFindReplace`);
    - a new "kitchen sink" model with specializations and images, all figure types, features, legends, groups, notes, view references, junctions, connections to connections, bendpoints, Manhattan routing, viewpoints, and label expressions. Made with the hybrid approach (decision R): written as an `.archimate` file, then opened, checked, and saved again by the user in Archi 5.x desktop; the file saved by Archi becomes the frozen fixture.
  - **Generated large model** for performance tests.
- **Archi sources:** `ArchimateResourceFactory`, `ArchimateXMLProcessor`, `ArchiveManager`, `model/compatibility/**`, `ModelChecker`, `ModelVersion`; tests `ArchiveManagerTests`, `ModelCompatibilityTests`, `ModelCheckerTests`, and the compatibility models.
- **Refinement (2026-10-07):** twelve worksets. Findings from the Archi sources that shape them:
  - Archi reads with EMF's extended metadata and `ConverterExtendedMetadata`, which maps legacy type names (`UsedByRelationship`, `AndJunction`, `InfrastructureService`, `DiagramModel`, …) and the legacy `relationship` attribute of connections; the parser does the same.
  - `ModelCompatibility` rejects a file for an unknown package or class, an unresolved reference, or an XML parse error, and accepts unknown attributes (they are dropped). WebArchi follows that and reports the dropped attributes as warnings.
  - The five compatibility handlers run in the order of Archi's `plugin.xml`: `FixDefaultSizesHandler` (before 3.0.0), `Archimate2To3Handler` (before 4.0.0), `DefaultTextAlignmentHandler` (before 4.4.0), `OutlineOpacityHandler` (4.0.1 and 4.4.0), `Archimate32Handler` (before 5.0.0). `ModelVersion` is `5.0.0`.
  - EMF writes the features of a class in the order of its supertypes and leaves unset values and defaults out; the generated `METAMODEL_CLASSES` holds that order, the defaults, and the XML names and kinds, so the serialiser needs no hand-written lists.
  - Canvas models use a separate package (`canvas.ecore`). Like Archi without the canvas plug-in, WebArchi rejects such files with a clear message until iteration 19.
- **Acceptance:**
  - For all reference models: import → export → import produces a canonically equal model.
  - Exporting an unchanged, current model produces XML that Archi opens without any message. This is checked once by hand in Archi desktop; afterwards the frozen output serves as the reference.
  - Older models are migrated with the same outcome as the Archi handlers.
- **Tests:**
  - unit;
  - round trip;
  - property-based: randomly generated models survive the round trip;
  - performance: import of the large model within a budget set in this iteration.
- **Depends on:** 2.
- **Size:** L.
- **Result (done 2026-10-08, twelve worksets, commit summaries `commit-summary-iteration03-*.md`):**
  - **Delivered:**
    - the model types in `core`;
    - `packages/archimate-io`:
      - the parser, with Archi's error classes and legacy names;
      - the archive format;
      - the five compatibility handlers;
      - the load sequence of `EditorModelManager` (`loadArchimateFile`);
      - the deterministic serialiser (`writeArchimateFile`);
    - in `core`: the model checker (`checkModel`), the canonical comparison (`compareModels`), and `@webarchi/core/testing` with fast-check arbitraries and the generated large model.
  - **Acceptance:**
    - All reference models give a canonically equal model through import, export, and import: the six readable test models of Archi, `compatibility_test1`, `model_zipped`, the kitchen sink, and seven fixtures saved by Archi. So do generated models, as XML with LF and CRLF and as archives.
    - Archi opens the exported XML without any message. The user opened the kitchen sink model in Archi 5.5 desktop, checked every view, and saved it; Archi wrote the same model and images. The test models of Archi and the fixtures are written byte for byte as Archi saved them.
    - Older models are migrated with the same outcome as Archi's handlers. A model of version 2.6.0 and one of version 4.4.0, migrated by the command line of Archi 5.5, give exactly WebArchi's output.
  - **Performance:** the generated large model (10,000 elements, 20,000 relationships, 400 views; 10.4 MB, about 63,000 objects) is imported in 0.7 s against a budget of 5 s. Writing takes 0.25 s (budget 3 s) and checking 0.1 s (budget 2 s); import and writing grow linearly up to 53 MB (development agreements §9).
  - **Method:** the command line of the locally installed Archi 5.5 served as a black box for the exact XML form, and its saved files are frozen fixtures.
  - **Findings in Archi that the refinement did not foresee:**
    - features without an XML kind (`bounds`, `metadata`) are written first;
    - Archi's Java code sets a different default than the ecore for the text position of connections;
    - the names of ArchiMate diagram objects and connections are their concepts' names and are not stored;
    - every identifiable object gets an ID from its constructor;
    - the model checker runs before saving, not on opening.
  - **Deviations from the plan:**
    - unknown features are left out with a warning, as Archi does, instead of being kept generically;
    - the model checker is in `core`, so that the app-api can use it, and runs at import as well as before export;
    - WebArchi writes LF line ends (CRLF on request) and always XML 1.0, leaves out characters that XML 1.0 forbids, writes only images in `images/` into an archive, and makes archives deterministic;
    - an `OrJunction` of an old model stays an or-junction.
  - **Iteration 4 inherits:**
    - `loadArchimateFile`, whose `modelCheck` lets the import refuse a broken model;
    - `writeArchimateFile` for the export;
    - `compareModels` for the round trip through OneDB;
    - the kitchen sink model and `buildLargeModel` for the measurements;
    - `DELEGATED_FEATURES`, which hold no data and need no triples.

#### Iteration 4: RDF mapping and storage spike (decisions A, B, and E)

- **Goal:** map the in-memory model to triples in OneDB and back without loss, and take the storage decisions based on measurements.
- **Contents:**
  - Mapping model ↔ triples according to §6:
    - IRIs with model scope;
    - ordered lists through an explicit order;
    - relationships as resources;
    - features generically;
    - no blank nodes.
  - **App-api import operation** `POST /api/models/import`:
    - parse → mapping → `POST /triples/batch` in chunks;
    - provenance;
    - the ModelChecker report as the result.
  - **Reading back:** build a model from OneDB and export it as `.archimate` (`GET /api/models/:id/export`).
  - **Measurements** with Archisurance, the kitchen sink model, and the large model:
    - number of triples;
    - import duration;
    - duration of one small mutation through `/triples/transaction` at increasing dataset sizes (0, 50k, 150k, and 250k triples);
    - behaviour at the SHACL limit.
  - **ADRs** based on the measurements:
    - A: diagram storage all as triples, or compact geometry;
    - B: current state with a provenance log;
    - E: several models per dataset.
  - Installation profile `demo` (Archisurance).
- **Refinement (2026-10-08):** twelve worksets. Findings from HealthyData `main` (`e4bbfa1`) and iteration 3 that shape them:
  - The limit of 250,000 stored triples covers the whole dataset, including the semantic assets (about 16,000). The large model of iteration 3 (about 63,000 objects) needs several hundred thousand triples, so it cannot be stored whole under the default limit. Its import measures the behaviour at the limit and must be refused with a clear reason.
  - HealthyData has no transaction across requests, and a request body is limited to 8 MiB by default (up to 64 MiB). For an atomic import, one model should be one write, so the WebArchi stacks raise the body limit. A model that does not fit is refused before writing.
  - `POST /triples/transaction` requires the mutation token; `POST /triples` and `POST /triples/batch` do not (closed since by HealthyData's authentication: every write needs a client credential, [ADR-0015](adr/0015-access-to-healthydata.md)).
  - Iteration 3 delivers what the mapping builds on: the generated metamodel tables drive it as they drive the parser and serialiser; `compareModels` judges the round trip; the kitchen sink, the reference models, and `buildLargeModel` are the measurement inputs; `DELEGATED_FEATURES` need no triples.
  - The kitchen sink and `model_zipped` contain images, so decision K has to be settled for this iteration.
- **Acceptance:**
  - The round trip `.archimate` → OneDB → `.archimate` is canonically equal for all reference models.
  - Measurements and decisions are recorded as ADRs, with concrete performance budgets (development agreements §9).
  - A smoke test performs the import, export, and round trip on `webarchi-smoke`.
- **Depends on:** 3.
- **Size:** L.
- **Risk:** if SHACL validation per mutation turns out too slow for interactive editing, this iteration works out alternatives:
  - more compact geometry storage;
  - more validation in the app-api and less in SHACL;
  - a generic proposal for HealthyData (only with approval).
- **Result (done 2026-10-09, twelve worksets plus 5a, commit summaries `commit-summary-iteration04-*.md`):**
  - **Delivered:**
    - [ADR-0007](adr/0007-rdf-mapping-of-models.md), the RDF mapping of models, and from the generator: the `mdl:` vocabulary, the shapes of model data, and the generated mapping table in `core`;
    - `packages/model-rdf`, isomorphic: `modelToTriples`, `triplesToModel`, the object kinds for reading without metadata, and the provenance predicates;
    - the app-api storage layer: atomic writes of one model through `POST /triples/batch`, reads without metadata, and HealthyData's reason codes mapped to its own;
    - the routes `POST /api/models/import`, `GET /api/models`, and `GET /api/models/:id/export`;
    - the installation profile `demo` with Archisurance under a fixed model ID;
    - `pnpm measure:storage` with its report [measurements/iteration04-storage.md](measurements/iteration04-storage.md);
    - [ADR-0008](adr/0008-diagram-storage.md), [ADR-0009](adr/0009-current-state-with-provenance.md), and [ADR-0010](adr/0010-models-per-dataset.md) for decisions A, B, and E, accepted by the user at the iteration close.
  - **Acceptance:**
    - Every reference model that Archi's model checker accepts makes the round trip `.archimate` → OneDB → `.archimate` canonically equal. That is eleven models in the smoke suite on top of Archisurance, the demo model, and the kitchen sink, with images byte for byte. The edge cases fixture is refused with the checker report, as Archi would refuse to save it.
    - The export of the kitchen sink imports again and exports to the same bytes.
    - The measurements and decisions are recorded in the report and in three ADRs, and the budgets in the development agreements §9 are calibrated. The ADRs await the user's acceptance.
    - The smoke suite (22 steps) performs the import, list, export, and round trips on `webarchi-smoke`, and CI runs it.
  - **Findings that the refinement did not foresee:**
    - Every write validates the whole dataset, and a small change validates it three times. The budget for an editor mutation (below 1 s) is not met at any size: 2.4 s next to the assets and one model, and 24.8 s at 147,000 triples.
    - The validation worker's heap of 512 MB limits a dataset in practice to about 160,000 triples, not 250,000.
    - Reads scale with the model: an export of Archisurance takes about 0.2 s at every size, and one of 138,545 triples 4.1 s.
    - rdf-validation 0.1.1, which shacl-engine uses, refuses `xsd:string` values with characters outside the Basic Multilingual Plane, so text shapes check only for a literal. This was reported upstream with the user's approval.
  - **HealthyData**, generic changes with the user's approval:
    - pull request #20 (`993c2da`): large values, and error codes in responses;
    - pull request #21 (`45f1402`): bulk writes and ID lists as array parameters, which removes the limit of 21,845 triples per batch.
  - **Deviations from the plan:**
    - decision K was revised by the user: SVG images are stored as text, other images as `xsd:hexBinary`;
    - an import is one atomic batch, not a write in chunks;
    - the model's provenance has no log, as ADR-0009 proposes;
    - the large model of iteration 3 is refused before writing (`ModelAboveCapacity`);
    - the level of 250,000 triples was not reached, because validation runs out of memory first;
    - of the alternatives of the risk paragraph:
      - more compact geometry storage was weighed and rejected (ADR-0008);
      - moving validation from SHACL to the app-api would make each validation cheaper, but every write would still validate the whole dataset and HealthyData's guarantee would weaken;
      - a generic proposal for HealthyData is open with the user.
  - **Iteration 5 inherits:**
    - stored models that are read through `mdl:model` without metadata, cheaply at any dataset size;
    - the demo model `demo-archisurance` on the smoke stack;
    - follow-up work: the predicates of the last change (ADR-0009). The follow-up of iteration 4 (2026-10-09) delivered:
      - the capacity check against the budget of ADR-0010;
      - install variants per stack;
      - in HealthyData, one validation per commit (#22) and incremental validation with its triple limit (#23, #24).

      Since then, a small change takes below 0.1 s per step at every dataset size. The user raised the capacity budget to 200,000 triples on 2026-10-09 (ADR-0010).

#### Iteration 5: Read models and model library

- **Goal:** application contracts that let a client browse a model efficiently.
- **Contents:**
  - **HealthyData client:** generated from the HealthyData OpenAPI, plus the contract check in CI against the current `main`.
  - **Routes:**

    | Route | Contents |
    | --- | --- |
    | `GET /api/models` | model library |
    | `GET /api/models/:id` | model properties, metadata, and profiles |
    | `GET /api/models/:id/tree` | folders and concepts; lazily per folder for large models |
    | `GET /api/concepts/:id` | properties, user properties, and specialization |
    | `GET /api/concepts/:id/relations` | the "Model Relations" analysis tab |
    | `GET /api/concepts/:id/views` | "Used in Views" |
    | `GET /api/views/:id` | the full view content in one response, suitable for rendering |
    | `GET /api/models/:id/search` | the model tree search filter |
  - **`Server-Timing`** and bounded HealthyData calls per read model.
- **Archi sources:** `views/tree/**` (structure and sorting), `views/tree/search/SearchFilter`, `propertysections/UsedIn*Section`, `ArchimateModelUtils.getAllRelationshipsForConcept`, `DiagramModelUtils.findReferencedDiagramsForArchimateConcept`.
- **Acceptance:**
  - All routes are in the OpenAPI.
  - The performance budgets from iteration 4 are met for Archisurance and the large model.
  - A database fingerprint before and after the read smoke proves that reading writes nothing.
- **Depends on:** 4.
- **Size:** M.
- **Refinement (2026-10-10):** nine worksets. Findings from HealthyData `main` (`a896b3c`), the RDF mapping of ADR-0007, and the Archi sources:
  - **Routes under the model.** Archi IDs are unique only within a model, and the smoke stack already holds Archisurance twice (the demo model and an import). A concept or view is therefore addressed as `/api/models/:modelId/concepts/:conceptId` and `/api/models/:modelId/views/:viewId`, not `/api/concepts/:id` and `/api/views/:id` as in the table above. ADR-0011 fixes the routes.
  - **Targeted queries.** The mapping lets each read model query what it shows, with `POST /triples/subjects/search` and a set of objects per pattern:
    - `mdl:container` gives the contents of a folder, and a view's content level by level;
    - `am:source` and `am:target` give the relations;
    - `mdl:archimateElement` and `mdl:archimateRelationship` give "used in views";
    - `mdl:archiId` together with `mdl:model` gives a set of resources by ID. A literal object needs an explicit `xsd:string` datatype, because HealthyData reads `"2"` as an integer.
  - **Cost of the queries**, measured on the smoke stack with the demo model:
    - 7–60 ms per call;
    - all contents of the 26 folders: 4 calls, 0.12 s;
    - a view's content: 3 calls, 25 ms;
    - the relations of a concept: 2 calls, about 20 ms;
    - the whole model, as the export reads it: 9 calls, 0.17 s.
  - **What HealthyData lacks:** a read of a set of subjects, text search, and a count. A set of subjects is read through `mdl:archiId`. The search reads the names of the model's resources and filters in the app-api. Whether a subfolder has contents takes one call of one result per subfolder.
  - **The HealthyData client:** HealthyData publishes OpenAPI 3.0 at `/docs/openapi.json`, with Dutch descriptions. The generated types leave the descriptions out, because repository content is in English.
  - **Archi's behaviour** (strategy rebuild, `archi-analysis.md` §10):
    - **The model tree** (`TreeModelViewer`):
      - folders before other items;
      - top-level folders in model order;
      - user folders and other items by label, with a collator (alphanumeric sorting is off by default);
      - the label is the name, or the default name of the class;
      - a relationship is shown as "name (source - target)";
      - a concept that no view references is shown in italics.
    - **The search filter** (`SearchFilter`):
      - text in the name, the documentation (the purpose of a model), and property values, optionally only for chosen property keys;
      - filters on concept types, specializations, and views;
      - match case and regular expressions;
      - "show all folders".
    - **The analysis tabs:**
      - "Model Relations" is the set of relationships with the concept as source or target (`ArchimateModelUtils.getAllRelationshipsForConcept`);
      - "Used in Views" is the set of views with a component that references it (`DiagramModelUtils.findReferencedDiagramsForArchimateConcept`).
  - **Elsewhere:**
    - the predicates of the last change (ADR-0009) stay with the first mutation contract (iteration 9);
    - the "large model" of the acceptance is the largest generated model that the capacity budget admits (197,051 triples), because the large model of iteration 3 cannot be stored.
- **Result (done 2026-10-10, nine worksets, commit summaries `commit-summary-iteration05-*.md`):**
  - **Delivered:**
    - [ADR-0011](adr/0011-read-models-over-healthydata.md), read models over HealthyData: routes under the model, a bounded query plan per route without a cache, and the model tree as Archi orders and labels it;
    - `packages/healthydata-client`: typed calls through `openapi-fetch`, on types generated from a snapshot of HealthyData's OpenAPI without its Dutch prose. The app-api and the semantic installation call HealthyData through it, and a smoke step fails when HealthyData `main` changes the contract;
    - `triplesToObjects` in `model-rdf`, which reads part of a stored model, and the tree labels and order in `core`, with Archi's default names of folders and views generated;
    - the read layer of the app-api and eight routes: the model, the tree and one folder, a concept with its relations and the views that use it, a view, and the search. Every request reports its HealthyData calls in `Server-Timing`;
    - the read smoke with a dataset fingerprint, and `pnpm measure:reads` with its report [measurements/iteration05-reads.md](measurements/iteration05-reads.md).
  - **Acceptance:**
    - All read routes are in the OpenAPI; a smoke step checks them.
    - **The budgets of iteration 4 hold** for Archisurance and the largest model within the capacity budget (197,051 triples):
      - every read stays below the hard limit of 10 s;
      - a view opens in at most 0.3 s, against a budget of 2 s;
      - the export of Archisurance takes about 0.2 s.

      New budgets for the read models are calibrated in the development agreements §9.
    - A dataset fingerprint before and after the read smoke, over all triple IDs, proves that reading writes nothing.
  - **Findings that the refinement did not foresee:**
    - HealthyData pages a subject search one page at a time, so a search over thousands of subjects is a long chain of calls. The first measurement found the search on the large model at 21 s. Large sets of objects are now searched in parallel chunks of 200, which brings it to about 4 s.
    - A folder in Archi has properties of its own, which the first version of the tree showed as nodes. The read smoke on the kitchen sink found it.
    - HealthyData's OpenAPI leaves three responses without a schema (the validation capabilities, the triple transaction, and the dataset audit). Their types are written by hand.
  - **Deviations from the plan:**
    - the routes are under `/api/models/:modelId`, because Archi IDs are unique only within a model;
    - the search has no regular expressions, because a pattern from a request cannot be interrupted in JavaScript;
    - canvas views are not stored, so the read models do not look for them;
    - the view is answered as the in-memory model of `core`, with a loose schema in OpenAPI.
  - **Iteration 6 inherits:**
    - `GET /api/models/:modelId/views/:viewId`: every view in one response, with its components, bounds, bendpoints, and the concepts it shows, for the diagram engine spike;
    - the model tree and the search for the reading GUI of iteration 7;
    - follow-up work:
      - a schema of the view generated from the metamodel, for a typed web client;
      - a faster search for large models (an index of names, or a text search in HealthyData with the user's approval);
      - response schemas for the three untyped HealthyData routes (a HealthyData change, with the user's approval).

### Phase B: Reading in the browser (milestone M1)

#### Iteration 6: Diagram engine spike and notation foundation (decision C)

- **Goal:** choose the diagram engine based on a working prototype, and set the notation architecture.
- **Contents:**
  - Two prototypes, an **own SVG engine** and **JointJS core** (technology choices §3), each rendering three Archisurance views. They implement two interactions: moving a nested element together with its connections, and drawing a relationship to a relationship.
  - **`packages/notation`:** geometry as pure functions (bounds + style → SVG) for a first set of figures: rectangle, rounded rectangle, process, service, junction, group, and note. Plus the port of the bendpoint formula and of `OrthogonalAnchor`/`LineConnectionAnchor`.
  - **ADR C** with the measured results: fidelity, performance with 500 objects, complexity, and licence.
- **Archi sources:** `diagram/figures/**` (delegates), `diagram/editparts/OrthogonalAnchor`, `LineConnectionAnchor`, `DiagramModelUtils` (archi-analysis §4.3), `AbstractDiagramModelObjectFigure`.
- **Acceptance:**
  - The ADR has been taken.
  - The chosen engine renders the three views geometrically equal to the bounds and bendpoints in the model, with a tolerance of 1 px.
- **Depends on:** 3 (in-memory model); can run in parallel with 4–5.
- **Size:** M.
- **Refinement (2026-10-10):** nine worksets. What shapes them:
  - **Archi's geometry is MIT and is ported:**
    - `DiagramModelUtils` (absolute bounds, the bendpoint formula with Java's integer arithmetic, archi-analysis §4.3), with its tests in `DiagramModelUtilsTests`;
    - `OrthogonalAnchor` and `LineConnectionAnchor`;
    - the figure delegates of `diagram/figures/**`.
  - **draw2d is EPL-2.0 and is rebuilt from its behaviour,** with no code copied: the chopbox anchor, `RelativeBendpoint`, and the routers (archi-analysis §4.13 and §9). Whether draw2d draws bendpoints exactly as `DiagramModelUtils` computes them can be checked against SVG exports from Archi. The user is asked for three of them; without them, the spike checks against the model.
  - **The three views of the spike:**
    - Layered View (37 objects nested 3 deep, with groups, processes, and services);
    - Business Function View (18 bendpoints);
    - Actor Cooperation view (nesting and 13 bendpoints).

    Archisurance has no junctions, notes, or relationships to relationships. The kitchen sink covers those in the tests, and the second interaction draws a relationship to a relationship.
  - **The source of a view:** iteration 5 delivers every view in one response (`GET /api/models/:modelId/views/:viewId`). An engine-neutral scene (absolute bounds, figures, connection routes) sits between that view and both prototypes, so that both render the same geometry and the 1 px check applies to both.
  - **Where the prototypes live:**
    - the own engine in a package of its own, which stays if it is chosen;
    - JointJS core in the web app's spike page, which goes if it is not.

    The interactions change a local copy of the view only. Storing them is the editing iterations' work, with app-api contracts (development agreements §11, GUI slices).
  - **Decision C is the user's:** ADR-0012 is proposed with the measurements, and the user decides.
- **Result (done 2026-10-10, nine worksets, commit summaries `commit-summary-iteration06-*.md`):**
  - **Delivered:**
    - `packages/notation` (isomorphic), the engine-neutral base of every view:
      - Archi's geometry and anchors, with Java's integer and single-precision arithmetic;
      - the figures of the three views and of groups, notes, and junctions, other element types as marked placeholders;
      - connection decorations per relationship type;
      - the scene of a view: absolute bounds, routes, and hidden nested connections;
    - the view read model gives every concept the access type, direction, or junction type its figure needs;
    - prototype A, the own SVG engine `packages/diagram`, and prototype B, JointJS core, on the spike page of the web app, both with the two interactions on a shared local copy of the view;
    - `pnpm measure:engines` with its report [measurements/iteration06-engines.md](measurements/iteration06-engines.md), and [ADR-0012](adr/0012-diagram-engine.md) proposing the own engine.
  - **Acceptance:**
    - The three views of the spike match the model within 1 px in the scene: every object at its absolute bounds, every bendpoint where `DiagramModelUtils` puts it, every connection end on the border of its figure.
    - Both engines draw that scene with a largest deviation of 0 px, in a real browser, also for 500 objects after dragging.
    - **Decision C is taken:** the user accepted ADR-0012, the own SVG engine on the notation package (2026-10-10).
  - **Findings that the refinement did not foresee:**
    - Java multiplies an `int` by a `float` in single precision, which changes Archi's darker and derived colours by one step; `Math.fround` reproduces it.
    - Archi hides every relationship between an object and the object nested in it by default, which matters for nested views such as the Layered View.
    - With one test worker per processor, the unit tests took three times as long and heavy tests timed out; they now run on half the processors.
    - Asynchronous rendering (JointJS) does nothing in a browser tab that is not painted, so the engines are measured in headless Chromium.
  - **Deviations from the plan:**
    - the spike page started in workset 5 instead of 7, as the own engine needed a page to run in;
    - the figures cover the element types of the three views, not every type, which iteration 8 completes;
    - the reference exports of Archi were not available, so the 1 px check is against the model and `DiagramModelUtils`, not against Archi's pixels.
  - **Iteration 7 inherits:**
    - the removal of JointJS from the web app (ADR-0012), and the own engine and the notation for showing views in the workbench;
    - the comparison with Archi's pixels once the reference exports exist;
    - the relationships of the concepts involved, for the junction rules when drawing relationships.

#### Iteration 7: Workbench, model tree, and properties (read-only)

- **Goal:** the familiar Archi workbench in the browser, read-only at first.
- **Contents:**
  - **Shell:** dockable panels (model tree, editor area with tabs, properties, outline, hints) and a model library as the start screen.
  - **Model tree:**
    - fixed folders and subfolders, with icons per concept type;
    - virtualisation;
    - search filter on name, documentation, property, and specialization;
    - viewpoint filter.
  - **Properties panel** with the Main, Properties, and Analysis tabs:
    - Markdown rendering of documentation;
    - "Used in Views" and "Model Relations" clickable.
  - **Hints panel:** generated from Archi's 110 hint pages (MIT, with attribution).
  - **Import and export** in the UI: upload and download `.archimate`.
  - **UI language:** decision G (proposal: English with an i18n structure).
- **Archi sources:** `views/tree/**`, `propertysections/{ArchimateConceptSection,UserPropertiesSection,UsedIn*}`, `com.archimatetool.help/hints/*`, `ui/ArchiLabelProvider`.
- **Acceptance:**
  - GUI slices according to the protocol.
  - Tree and properties show Archisurance completely.
  - Search results equal Archi's for the same searches.
  - Visual check and Playwright tests on desktop.
- **Depends on:** 5.
- **Size:** L.
- **Refinement (2026-10-10):** eleven worksets. What shapes them:
  - **The contracts mostly exist.**
    - The read models of iteration 5 already give: the model library, the model with its properties and specializations, the tree and its folders, a concept with its relations and views, a view whole, and the search.
    - The import and export of iteration 4 complete the model library.
    - Still missing:
      - the documentation and properties of a folder, for the properties panel;
      - the types of a relationship's ends in the tree, for the viewpoint filter;
      - a limit with a count on the search, left open by iteration 5;
      - a web client typed by the app-api's OpenAPI, which the mock/fixture step of the GUI slices also needs.
  - **The Archi sources:**
    - the model tree: `views/tree/TreeModelViewer`, its search filter `views/tree/search/SearchFilter` and `SearchWidget`, and the viewpoint filter `TreeViewpointFilterProvider`. The filter is on by default (`VIEWPOINTS_FILTER_MODEL_TREE`). It greys a concept that the viewpoint of the active view does not allow, and a relationship whose ends it does not allow;
    - labels and icons: `ui/ArchiLabelProvider`, `ui/IArchiImages`, and the `ui/factory/**/*UIProvider` classes. The icons are Archi's PNG images of 16 px with @2x variants (MIT), which a generator in `scripts/` copies for the web app;
    - the properties: `propertysections/` (`AbstractNameDocumentationSection`, `UserPropertiesSection`, `SpecializationSection`, `ViewpointSection`, `UsedInViewsSection`, `UsedInRelationshipsSection`) and the property tabs of the editor's `plugin.xml`;
    - the hints: `com.archimatetool.help`, 109 hint registrations in its `plugin.xml` (class name, page, and title) and 110 pages in `hints/` (MIT), which a generator turns into an asset.
  - **The libraries of technology choices §4,** all under a permissive licence:
    - `dockview` for the dockable panels;
    - a virtualised tree, `headless-tree` or `react-arborist`, chosen in the tree workset;
    - React Aria Components for focus and keyboard;
    - TanStack Query for the read models;
    - `markdown-it` with DOMPurify for documentation;
    - MSW for the fixtures, and Playwright for the GUI tests.
  - **The editor area shows views read-only with the own engine of ADR-0012.** The engine and the notation exist, so the workbench opens views in tabs now; iteration 8 completes the rendering. JointJS leaves the web app first (ADR-0012).
  - **Decision G (UI language):**
    - the GUI is built in English with an i18n structure, the recommendation of the development agreements §12;
    - ADR-0013 proposes it at the close, and the user decides;
    - a Dutch catalogue would be an addition, not a rebuild.
  - **The acceptance runs on Archisurance:**
    - tree and properties show it completely;
    - the search results equal Archi's;
    - Playwright on desktop and a visual check against Archi's workbench.

- **Result (done 2026-10-10, eleven worksets, commit summaries `commit-summary-iteration07-*.md`):**
  - **Delivered:**
    - **The workbench in the web app:**
      - the model library as the start screen, with import and export of `.archimate` files;
      - per model, Archi's layout of dockable panels (dockview), kept per browser;
      - TanStack Query over a client generated from the app-api's OpenAPI (`packages/app-api-client`, checked by `generate:check`);
      - every text in an English i18next catalogue.
    - **The model tree:**
      - Archi's folders and order;
      - icons generated from Archi's UI providers;
      - italics for concepts that no view shows;
      - folders read when they open, virtualised (headless-tree with TanStack Virtual);
      - Archi's mouse and keyboard;
      - "Link to Editor".
    - **The search bar** with all of Archi's filter options, including regular expressions in RE2 syntax (`re2js`, linear time) and "Show All Folders"; the filtered tree in the order of the model tree.
    - **The viewpoint filter**, which greys what the viewpoint of the active view does not allow.
    - **The properties panel** with Archi's title and the tabs Main, Properties, and Analysis:
      - documentation as text or Markdown;
      - the analysis items open in the tree, or open their view.
    - **Views** in tabs of the editor area:
      - drawn read-only by the own engine of ADR-0012;
      - zoom, pan, fit, and selection;
      - the outline of the active view.
    - **The hints panel** with Archi's 109 hints, generated from its help plugin.
    - **The app-api:** the folder's documentation and properties, the end classes of relationships, a limit with a count on the search, the order of the filtered tree, the property keys, the use of relations in views, and the tree path of an object.
    - **GUI tests:** Playwright on desktop Chromium against the smoke stack, also in CI, with the visual check as screenshots.
  - **Acceptance:**
    - **The GUI slices followed the protocol.** Every screen part went from its screen intent and contract matrix through the app-api and recorded fixtures to the GUI, with component tests against the fixtures and GUI tests against the stack.
    - **Tree and properties show Archisurance completely.** The read smoke checks against the file, on the demo model and the imported kitchen sink:
      - every folder with its order, labels, icons' classes, and use in views;
      - every concept with its relations (and their use in views) and views;
      - every tree path;
      - every view.

      The properties panel shows these read models; the GUI tests open them for the model, folders, concepts, relationships, and views.
    - **The search results equal Archi's.** The app-api applies Archi's `SearchFilter` (name, documentation, property keys and values, specializations, types, views, match case, regular expressions). The read smoke checks the matches against the file, in the order of the tree, with the folders above them. Regular expressions use RE2 syntax, without Java's backreferences and lookaround (`commit-summary-iteration07-tree-filters.md`).
    - **Visual check and Playwright on desktop:** 20 GUI tests, the screenshots in light and dark theme, and the library on a phone.
    - **Decision G** is proposed in [ADR-0013](adr/0013-ui-language.md): English, with the i18n structure. The user decides.
  - **Findings that the refinement did not foresee:**
    - pnpm's minimum release age refused packages a day old and offered to except them; the previous releases are used instead (TanStack Virtual, Playwright).
    - DOMPurify sanitises wrongly in happy-dom (it keeps `<script>`), so the sanitising of Markdown is tested in jsdom.
    - Archi's "Link to Editor" is off by default: the properties follow a selection in a view, the tree only when linked.
    - The typed fixtures caught every change of a read contract at the typecheck, as intended; they were recorded again three times.
  - **Deviations from the plan:**
    - The spike page and `pnpm measure:engines` left in workset 8. Opening views in the workbench is measured in iteration 8.
    - React Aria Components was not needed: the tree's ARIA and keyboard come from headless-tree, and the menus are native elements.
    - The search bar's submenus are groups that open in place, the dialog of "Properties..." too.
  - **Iteration 8 inherits:**
    - the complete rendering of views, label expressions (also those of folders in the tree), and the dimming by viewpoint in a view;
    - the measurement of opening a view with 500 objects;
    - the comparison with Archi's own exports once they exist;
    - the properties of diagram components, with the selection in a view.

#### Iteration 8: Complete view rendering (milestone M1)

- **Goal:** display every view of an Archi model faithfully.
- **Contents:**
  - **Figures:** all 61 element types in figure type 0 and 1.
  - **Connections:** decorations per relationship type, line styles and arrows (bitmask), access types, the direction of associations, and junction arrows.
  - **Other objects:** groups (border types), notes (border types, Markdown-like text), view references, images, and legends.
  - **Formatting:** colours, transparency (fill and outline), gradient, fonts, text alignment and position, and line colour derived from the fill colour.
  - **Label expressions:** full port of the grammar (archi-analysis §4.5).
  - **Hidden nested connections** (archi-analysis §4.4) and dimming according to the viewpoint.
  - **Routing:** manual and Manhattan, as our own implementation (EPL boundary, archi-analysis §4.13).
  - **Navigation:** zoom, pan, outline minimap, and selection (read-only) linked to the tree and properties.
  - **Export** of a view as SVG and PNG.
  - **Reference images:** through the Archi CLI (`--html.createReport`), made once, as a frozen fixture.
- **Archi sources:** `diagram/figures/**` (104 classes), `ui/textrender/**`, `ui/ColorFactory`, `ui/FontFactory`, `diagram/editparts/*Filter*`, `ViewpointManager`, `preferences/PreferenceInitializer` (defaults).
- **Acceptance:**
  - For all views of all reference models:
    - the geometry (object bounds, label positions, and connection points) equals the model;
    - pixel comparison with the Archi reference images falls within an agreed tolerance;
    - Archi's label expression tests pass.
  - A view with 500 objects opens within the budget.
- **Depends on:** 6, 7.
- **Size:** XL; split per figure group and per formatting aspect.
- **Milestone M1:** WebArchi can be used as a viewer and sharing environment for Archi models.
- **Refinement (2026-10-10):** fourteen worksets. What shapes them:
  - **What iterations 6 and 7 left:**
    - the notation draws the figures of the three spike views, groups, notes, and junctions; the other element types are marked placeholders;
    - the connection decorations, hidden nested connections, and Archi's geometry and anchors are done;
    - the workbench already zooms, pans, shows the outline, and links the selection, so the navigation of this iteration is done;
    - still open: the properties of diagram components, the label expressions of folders in the tree, and the measurement of opening a view.
  - **The Archi sources:**
    - figures: `diagram/figures/**`, 52 element figures with their icons and the delegates (`Rectangle`, `RoundedRectangle`, `Ellipse`, `Process`, `Service`, `Cylinder`, `Parallelogram`, `Box`);
    - the other objects: `diagram/figures/diagram/` (`DiagramModelReferenceFigure`, `DiagramImageFigure`, `LegendFigure`, `LegendGraphics`);
    - connections: `diagram/figures/connections/` with `RoundedPolylineConnection`, whose curves and line jumps are on by default (`USE_LINE_CURVES`, `USE_LINE_JUMPS`) and which is Archi's own code (MIT);
    - the ghosting by viewpoint: `AbstractArchimateElementEditPart.refreshFigure` (`VIEWPOINTS_GHOST_DIAGRAM_ELEMENTS`, on by default), drawn by `AbstractDiagramModelObjectFigure` at an alpha of at most 100;
    - label expressions: `ui/textrender/**` (12 renderers) with their tests in `com.archimatetool.editor.tests` (`ui/textrender/*Tests`), and `TextRenderer.getFormatExpressionFromAncestorFolder` for folders in the tree;
    - images: `DiagramUtils.createImage` and `HTMLReportExporter` (a margin of 10 at scale 1).
  - **Manhattan routing is draw2d's** (EPL-2.0): it is rebuilt from its behaviour and measured against Archi's images, without its code (archi-analysis §4.13).
  - **The reference images come from Archi's command line:**
    - Archi 5.5.0 is installed on the development machine, and its command line already made the fixtures of iteration 3;
    - `--html.createReport` draws every view of a model as a PNG image, so the user's exports by hand are no longer needed;
    - Archi 5.5 has no legends yet (they are in the source of 5.10), so legends are checked against the source, not against images.
  - **The pixel comparison runs through the export:** the export of a view as PNG (workset 2) is compared with Archi's image of the same view, after every workset that changes the drawing. The tolerance is proposed with the first measurement and agreed with the user at the close.
  - **Label expressions are rendered by the app-api.**
    - Archi's renderers reach beyond the view: the model, the folders of the concept and the view, parent objects, connections, and the model relations of a concept (`$serving:target`).
    - The app-api has that data; the web has only the view. So the grammar is ported to `core` (isomorphic, with Archi's tests), and the app-api renders the labels of a view and of the model tree with it.
    - The editing iterations can render in the browser with the same code when they need it.
  - **Sketch and canvas views** stay with iteration 19.
- **Result (done 2026-10-11, fourteen worksets, commit summaries `commit-summary-iteration08-*.md`):**
  - **Delivered:**
    - **Export** of a view as SVG and PNG at 100% and 200%, as Archi's image export makes them.
    - **Archi's reference images:** every view of Archisurance and the kitchen sink, from Archi 5.5's command line, and `pnpm compare:archi`, the pixel comparison with the export.
    - **Figures:** all 61 element types in figure type 0 (the box with its icon) and figure type 1 (the element's own figure); groups, notes, junctions, groupings, view references, and image objects.
    - **Formatting:**
      - gradients, fonts, and the opacity of fill and line;
      - line width and style, text alignment and position;
      - icon colour and visibility, and derived line colours;
      - the ghosting of what the viewpoint does not allow.
    - **Connections:**
      - Archi's curves and line jumps (`RoundedPolylineConnection`, ported);
      - labels with their positions;
      - the line styles and arrows of plain connections;
      - Manhattan routing, rebuilt from draw2d's behaviour.
    - **Images:** an app-api route for the images of a model; the images of objects and specializations in all positions; image objects.
    - **Label expressions:**
      - Archi's grammar ported to `core` with Archi's tests;
      - rendered by the app-api in the view read model, and for folders in the model tree, the search, and "Used in Views";
      - documentation in Markdown as text, as Archi converts it.
    - **The properties of diagram components,** read-only: Archi's tabs Appearance, Label, Figure, and Image beside a concept's, and a group's, note's, reference's, image's, or connection's own.
    - **The measurement of opening a view of 500 objects** in the workbench (`pnpm measure:view`).
  - **Acceptance:**
    - **The geometry equals the model.**
      - The scene places every object at its bounds and routes every connection along Archi's anchors and bendpoints (the scene tests; the read smoke checks every view's components against its file).
      - In the pixel comparison, 31 of the 32 views of the reference models lie on Archi's image without a shift. The other, the Relationships view, lies 2 pixels off, because its image is 2 pixels wider.
      - Labels lie where Archi puts them, but they wrap where the browser measures text differently from Windows' GDI.
    - **The pixel comparison** ([measurements/iteration08-archi-images.md](measurements/iteration08-archi-images.md)):
      - every ArchiMate view differs from Archi's image in at most 9.47% of its drawing, with a median of 3.63% over all 32 views;
      - the sketch view differs in 12.63%: its figures come with iteration 19;
      - what still differs is mostly text: GDI and the browser measure and draw text differently.

      **The tolerance** is 10% for every ArchiMate view, the sketch view left out until iteration 19, as the user agreed on 2026-10-11: what matters are Archi's functions, and a slight visual difference is no problem. Every view is within it.
    - **Archi's label expression tests pass,** ported to `packages/core/test/label-expressions.test.ts`.
      - One expectation follows Archi's library instead of Archi's test: commonmark-java 0.30, which Archi ships, indents the lines that continue a list item, which Archi's test of Markdown in documentation does not expect.
      - The conversion of Markdown is checked against that library itself (`apps/app-api/test/fixtures/markdown-text/`).
    - **A view of 500 objects opens within the budget: met after the close** ([measurements/iteration08-view-open.md](measurements/iteration08-view-open.md)).
      - At the close, the opening took 1.9 to 5.2 s against the budget of 2 s. The browser needed 0.3 to 0.6 s of it; the rest was the read of the view, with about twelve HealthyData calls one after another.
      - The user chose a change to HealthyData: it serves pages of up to 1000 subjects (pull request [SynArch-NL/HealthyData#25](https://github.com/SynArch-NL/HealthyData/pull/25), `main` `1faecc6`), and the app-api asks for them.
      - Since then, the opening takes a median of 1.23 to 1.97 s over three measurements, and the view's read 16 HealthyData calls instead of 29. The user accepted the budget as met on 2026-10-11.
  - **Findings that the refinement did not foresee:**
    - **Archi 5.5 and the source of 5.10 differ:**
      - a connection whose bendpoint lies inside its source starts at the centre in 5.5, and at a corner in 5.10's `OrthogonalAnchor`, which WebArchi ports;
      - legends exist in 5.10 only.
    - **Archi's own test of documentation with Markdown** does not match the commonmark-java that Archi ships. A run of that library (`MarkdownTextOracle.java`) decided.
    - **Reading a large view** is bound by HealthyData's search pages, not by the app-api or the browser.
    - **The smoke stack collects the models of every run of the smoke suite.** After about three runs without a clean rebuild, the audit of the dataset after the imports takes longer than its 10 seconds. Each run now ends with `pnpm stack:test:down`, which removes the stack's volumes (`docs/testing.md`, "Smoke stack").
    - **Text:** Archi draws Segoe UI 9 with an ascent of 12 and a line of 15, which the notation now takes from a table. Bold and italic Arial come out at other widths in GDI than in the browser.
  - **Deviations from the plan:**
    - **Legends are deferred,** as the user agreed on 2026-10-11. Archi 5.5 draws them as notes, and so does WebArchi; there is no reference image to check a legend against. They came in iteration 13, drawn as the source of Archi 5.10 draws them; the image from Archi 5.10 to check them against was dropped (iteration 13).
    - **The start of a connection whose bendpoint lies inside its source** follows the source of Archi 5.10 (`OrthogonalAnchor`, a corner), not Archi 5.5's image (the centre), as the user agreed on 2026-10-11.
    - **Sketch figures** stay placeholders, with iteration 19.

### Phase C: Editing (milestone M2)

#### Iteration 9: Model edits API

- **Goal:** all edits at model level as process actions: atomic, validated, with provenance and conflict detection.
- **Contents:**
  - **Operations:**
    - create a concept, rename it, change its documentation;
    - add, change, delete, and reorder properties;
    - assign a specialization;
    - move a concept to another folder;
    - create, rename, move, and delete a folder;
    - create and duplicate a view;
    - create a relationship (rules from `core`);
    - change relationship attributes (access type, directed, strength, junction type);
    - delete from the model with an impact dry run;
    - change model properties and metadata.
  - **Optimistic concurrency:** `expectedStateHash` per operation, with 409 and context on a conflict.
  - **Undo protocol:** every operation provides the data for the inverse operation; the client performs undo/redo as new operations.
  - **Provenance:** who, when, which operation.
- **Archi sources:** `views/tree/commands/**` (`DeleteCommandHandler`, `DuplicateCommandHandler`, `MoveObjectCommand`, `NewElementCommand` …), `model/commands/**`, `ArchimateModelUtils`, `DiagramModelUtils.findReferencedDiagramsForArchimateConcept`.
- **Acceptance:**
  - Every operation has an OpenAPI contract, 400/404/409 paths, a smoke test, and a round-trip check (the export after editing is valid).
  - The deletion impact matches `DeleteCommandHandlerTests`.
  - Two concurrent edits of the same concept produce a predictable conflict.
- **Depends on:** 5.
- **Size:** L.
- **Refinement (2026-10-11):** fifteen worksets. What shapes them:
  - **The user's decisions:**
    - the demo model is installed only when it is missing, so edits to it are kept;
    - iteration 9 also duplicates elements, as Archi does, and creates and deletes models;
    - a conflict concerns the same object: an edit carries the versions of the objects it changes, and gets 409 when one of them has changed since it was read;
    - the last change is recorded per model (who, when, which operation) and replaced by every edit, without history in the dataset (ADR-0009).
  - **The write path does not exist yet:**
    - the app-api has no mutation token, no transaction in its HealthyData client, and reads without triple IDs;
    - HealthyData's `expectedStateHash` covers the triples whose subject a transaction touches, and only between the app-api's own dry run and its commit. A client needs a version per object from the read models, which none returns yet;
    - a dry run that breaks the shapes answers 200 with `valid: false`; a commit without a hash, 400; a stale hash or a missing triple, 409;
    - the shapes do not check that a container exists or has the right class, nor that positions are unique: the app-api guards both (ADR-0007).
  - **`model-rdf` maps whole models only.** The operations need a part of a model mapped to triples, with references outside it, and the difference with the stored triples as the deletes and inserts of one transaction.
  - **One route for all operations,** `POST /api/models/:modelId/operations`, with one schema per operation in the OpenAPI contract and a dry run:
    - an operation answers the versions of what it changed and its inverse, so the client undoes and redoes with new operations;
    - created objects take an Archi ID from the client (`createArchiId` in `core`), so that a redo creates the same object again, as Archi's commands keep their instance;
    - a selection of several objects is one compound operation, as Archi's `CompoundCommand`.
  - **Archi's behaviour** (`views/tree/commands/**`, `model/commands/**`, `ArchimateModelUtils`, `DiagramModelUtils`, `propertysections/**`; Archi's own code, MIT; GEF's command classes are EPL and only their behaviour is rebuilt):
    - **delete** (`DeleteCommandHandler`): concepts, views, and user folders only, with every relationship attached (recursively, also to relationships), every diagram component that references a deleted concept in every view with its nested children and attached connections, every view reference to a deleted view, and the contents of a folder; profiles stay;
    - **duplicate** (`DuplicateCommandHandler`): elements and views; the name gets " (copy)"; an element keeps its documentation, properties, features, and specialization but no relationships; a view is copied with new IDs and its connections remapped, and its components keep their concepts;
    - **move** (`MoveObjectCommand`, `TreeModelViewerDragDropHandler`): to the end of a folder within the same top-level folder, never into its own subtree; top-level folders do not move;
    - **create** (`TreeModelViewActionFactory`, `ArchimateModel.getDefaultFolderForObject`): the default name of the type, at the end of the folder; elements only within the top-level folder of their layer; a new model gets the nine top-level folders and "Default View";
    - **rename** (`RenameCommandHandler`): no validation, so empty names are allowed; top-level folders keep their names;
    - **properties** (`UserPropertiesSection`): ordered, keys may repeat, inserted after the selected property or at the end, moved, and sorted by key;
    - **specializations** (`SetProfileCommand`): only a profile of exactly the concept's type, at most one;
    - **relationships** (`ArchimateModelUtils.isValidRelationship`): the matrix, the junction rules, and `hasDirectRelationship`; several relationships of one type between the same ends are allowed; a relationship gets no default name;
    - **metadata** has no command in Archi (only the Open Exchange format writes it), so it stays read-only.
  - **The reference tests:** `DeleteCommandHandlerTests` with its model `testDeleteHandler.archimate`, `DuplicateCommandHandlerTests`, `TreeModelViewerDragDropHandlerTests`, `CommandsTests`, `ArchimateModelUtilsTests`, and `RelationshipsMatrixTests`.
  - **Not in this iteration:** copy and paste (iteration 14), managing profiles and images (iteration 15), view operations (iteration 11), and canvas views (iteration 19).
- **Result (done 2026-10-12, seventeen worksets, commit summaries `commit-summary-iteration09-*.md`):**
  - **Delivered:**
    - **One operations route** (ADR-0014), `POST /api/models/:modelId/operations`, with a dry run, a version per object in the read models, the model's last change, and an inverse for every operation. A collision in HealthyData is repeated up to three times; only a conflict on the client's own versions answers 409.
    - **The operations:**
      - rename, documentation, and the model's purpose;
      - the properties of concepts, folders, views, and the model: add, change, remove, move, sort, and replace;
      - create an element, a folder, a view, a sketch, and a relationship, with the client's Archi ID for a stable redo;
      - relationships under the rules installed in OneDB: the matrix, the junction rules against the stored relationships, and `hasDirectRelationship`; their attributes (access type, direction, strength) and the type of a junction;
      - specializations: an existing profile of exactly the concept's class, or none;
      - move to a folder within the same top-level folder, never into its own subtree;
      - duplicate elements and views;
      - delete with its impact in a dry run, and restore as its inverse;
      - compound operations for a selection of several objects, each built on the ones before it.
    - **Models:** `POST /api/models` creates one as Archi does, `DELETE /api/models/:modelId` deletes one with everything it holds; the smoke suite deletes the models it stores.
    - **The demo model** is installed only when it is missing, so edits to it are kept (the user, 2026-10-11).
    - **Reads of several calls** are checked against the model's last change, and repeated once when a write came in between (ADR-0011).
    - **`pnpm measure:mutations`** measures every operation and its inverse.
  - **Acceptance:**
    - **Every operation has an OpenAPI contract, 400/404/409 paths, a smoke test, and a round-trip check.**
      - The union of the contract is generated into the client.
      - Each operation has unit tests of its refusals.
      - The operations smoke applies every type on the stack.
      - `apps/app-api/test/round-trip.test.ts` applies one operation of every type of the contract, and the export reads as the stored model, without problems for Archi's checker.
    - **The deletion impact matches `DeleteCommandHandlerTests`,** on its own model `testDeleteHandler.archimate` (workset 6).
    - **Two concurrent edits of the same concept produce a predictable conflict:**
      - one answers 200 and the other 409 `ConflictingChange`, in unit tests and on the smoke stack;
      - edits of different objects at the same moment both go through.
    - **A mutation meets the mutation budget (below 1 s): for operations on one object, not for writes that add many triples** ([measurements/iteration09-mutations.md](measurements/iteration09-mutations.md)):
      - met by every operation on one object (0.21 to 0.68 s, the largest model included) and by a compound of ten renames (0.38 and 0.70 s);
      - not met by the duplicate of a view (2.2 to 2.4 s), the restore after a delete with many relationships (1.4 to 2.0 s), and such a delete on the largest model (1.1 s);
      - most of their time is HealthyData's validation, which every write runs twice. Meeting it needs a change in HealthyData;
      - the user accepted this for now on 2026-10-12 (the [ADR index](adr/README.md#other-decisions), "The mutation budget").
  - **Findings that the refinement did not foresee:**
    - **Archi never offers its `SortFolderAction`;** its model tree sorts the display itself. A stored sort of a folder was dropped (workset 9).
    - **The storage keeps at most one profile per concept** (the shapes, after Archi's model checker), so a specialization is one profile or none.
    - **A property-based test of random operations and their inverses found an error in the restore,** which wrote the objects within a restored object at the places of their order instead of their stored places (workset 16, fixed).
    - **A compound read the subjects that its earlier operations changed again and again:** 87 HealthyData calls for ten renames, now 23 (workset 16).
    - **The import of a model near the capacity budget** takes 106 to 116 s, close to the write timeout of 120 s ([#94](https://github.com/SynArch-NL/WebArchi/issues/94)).

#### Iteration 10: Editing in the model tree and properties

- **Goal:** the read-only workbench from iteration 7 becomes editable.
- **Contents:**
  - **Model tree:** new element, folder, or view through the context menu, inline renaming, dragging to another folder, deleting with an impact dialog, and duplicating. The tree sorts its display itself, as Archi's does; Archi's `SortFolderAction` is never offered in its menus, so a stored sort is not part of the API (iteration 9, workset 9).
  - **Properties:** editable Main tab, the properties table (key suggestions from the model, reordering, multi-select), and relationship attributes.
  - **Undo/redo** with the client command stack, keyboard shortcuts, and conflict messages.
- **Archi sources:** `views/tree/actions/**`, `TreeModelViewerDragDropHandler`, `propertysections/{UserPropertiesSection,AccessRelationshipSection,…}`, `ui/dialog/UserPropertiesKeySelectionDialog`.
- **Acceptance:**
  - GUI slices with Playwright flows (create → rename → move → undo → redo → delete).
  - Conflict UX tested with two browser sessions.
- **Depends on:** 9.
- **Size:** L.
- **Refinement (2026-10-12):** thirteen worksets. What shapes them:
  - **The operations exist; four contracts are missing.** Iteration 9 offers every edit of the tree and the properties as an operation with its inverse. The GUI still needs:
    - **the versions of a selection:** a node of the tree has no version (ADR-0014), and a move or delete of several objects needs the version of each. Reading the details of every object costs a read per object, and of a whole view for a view. A read route answers the versions of a selection at once;
    - **the values used with a property key,** which Archi offers when a value is edited (`UserPropertiesSection`). `GET .../property-keys` gives the keys only;
    - **the viewpoint of a view,** which Archi's Main tab edits (`ViewpointSection`) and iteration 9 left out;
    - **a specialization for a new element:** Archi's New menu offers the model's specializations of the layer (`SHOW_SPECIALIZATIONS_IN_MODEL_TREE_MENU`, on by default). A compound of a create and `setSpecialization` cannot name the version of an element that does not exist yet.
  - **Edits of several properties of one object are one `setProperties`.** In a compound, a second operation on the same object would expect the version that the first one left, which the client cannot know. Archi's "Add Properties", "Remove Properties", and "Move Properties" therefore replace the list.
  - **Where an edit takes its versions:**
    - an edit in the properties panel expects the version of the read that the panel shows;
    - an action on a selection in the tree (rename, move, delete) reads the versions when it starts.
  - **Archi's behaviour** (`views/tree/**`, `propertysections/**`, `ui/components/TreeTextCellEditor`, `EditorModelManager`; Archi's own code, MIT; GEF's `CommandStack`, `UndoAction`, and `RedoAction` are EPL, and only their behaviour is rebuilt):
    - **the context menu** (`TreeModelView.fillContextMenu`, `TreeModelViewActionFactory`):
      - New ▸ for the folder of the selection: "Folder", then the elements of the layer in Archi's order, or "ArchiMate View" and "Sketch View" in the Views folder, then the layer's specializations; nothing for Relations;
      - Open View, Cut, Paste, Delete, Duplicate, Rename..., and Properties, each with Archi's enablement;
      - the keys: F2, Delete, Ctrl+D, Ctrl+X, Ctrl+V, Ctrl+Shift+O, and Alt+Enter;
    - **create** (`NewElementCommand`, `NewFolderCommand`, `NewDiagramCommand`): the new object is selected and renamed inline, and a new view opens without taking the focus;
    - **rename** (`RenameAction`, `TreeTextCellEditor`): only by F2 or the menu, never by a click; one object; Enter commits, Escape cancels, focus out commits; line breaks are stripped; top-level folders keep their names; the model can be renamed;
    - **move** (`TreeModelViewerDragDropHandler`, `CutAction`, `PasteAction`): a drop lands on a folder only, within the same top-level folder, never into the moved folder itself or below it; a selection with the model, a top-level folder, or objects of two models cannot be dragged; Cut and Paste move as a drag does;
    - **delete** (`DeleteAction`): a question before the delete, which says when a selected object is shown in a view; afterwards the item before the first deleted one is selected, or its folder;
    - **duplicate** (`DuplicateCommandHandler`): elements and views only, and the copies are selected;
    - **the properties** (`AbstractECorePropertySection`, `PropertySectionTextControl`):
      - a section shows when it applies to every selected object, shows the first one's values, and applies an edit to all of them;
      - a single-line field commits on Enter or focus out, a documentation field on Ctrl+Enter or focus out, and only when the text changed;
      - the user properties are a table with inline editing of name and value, suggestions from the model, New after the selected row, New Multiple..., Remove, reordering by dragging, and sorting by the Name header. Archi has no Move Up or Move Down;
    - **undo and redo:** one command stack per model, without a limit, shared by the tree, the properties, and the views; "Undo Rename" from the command's label; Ctrl+Z, and Ctrl+Y on Windows or Ctrl+Shift+Z elsewhere; inside a text field, the keys act on the text.
  - **Where WebArchi differs from Archi's desktop:**
    - every edit is stored when it is made: there is no Save, dirty marker, or Close Model. The undo stack lives per model in the browser tab;
    - another user can change the model. An edit or undo that meets a changed object gets 409 `ConflictingChange`: the GUI says so and reads the model again, and a refused undo or redo leaves the stack;
    - a delete shows its impact from the dry run (relationships, view components, folder contents), not only Archi's question.
  - **The reference tests:** `TreeModelViewerDragDropHandlerTests` (the drop rules), `DeleteCommandHandlerTests`, and `DuplicateCommandHandlerTests` (already ported to the app-api in iteration 9). Archi has no tests of its property sections.
  - **Not in this iteration:**
    - Set Concept Type, the drill-down, and dropping files on the tree ([#87](https://github.com/SynArch-NL/WebArchi/issues/87), [#89](https://github.com/SynArch-NL/WebArchi/issues/89), [#90](https://github.com/SynArch-NL/WebArchi/issues/90));
    - the Properties Manager ("Manage...") and the Specializations Manager (" ... "): iteration 15;
    - Generate View For...: iteration 14;
    - dragging from the tree into a view: iteration 11;
    - the Canvas items of the New menu: iteration 19.
- **Result (done 2026-10-12, thirteen worksets, commit summaries `commit-summary-iteration10-*.md`):**
  - **Delivered:**
    - **The contracts that the GUI missed** (workset 2): the versions of a selection (`GET .../versions`, at most 100 IDs), the values used with a property key (`GET .../property-values`), `setViewpoint`, and a specialization for `createElement`, each with its OpenAPI contract, refusals, smoke step, and round trip.
    - **The editing foundation** (workset 3): the operations client, one command stack per model with undo and redo by inverse operations under Archi's labels, Undo and Redo in the workbench header with Ctrl+Z, Ctrl+Y, and Ctrl+Shift+Z outside text fields, reading again after an edit, and messages for refused edits and conflicts. A property-based test runs random sequences of edits, undos, redos, and changes by someone else.
    - **The model tree:**
      - several items selected with Ctrl and Shift, and Archi's context menu per kind of object with its enablement and keys (workset 4);
      - renaming in place with F2 and Rename... (workset 5);
      - New ▸ with the elements of the layer, Folder, the views, and the layer's specializations, the new object selected and renamed in place, a new view opened (workset 6);
      - moving by dragging with Archi's drop rules, and by Cut and Paste (workset 7);
      - Delete with the impact of the dry run and Archi's questions, and Duplicate of elements and views (workset 8).
    - **The properties:**
      - the Main tab edits name, documentation, purpose, specialization, the attributes of relationships (access type, directed, strength), the junction type, and the viewpoint, for every selected object (workset 9);
      - the Properties tab edits the user properties as Archi's `UserPropertiesSection` does, with the model's suggestions, New Multiple..., reordering, sorting, links, and several selected objects (workset 10).
    - **The model library** creates an empty model, renamed at once in its workbench with its Default View open, and deletes a model after a question (workset 11).
  - **Acceptance:**
    - **GUI slices with Playwright flows:** every workset that changed the GUI has its flow on a copy of Archisurance (`editing.spec.ts`, `selection.spec.ts`, `library.spec.ts`), and `acceptance.spec.ts` runs create → rename → move → undo → redo → delete in one flow, down to the model as it was imported (workset 12).
    - **Conflict UX tested with two browser sessions:** the later edit of the same concept is refused with a message and reads the model again; an undo that meets the other session's change leaves the undo history with a message (workset 12).
    - **The visual check** has the editing states in both themes: the New ▸ menu, the question of a delete, and the Properties tab.
    - **The mutation budget:** a rename takes 0.55 to 0.62 s, the first edit of a model included, after the fix below.
  - **Findings that the refinement did not foresee:**
    - **The first edit of a newly imported model took about 6 s:** the app-api's lock replaced the model's class triple, which made HealthyData validate the whole model again. The lock now replaces the model's Archi ID triple (workset 6, [measurements/iteration09-mutations.md](measurements/iteration09-mutations.md)).
    - **Two edits of one object in a row met their own first change as a conflict,** such as a property's name and then its value. An edit now expects the version after this client's own edits when it does not depend on what they changed; a list of properties built from an earlier read, or a property named by its place after the list changed, keeps its version and conflicts (workset 10, Codex review). A change by someone else still conflicts.
    - **Reading a query that is being read gives the answer under way:** a folder of the tree failed with `CancelledError` when a panel read it again (workset 6), and a read that began before an edit kept the model as it was before it (workset 12). Such reads are read again.
    - **The tree showed a concept moved between two open folders in both for a moment, and kept rows that shared a key.** It now takes the answers of its open folders at once (workset 12).
    - **The stacks' schema service cleared the statistics of HealthyData's value tables on every start,** which made reads take seconds and answer 503 on a stack with many stored values: HealthyData's schema ran `ALTER COLUMN ... TYPE` on every value column, which drops its statistics even when the type does not change. The service now runs `ANALYZE` after the schema (workset 12), and HealthyData's schema alters a column only when its type differs (HealthyData pull request #30, approved by the user).
    - **Every GUI run left a copy of the kitchen sink on the smoke stack;** the import test now deletes it (workset 11).
    - **Renaming came before creating** (2026-10-12), because Archi renames a new object in place.

#### Iteration 11: Basic diagram editing

- **Goal:** edit views at object level.
- **Contents:**
  - selection and marquee;
  - moving and resizing (with the min/max rules per figure);
  - nesting and un-nesting, with recalculation of relative bounds;
  - adding from the palette (grouping and order as in Archi) and from the model tree (dragging);
  - "Delete from view" and "Delete from model", "Delete from view (keep children)";
  - z-order, grid and snap, alignment and same size;
  - locking, default size, reset aspect ratio;
  - direct editing of labels;
  - keyboard operation;
  - adding groups, notes, and view references.
  - **View operations** in the app-api: add, move, nest, and delete diagram objects as atomic operations, at the granularity decided in iteration 4.
- **Archi sources:** `diagram/editparts/**`, `diagram/policies/**` (`ArchimateDiagramLayoutPolicy`, `ArchimateContainerLayoutPolicy`, `ConstrainedResizableEditPolicy`), `diagram/commands/**`, `diagram/actions/**`, `ArchimateDiagramEditorPalette`, `diagram/dnd/**`.
- **Acceptance:**
  - Playwright flows per interaction.
  - After every flow, the export through the round trip produces a model that Archi displays correctly (checked with an export fixture).
  - A mutation meets the mutation budget.
- **Depends on:** M1, 10.
- **Size:** XL; to be split.
- **Refinement (2026-10-13):** thirteen worksets. What shapes them:
  - **Nothing edits a diagram yet, in any layer.** The engine is mounted read-only, the app-api has no operation that addresses a diagram component, and a component has no version of its own. Archi's geometry is ported, `delete` already cascades to components, and `restore` already puts them back.
  - **Components get targets and versions.** ADR-0014 decides conflicts per object, and a component is a resource of its own, so a move does not change its view's version. Every view operation names component targets with expected versions, and the view read model answers the version of every component, so that a drag needs no read before it starts. A component's version covers its resource and its bendpoints and features.
  - **Five operations cover Archi's diagram commands of this iteration,** each with its inverse: `addComponents` (`AddDiagramObjectCommand`, `AddDiagramModelReferenceCommand`; a new element from the palette is a compound of `createElement` and `addComponents`, as `CreateDiagramArchimateObjectCommand` creates both), `setBounds` (`SetConstraintObjectCommand`, "Move/Resize", refused when x or y would be negative inside a container), `reparentComponents` (the layout policy's `AddObjectCommand`), `removeComponents` (`DiagramCommandFactory.createDeleteDiagramObjectCommand` and `DeleteContainerAction` for `keepChildren`; inverse `restore`), and `reorderComponents` (`ObjectPositionAction`). Workset 3 (2026-10-13) made Delete from View the existing `delete` with component targets, whose cascade and `restore` already do this, and keep children a compound of `reparentComponents` and `delete`. Delete from Model is the existing `delete`; alignment, same size, and default size are `setBounds`; group names, note text, and the properties of components without a concept are the object operations on a component target.
  - **A gesture is one operation when it ends** (ADR-0008). The engine moves the local scene while the pointer moves, sends the operation on release, and the view is read again; it stays mounted across reads and keeps its viewport and selection.
  - **Archi's behaviour** (`diagram/**`; Archi's own code, MIT; GEF's layout policies, marquee, snapping, and alignment actions are EPL and only their behaviour is rebuilt): selection with Ctrl, a primary selection with dark handles chosen with Shift, two marquee tools, Ctrl+A; the palette's groups (selection tools, Relations, View, Specializations, then the layers in Archi's order) limited to the viewpoint, a click at the default size or a drag at the drawn size, the new object named inline, the tool kept with Shift or a double click; the default sizes (120 × 55, a square of 55 for functions as figure 1, 400 × 140 for groups, 185 × 80 for notes, 15 × 15 for junctions, which are not resizable); eight handles, a north or west resize shifting the children, a grid of 12 px with snapping on, the grid hidden, and guides on; every object except notes and junctions a container, with a highlight on the drop; dragging from the tree places elements 150 px apart and wraps after 400 px, brings a relationship's missing ends, and adds the connections of a dropped element unless the drop is a copy; Delete from View without a question, Delete from View (keep children), and Delete from Model (Shift+Delete) with a question when an element is shown elsewhere; Order ▸ and Position ▸ to the primary selection, Default Size (Ctrl+/); direct editing by a click on the label of a selected object, F2, or Rename, a double click opening the Properties or the referenced view.
  - **Where WebArchi differs from Archi's desktop:** another user can move the same object in between (409 `ConflictingChange`, shown before the view is read again); the grid, snap, and guide settings live per browser; the arrow keys move a selection by a pixel, or a grid step with Shift, instead of GEF's "." mode.
  - **Not in this iteration:**
    - **locking:** in Archi only the canvas classes are `Lockable` (`canvas.ecore`), ArchiMate views have no Lock; it moves to iteration 19 with the canvas;
    - **Reset Image Aspect Ratio:** images and image fills only; iteration 13 with the Image tab;
    - the Legend tool (iteration 13, with the legends); the Connection tool, the Magic Connector, the relationship tools, bendpoints, and the ARM dialog on nesting: iteration 12.
- **Result (done 2026-10-14, fourteen worksets, commit summaries `commit-summary-iteration11-*.md`):**
  - **Delivered:**
    - **Components as operation targets with versions of their own** (workset 2): the versions route and the view read model answer the version of every diagram component, so that a gesture needs no read before it starts.
    - **The view operations of the app-api with their inverses** (workset 3): `addComponents`, `setBounds`, `reparentComponents`, `reorderComponents`, `setContent`, Delete from View as `delete` with component targets and `restore` as its inverse, the object operations on component targets, each with its contract, refusals, round trip, smoke step, and measurement.
    - **The editable view** (workset 4): the engine mounted once and kept across reads, Archi's selection with Ctrl and Shift, a primary selection with dark handles, two marquee tools, Ctrl+A, and the context menu with Archi's groups and keys.
    - **Moving and resizing** (workset 6): eight handles, a north or west resize that shifts the children, the grid of 12 px with snapping, the alignment guides, the arrow keys, and the settings per browser.
    - **Nesting and un-nesting** (workset 6): every object except notes and junctions a container, the drop target highlighted, the bounds relative to the new container.
    - **The palette** (workset 7): Archi's groups in Archi's order limited to the viewpoint, a click at the default size or a drag at the drawn size, a new element as a compound of `createElement` and `addComponents`, the tool kept with Shift or a double click.
    - **Dragging from the model tree** (workset 8): elements placed 150 px apart and wrapped after 400 px, a relationship with its missing ends, a view as a reference, the connections of a dropped element unless the drop is a copy, into the container under the pointer.
    - **Deleting** (workset 9): Delete from View without a question, Delete from View (keep children), and Delete from Model with the question and the impact of the dry run; Undo as a restore.
    - **Order and position** (workset 10): Bring to Front, Bring Forward, Send to Back, Send Backward; Align Left, Center, Right, Top, Middle, Bottom; Match Width, Height, Size; Default Size (Ctrl+/), enabled as Archi enables them.
    - **Direct editing** (workset 11): a click on the label of the selected object, F2, or Rename edits an element's name, a group's name, a note's content, or a connection's relationship in place; a new object of the palette is named at once; a double click opens the Properties or the referenced view; the Main tab of groups, notes, and plain connections edits their name, documentation, and content (deferred from iteration 10).
    - **CI on GitHub** (workset 13, asked for by the user): the workflow runs on pull requests, daily, and by hand, no longer on pushes, with the assessment of which smoke runs GitHub still needs.
  - **Acceptance:**
    - **Playwright flows per interaction:** every workset that changed the GUI has its flow on an imported copy of Archisurance (`views.spec.ts`, `diagram-editing.spec.ts`), and `acceptance.spec.ts` edits a view in one flow: add from the palette and the tree, move, resize, nest, order, rename, delete, undo, and redo (workset 12).
    - **The export after the flows:** the edited copy's export is imported once more, which the app-api accepts only when Archi's model checker does; the round trips of the smoke suite cover every view operation (worksets 3 and 12).
    - **The conflict of two sessions on one object of a view:** the later move is refused with the message and the view is read again; the move goes through on the version read again (workset 12).
    - **The mutation budget:** every operation on one object, the five view operations among them, takes 0.23 to 0.54 s on Archisurance and on the large model of 197,051 triples ([measurements/iteration11-mutations.md](measurements/iteration11-mutations.md)); over the budget stay the restore of a deleted element with its relationships on the large model (1.11 s) and the duplicate of a view of about forty objects (1.2 s), as in iteration 9.
    - **The visual check:** the selection and the menu, the grid, the drop target, the palette with a tool in hand, a drop from the tree, and the direct editor, on the preview or on an imported copy on the smoke stack.
  - **Findings that the refinement did not foresee:**
    - **The stored places of a container's children may have gaps** (deletes and moves keep them, and the view read does not show them), so Order ▸ names every child of a changed container with its new place, where Archi moves one list entry (workset 10).
    - **A resized object kept the figure of its old size** until the view was read again; the scene now keeps what a figure was drawn from, and draws it again at the new size (workset 6).
    - **Rename from the context menu closed the editor at once,** because the menu gives the focus back when it closes; the editor opens once the menu has closed (workset 11).
    - **The virtualised tree pushes the Views folder out of sight** once a long folder is open, so a flow opens the view before the folders (workset 12).
    - **The large model imported at its full size in 67 s** against 109 s in iteration 9, with HealthyData's pages of up to 1000 items and the incremental validation (workset 12); the import at the capacity budget is [#94](https://github.com/SynArch-NL/WebArchi/issues/94).
  - **Deviations from Archi, recorded in the commit summaries:** Delete from Model always asks, with the impact of the dry run; the editor of a connection's label opens with F2 or Rename only; the editor takes the page's font; the ARM question on a drop or a new element in an element waits for iteration 12 with the other relationship dialogs.

#### Iteration 12: Connections, magic connector, and ARM

- **Goal:** draw relationships and connections as in Archi, including the tools that make Archi productive.
- **Contents:**
  - creating a connection from the palette, with immediate validity feedback from `core`;
  - **magic connector:** from an element to an existing element or to empty space, with a menu of valid types only;
  - connection to connection and junctions;
  - adding, moving, and deleting bendpoints, with the relative semantics;
  - reconnecting, inverting direction;
  - router per view (manual or Manhattan);
  - **ARM:** the dialog on nesting (new relationship or missing connection) and the model-wide ARM settings.
- **Archi sources:** `diagram/tools/MagicConnectionCreationTool`, `MagicConnectionModelFactory`, `diagram/policies/ArchimateDiagramConnectionPolicy`, `diagram/commands/{CreateDiagramArchimateConnectionWithDialogCommand,CreateNestedArchimateConnectionsWithDialogCommand,ReconnectDiagramConnectionCommand,InvertConnectionCommand,*Bendpoint*}`, `preferences/ConnectionsARMPreferencePage`, `DiagramModelUtils` (nested functions).
- **Acceptance:**
  - The cases from `ArchimateDiagramConnectionPolicyTests`, `DiagramModelUtilsNestedRelationsTests`, and `CreateDiagramArchimateConnectionWithDialogCommandTests` are translated and pass.
  - Invalid relationships cannot be created in the UI and are also rejected by the app-api.
- **Depends on:** 11.
- **Size:** L.
- **Refinement (2026-10-14):** twelve worksets. What shapes them:
  - **Reading and drawing connections is done; writing them is not.** The notation package routes connections along Archi's relative bendpoints, to connections, and by Manhattan, and hides nested connections; `core` has the relationship rules with the junction rules; the storage keeps bendpoints and the router. No operation changes a bendpoint, an end, a direction, or the router; `addComponents` adds connections for existing relationships only and refuses a connection from an object to itself; the engine's connect gesture of iteration 6 is never switched on, and the palette has no relationship tools.
  - **The rules in the client come from the app-api.** The web reads the installed rules from `GET /api/metamodel` and applies `core`'s functions to them for the immediate feedback; the relationships of the ends, which the junction rules and `hasDirectRelationship` need, come from the existing relations route. The app-api enforces the same rules on every operation (`AGENTS.md`: the web holds no truth of its own).
  - **New operations, each with its inverse:**
    - `setBendpoints`: the bendpoints of connections (Create, Move, and Delete Bendpoint, and Delete Bendpoints), one gesture one operation; inverse the old lists;
    - `setConnectionRouter`: the router of a view (Manual 0, Manhattan 2, `ConnectionRouterTypeCommand`); inverse the old value;
    - `reconnect`: an end of a connection to another object (`ReconnectDiagramConnectionCommand` with the propagation of `ArchimateDiagramConnectionPolicy`): the relationship's end changes in the model, the other connections of the relationship in this view follow when the concept differs, and in other views a connection moves to the first object of the new concept or is deleted with what is attached to it; the dry run gives the views affected; the inverse puts every end back exactly and restores what was deleted;
    - `invertRelationships`: the direction of relationships (`InvertConnectionCommand`), every connection in every view with its bendpoints reversed and their ends swapped; inverse the same operation;
    - `setArmSettings`: the ARM settings of the model.
    - A new connection is a compound of `createRelationship` and `addComponents`, as `CreateDiagramArchimateConnectionWithDialogCommand` creates both; `addComponents` takes Archi's connection rules (a plain connection needs a note, group, or view reference at an end; circular connections get Archi's three bendpoints).
  - **Archi's behaviour** (`diagram/tools/**`, `diagram/policies/**`, `diagram/commands/**`, `diagram/actions/**`, `preferences/Connection*`, `DiagramModelUtils`; Archi's own code, MIT; GEF's connection creation tool, bendpoint trackers, and draw2d's routers are EPL, and only their behaviour is rebuilt):
    - **the palette:** Relations holds the Magic Connector, the eleven relationship tools in Archi's order (hidden by the viewpoint), the specializations of relationships, and the Junction; View holds Note, Group, and Connection. A tool returns to selection after a connection unless kept with Shift or a double click;
    - **the rules:** a relationship starts from an element, a junction (one type per junction), or a relationship connection; ends are both ArchiMate and not both connections; a plain connection needs a note, group, or view reference at an end; circular connections are allowed and get three bendpoints;
    - **an existing relationship of the same type** between the same concepts brings Archi's dialog: Select references it, New creates another;
    - **the Magic Connector:** to an existing object, a menu of the valid types forward, a separator, and the valid types in reverse; to empty space, a group, or a note, a menu of the valid relationship types with the layers' element types below them (relationships first), or the reverse with Ctrl; the new element is placed with its top left at the click, named in place, as one "Create Element";
    - **bendpoints:** a creation handle at the middle of every segment and a move handle at every bendpoint, snapped to the grid unless Alt is held; a bendpoint dragged into line with its neighbours is deleted; Delete Bendpoints in the menu when the selection has any; no handles under Manhattan, whose stored bendpoints stay;
    - **reconnect:** the end handles of a selected connection, under the same rules; a warning when other views are affected;
    - **invert:** "Invert Connection Direction" in the menu when the reverse is valid;
    - **the router:** Connection Router ▸ Manual or Manhattan, and the view's properties; draw2d's FanRouter spreads straight connections between the same ends;
    - **ARM:** on a nesting into an element, a new element of the palette in an element, or a drop from the tree into an element, a dialog offers the valid relationship types of the settings from the parent to the child (several children: one row each); the missing connections of hidden relationships are added; the settings: implicit connections on, the three offers on, the offered types Composition, Aggregation, Assignment, Specialization, Realization, and Access, no reverse types, and all eleven types hidden.
  - **Where WebArchi differs from Archi's desktop:**
    - the ARM settings are the model's, as archi-analysis §4.4 decides, since they decide which connections the model's views show for everyone; they are stored as features of the model, which an `.archimate` file keeps and Archi ignores;
    - the reconnect warning comes from the dry run before the change, instead of Archi's undo after it;
    - the Magic Connector's polarity follows Archi's default, with Ctrl to swap; WebArchi has no preferences dialog yet;
    - Archi's ARM creates parent → connection for a relationship to the parent, which reverses that relationship in the model; WebArchi does not repeat that;
    - a drag out of an element adds the connections that the view lacks between the two (added later, [#604](https://github.com/SynArch-NL/WebArchi/issues/604); `archi-analysis.md` §4.4).
  - **The reference tests:** `ArchimateDiagramConnectionPolicyTests`, `CreateDiagramArchimateConnectionWithDialogCommandTests`, `InvertConnectionCommandTests`, `DiagramModelUtilsNestedRelationsTests`, the connection and nesting tests of `DiagramModelUtilsTests`, and `ExtendedConnectionBendpointTrackerTests`. Archi has no tests of the Magic Connector, the bendpoint commands, the router, or the ARM command.
  - **Not in this iteration:** the preferences dialog with the other connection preferences (anchors, line curves and jumps, label backgrounds; [#88](https://github.com/SynArch-NL/WebArchi/issues/88)); the Legend tool and Format Painter (iteration 13).
- **Result (done 2026-10-15, twelve worksets, commit summaries `commit-summary-iteration12-*.md`):**
  - **Delivered:**
    - **The connection rules in `core`, ported with Archi's tests** (workset 2): `isValidConnectionSource` and `isValidConnection` for plain connections, relationships, and connections to connections; the existing relationships of a type; the Magic Connector's menus; the bendpoints of a circular and of an inverted connection; and ARM's rules with Archi's defaults.
    - **The connection operations of a view** (workset 3): `addComponents` under the connection rules, with circular connections and their three bendpoints; `setBendpoints`; and `setConnectionRouter`. The restore of a deleted connection keeps its place at its target.
    - **The connection operations of the model** (workset 4): `reconnect` with Archi's propagation to this and the other views, the affected views from the dry run, and an exact inverse; `invertRelationships` in every view; and the ARM settings as features of the model (`setArmSettings`), which the model's read model answers and the scene honours.
    - **Drawing connections** (workset 5): the relationship tools and the Connection tool of the palette, click and click or a drag, the target highlighted and the "not allowed" pointer from the installed rules, and Archi's question for an existing relationship of the type.
    - **The Magic Connector** (workset 6): to an existing object forward and in reverse, and to empty space, a group, or a note, relationships first or elements first with Ctrl, a new element named in place in one "Create Element".
    - **Bendpoints** (workset 7): Archi's handles, a drag that creates or moves one on the grid, a drag into line that deletes one, and Delete Bendpoints; none under Manhattan.
    - **Reconnect and invert** (workset 8): a drag of an end handle under the rules, with Archi's warning from the dry run when other views are affected, and Invert Connection Direction.
    - **The router** (workset 9): Connection Router ▸ Manual or Manhattan in the menu and the view's Appearance tab, and draw2d's FanRouter rebuilt from its behaviour, checked against Archi's images of a new reference model.
    - **ARM** (workset 10): Archi's dialog for one child or several after a move, a new element of the palette, or a drop from the tree into an element, the missing connections of hidden relationships, all in the edit of the nesting, and the ARM settings in the model's properties.
  - **Acceptance:**
    - **The cases of Archi's tests:** `ArchimateDiagramConnectionPolicyTests`, `DiagramModelUtilsNestedRelationsTests`, `CreateDiagramArchimateConnectionWithDialogCommandTests`, `InvertConnectionCommandTests`, the connection and nesting tests of `DiagramModelUtilsTests`, and `ExtendedConnectionBendpointTrackerTests` are translated and pass (workset 2).
    - **Invalid relationships cannot be made:**
      - The UI offers no invalid relationship. The palette tools, the Magic Connector, a reconnect, Invert, and ARM all take the installed rules.
      - The app-api refuses one with 400 `InvalidRelationship` or `InvalidConnection` on every operation (worksets 3 to 5 and 10).
    - **Playwright flows per interaction:**
      - every workset that changed the GUI has its flow on an imported copy of Archisurance (`connections.spec.ts`, `arm.spec.ts`);
      - `acceptance.spec.ts` edits connections in one flow, each step undone in turn, with the export checked by Archi's checker (workset 11).
    - **The conflict of two sessions on one connection:** the later bend is refused with the message, and the view is read again; the bendpoint moves on the version read again (workset 11).
    - **The mutation budget:** every connection operation takes 0.23 to 0.65 s at the median on Archisurance and on the large model ([measurements/iteration12-mutations.md](measurements/iteration12-mutations.md)). Over the budget stay the restore of a large delete and the duplicate of a view, as in iteration 11. Both were slower in this iteration's runs, which varied by up to 50% between them. Measured alone and in turn with iteration 11 on the same machine, the restore is as fast as before; the machine had grown slower ([measurements/iteration12-restore.md](measurements/iteration12-restore.md)).
    - **The pixel comparison** covers the fan router's model as well: every view within the tolerance, and every fan where Archi draws it (workset 9).
  - **Findings that the refinement did not foresee:**
    - **A restored connection could take a place at its target that another connection had,** which the view read refused. The restore now places it after the stored ones (workset 3).
    - **Archi's FanRouter keys a fan on the anchors of its ends.** With Archi's defaults those are the same for every connection of a component, a junction's included, so a fan forms at a junction and from a note too. Its order is the order in which GEF adds the connections' figures, an object's children first and its target connections in their own order, which a view's own order does not give (workset 9).
    - **GEF gives a connection that bends only in a fan** a creation handle on each segment that adds the first bendpoint, and no move handle (workset 9).
    - **A connection between an object and its nested child is hidden** by Archi whenever it is a plain connection, so a fan between them never shows with Archi's defaults (workset 9).
    - **The Accept–Valuate connection of the Layered View is too short** for its creation handles to stand apart from its end handles, so the flows bend longer connections (workset 9).
  - **Deviations from Archi, recorded in the commit summaries:**
    - the ARM settings are the model's;
    - the reconnect warning comes from the dry run, before the change;
    - a fan keeps the order of the view as read, where Archi's order changes with the history of a session;
    - the connection between the parent and a relationship goes in the relationship's direction;
    - the "Child Element" column of the ARM dialog always names the child;
    - a new element of the palette appears once the ARM dialog is answered.

#### Iteration 13: Formatting and presentation

- **Goal:** full control over the display, equal to Archi.
- **Contents:**
  - **Appearance tab:** fill, line, font, colour, transparency, gradient, text alignment and position, border type, icon colour and visibility;
  - **Label tab:** label expression editor with a preview;
  - **Figure tab:** figure type 0 or 1;
  - **Image tab:** basics without upload; uploading follows in iteration 15;
  - **Legend** creation and configuration;
  - **format painter**;
  - **defaults:** default figures per element type and colours, as user or model settings according to the decision in this iteration.
- **Archi sources:** `propertysections/**` (46 sections), `diagram/actions/{FillColor,LineColor,Font,…}Action`, `diagram/commands/*Command` (formatting), `diagram/tools/FormatPainter*`, `preferences/{Appearance,Colours,Fonts,DiagramFigures,Legend}PreferencePage`, `figures/diagram/Legend*`.
- **Acceptance:**
  - Every formatting property survives the round trip to `.archimate` and is displayed the same by Archi.
  - Visual regression on the kitchen sink model.
- **Depends on:** 12.
- **Size:** L.
- **Refinement (2026-10-15):** twelve worksets. What shapes them:
  - **Reading and drawing formats is done; writing them is not.** The model keeps every formatting attribute and feature, the RDF mapping stores them, and the notation package draws them as Archi does: fill, gradient, opacity, derived line colours, line styles, fonts, text alignment and position, icon colour and visibility, both figures of every element, images and their positions, border types, connection line styles and labels. `core` renders label expressions with Archi's renderers. The properties panel shows the Appearance, Label, Figure, and Image tabs, read-only. No operation changes a format, `addComponents` takes a new component's attributes unchecked, the web never renders a label preview, legends are drawn as the notes they are stored on, and there is no Format Painter and no default of a new object other than Archi's inbuilt ones.
  - **New operations, each with its inverse:**
    - `setFormat`: the formats of a diagram component, any of: fill colour, fill opacity, gradient, line colour, derived line colour, line width, line opacity, line style, icon colour, font, font colour, text alignment, text position, border type, border colour, the connection's line style and arrows, Show Label, label position and offset, Hide arrowheads, the figure, Show Icon, the image source, an image of the model, its position, and the legend options. A value at its default removes the attribute or feature, as Archi stores it. A value that the component does not have (Archi's UI providers: a junction has no font, an image no fill colour, a legend no label expression) is 400 `NotApplicable`; a value out of its range is 400 `InvalidFormat`. The inverse sets the old values of the same formats. A multi-selection is one compound, as Archi's sections make one `CompoundCommand`;
    - `setLabelExpression`: the label expression of a component or a folder (`LabelRendererSection`, `FeatureCommand`); inverse the old one;
    - `setAppearanceDefaults`: the model's appearance defaults (below).
    - `addComponents` checks the formats of a new component as `setFormat` does.
  - **Two reads:** the label preview, a light GET that renders an expression for a component as the view would show it; and the model's images, their paths and sizes, for the Image tab's gallery.
  - **Archi's behaviour** (`propertysections/**`, `diagram/commands/**`, `diagram/tools/FormatPainter*`, `diagram/figures/diagram/Legend*`, `ui/factory/**`, `ui/ColorFactory`, `ui/FontFactory`, `preferences/**`; Archi's own code, MIT; SWT's colour and font dialogs are rebuilt as web controls):
    - **the tabs:** Main, Legend, Properties, Analysis, Appearance, Label, Figure, Image; a section shows only when every selected component exposes its format, shows the first one's value, and applies an edit to all of them as one undo step;
    - **the colour chooser:** a colour, "Default" (the inbuilt colour, stored as nothing), and for an object's line colour "Derive from fill colour" (on by default), which blanks and disables the colour; colours as `#rrggbb`;
    - **the font:** Archi's font dialog sets the font and its colour together, and a font equal to the default view font, Segoe UI 9, is stored as nothing, as is the colour black; fonts are SWT's `FontData` strings, of which WebArchi writes the short form `1|Arial|11.0|1|`, which Archi reads on every platform;
    - **the Figure tab:** two previews of the element's figures, hidden when the selection mixes element classes; every element but a junction has two;
    - **the Image tab:** Show Icon, the image source (From Specialization or Custom), an image chosen from those the model holds (`ImageManagerDialog`, without "Open from File..."), Remove Image, and the position; Reset Image Aspect Ratio in Position ▸ for an image object, or an object whose image fills it;
    - **the Label tab:** the expression in a multi-line field, saved when it loses the focus, for components and folders;
    - **the Format Painter:** a tool of the palette's first group, empty or primed; a click on an object or connection takes its format, a click on another paints it as one "Format Painter" command, with the twelve formats of an object and the five of a connection that `FormatPainterTool` copies, each only where the target has it; a double click on the tool or the empty view clears it;
    - **legends:** a note with the feature `legend`, made by the Legend tool of the palette's View group at 210 × 320, named "Legend"; it lists the elements and relationships of the view, and their specializations, with their icons, sorted by category or name, in columns of a number of rows, coloured by Archi's colours, the model's, or none; the Legend tab edits the options; Default Size fits the legend to its entries;
    - **the defaults of a new object:** Archi's preferences give new objects their figure, fill colour, line colour, and derived line colour.
  - **Where WebArchi differs from Archi's desktop:**
    - **the appearance defaults are the model's:** a default fill colour per element class and for notes, groups, and legends, the element and connection line colours, the derived line colours, and a default figure per element class, stored as features of the model, which an `.archimate` file keeps and Archi ignores. They give a new object explicit values, as Archi does with "Save the default colours for elements in the model file", so that an object without a colour stays Archi's inbuilt colour, and Archi shows an exported model as WebArchi does. They are the colours of a legend's "User" scheme. Archi keeps them in the preferences of each workspace, which would show one model differently to every user;
    - **the legend's custom labels, the default font, gradient, and size, and the word wrap** wait for a preferences dialog ([#88](https://github.com/SynArch-NL/WebArchi/issues/88)); WebArchi uses Archi's defaults;
    - **the formatting actions of Archi's Edit menu** (Fill Colour..., Font..., Text Alignment ▸, Text Position ▸) wait for a menu bar, which WebArchi does not have; the Appearance tab sets the same formats;
    - **the Label tab shows a preview** of the label, which Archi does not;
    - **the Format Painter copies an image only within its model:** Archi copies the image's bytes into another model's archive.
  - **The reference tests:** `FormatPainterToolTests`, `FormatPainterInfoTests`, `LegendOptionsTests`, `FeatureOptionsTests`, `DiagramModelNoteTests` (legends), `NoteUIProviderTests`, `AllArchiMateElementUIProviderTests` and `AbstractGraphicalObjectUIProviderTests` (the exposed formats and defaults), `FigureImagePreviewFactoryTests`, `ArchimateDiagramModelFactoryTests`, `ColorFactoryTests`, `FontFactoryTests`, `DiagramModelObjectTests`, `DiagramModelArchimateObjectTests`, and `DiagramModelImageTests`. Archi has no tests of the property sections, the legend's layout, or Reset Image Aspect Ratio.
  - **The visual check:** a new reference model, formatted through the operations and exported, drawn by Archi 5.5's command line, and compared with the workbench as the other reference models are; legends need an image from Archi 5.10, which draws them (the README of the reference images).
  - **Not in this iteration:** uploading an image (iteration 15); a preferences dialog ([#88](https://github.com/SynArch-NL/WebArchi/issues/88)).
- **Result (done 2026-10-15, twelve worksets, commit summaries `commit-summary-iteration13-*.md`):**
  - **Delivered:**
    - **The formatting rules in `core`, ported with Archi's tests** (workset 2): which component has which format (the UI providers' exposed features, `hasIcon`, `hasAlternateFigure`, a legend's hidden features), the values with their encodings, ranges, and defaults, fonts as SWT's `FontData` strings, the Format Painter's rules, the legend options, the defaults of a new component under the model's appearance defaults, and Reset Image Aspect Ratio.
    - **The format operations** (workset 3): `setFormat`, `setLabelExpression` for components and folders, and `setAppearanceDefaults`, each with its inverse; `addComponents` checks the formats of new components; the label preview and the model's images as reads.
    - **The Appearance tab** of objects (workset 4) and of connections and junctions (workset 5): Archi's colour chooser with Default and Derive from fill colour, gradients, opacities, line colours, widths, and styles, icon colour, text alignment and position, the font dialog with the font colour, border types, an image's border colour, Show Label, label position and offset, the lines and arrows of a plain connection, Hide arrowheads; a multi-selection as one undo step; the direct editor in the figure's font.
    - **The Label tab** (workset 6): the expression with a preview of the label, for components and folders.
    - **The Figure and Image tabs** (workset 7): the two figures as previews; Show Icon, the image source, an image of the model from its gallery, Remove Image, the position; Reset Image Aspect Ratio.
    - **The Format Painter** (workset 8): the palette tool, empty or primed, with Archi's cursor in the source's colour.
    - **Legends** (workset 9): drawn as Archi 5.10 draws them, with the fills of Archi's icon delegates; the Legend tool, the Legend tab, and Default Size fitted to the entries.
    - **The model's appearance defaults** (workset 10): the Colours and Figures tabs of the model's properties, given to every new object and connection of the palette, the Magic Connector, a drawn connection, and a drop from the tree, with the size of the default figure.
  - **Acceptance:**
    - **The cases of Archi's tests:** `FormatPainterToolTests`, `FormatPainterInfoTests`, `LegendOptionsTests`, `FeatureOptionsTests`, the legend tests of `DiagramModelNoteTests`, `NoteUIProviderTests`, `AllArchiMateElementUIProviderTests`, `FigureImagePreviewFactoryTests`, `ArchimateDiagramModelFactoryTests`, `FontFactoryTests`, and `DiagramModelObjectTests` are translated and pass (workset 2 and later). `ColorFactoryTests` tests Archi's preferences, which WebArchi keeps in the model instead (`appearance-defaults.test.ts`).
    - **Every formatting property survives the round trip and is displayed the same by Archi:** a new reference model, formatted through WebArchi's own operations and exported, is drawn by Archi 5.5's command line and compared with the workbench, as the other reference models are; all 38 views are within the tolerance (workset 11, [measurements/iteration08-archi-images.md](measurements/iteration08-archi-images.md)). After every Playwright flow of the iteration, the export passes Archi's checker.
    - **Visual regression on the kitchen sink:** its views are unchanged to the hundredth, but for its Appearance view, whose legend Archi 5.5 draws as an empty note and WebArchi with its entries.
    - **Playwright flows per tab and tool** (`formatting.spec.ts`, nine flows), and the conflict of two sessions on one format (`acceptance.spec.ts`, workset 11).
    - **The mutation budget:** every format operation takes 0.19 to 0.40 s at the median on Archisurance and on the large model ([measurements/iteration13-mutations.md](measurements/iteration13-mutations.md)).
  - **Findings that the refinement did not foresee:**
    - **Default Size gave every object its class's default size.** Archi's figure default size is the image's for an image object and for an object that its image fills, and fits a container's children; Default Size and a size of -1 now share it (workset 9).
    - **A component with a contained object without its class failed with 500;** the app-api now refuses it with 400 (workset 9).
    - **New notes and groupings were centred** where Archi's factory aligns them to the left (workset 10).
    - **A connection's label at its source or target sat on the wrong side of the line,** which the comparison with Archi's images of the formatting model showed; it is placed as draw2d's `ConnectionEndpointLocator` places it now (workset 11).
    - **A legend's icons need the fills of each icon delegate,** not a rule for closed shapes (workset 9).
  - **Deviations from Archi, recorded in the commit summaries:**
    - the appearance defaults are the model's, given to new components as explicit values;
    - the Label tab shows a preview;
    - the Format Painter copies an image only within its model;
    - a legend's custom labels and the defaults of new legends wait for the preferences dialog ([#88](https://github.com/SynArch-NL/WebArchi/issues/88));
    - the formatting actions of Archi's Edit menu wait for a menu bar.
  - **Afterwards:** the user dropped the image of legends from Archi 5.10, to compare their drawing with Archi's (2026-11-09, with the move to issues, [#65](https://github.com/SynArch-NL/WebArchi/issues/65)).

#### Iteration 14: Copy, paste, generate view, and find (milestone M2)

- **Goal:** the productivity features that make an editor complete.
- **Contents:**
  - **Copy, cut, and paste** within a view, between views, and between models, with Archi's snapshot semantics (archi-analysis §4.6) as one app-api operation;
  - **Paste Special**;
  - **Generate view** with automatic layout (improve: ELK instead of Archi's grid);
  - **find/replace** in model and view;
  - **select actions:** "Select in Model Tree" and "Select Objects of Same Type";
  - **quick add**;
  - **copy as image** to the clipboard.
- **Archi sources:** `diagram/actions/CopySnapshot`, `PasteAction`, `PasteSpecialAction`, `tools/GenerateView*`, `ui/findreplace/**`, `*FindReplaceProvider`, `diagram/actions/Select*`, `NewElementHandler`.
- **Acceptance:**
  - The cases from `CopySnapshotTests` pass.
  - Pasting into another model creates copies with new IDs.
  - Generated views have no overlapping elements.
- **Depends on:** 13.
- **Size:** L.
- **Milestone M2:** Editor MVP.
- **Refinement (2026-10-15):** ten worksets. What shapes them:
  - **What exists and what does not.** The view editor selects everything with Ctrl+A and has Select in Model Tree for the first selected concept; Cut, Copy, Paste, and Select Objects of Same Type are in the view's menu, disabled. The tree's Cut and Paste move objects between folders, as Archi's do, and Duplicate copies elements and views (`duplicate`, with Archi's " (copy)" and new IDs). `addComponents` adds components with their nested children and connections under the rules; the client gives every new ID and the model's appearance defaults. The model's search (`GET /search`) follows Archi's tree filter, not its find. The notation package draws a whole view as a standalone SVG or PNG (`sceneSvgDocument`, the Export menu). The view read model carries the concepts' notation, not their documentation, properties, or features. No operation copies between models, writes an image or a specialization of another model, or generates a view, and no package has a layout library.
  - **The snapshot is a read, the paste one operation.** Archi's copy freezes a copy of the selected objects and their concepts (`CopySnapshot`), so that editing or deleting the originals does not change what is pasted. A snapshot kept by the app-api would be state outside the models, so the app-api answers it as a light read and the web keeps it; `docs/archi-analysis.md` §4.6 named "snapshot IDs", which this replaces.
  - **New reads and operations:**
    - the snapshot of a selection: the top-level objects with their nested children, the connections between the copied objects and to copied connections, the concepts in full (name, documentation, properties, features, specialization), the images they use, and the view's class;
    - `paste`: a snapshot into a view of the same model or of another, at an offset. The app-api decides as Archi does, for the whole paste, between references to the concepts and copies of them: copies when the target is another model, when a concept no longer exists, or when the target view already shows one of them; Paste Special takes references or copies as asked. Copies get new IDs, Archi's " (copy)" for elements within the same model, and the default folder of their type; the relationships between copied elements are copied too. Into another model, a specialization is matched by name and concept type or copied, and an image is copied with its bytes. A view reference to a view outside the target model is left out, with its connections. The answer names the pasted top-level objects; the inverse deletes what the paste added;
    - `generateView`: a view for elements, with the elements related to them, the connections, a viewpoint, a name, and an automatic layout; the inverse deletes the view;
    - the find of the tree: a light read that answers the matches of a name in the order of the model tree, or the next one from an object, forward or backward.

    Replace and Replace All are `rename` and `setContent`, one compound for Replace All. Cut is the snapshot and a Delete from View. Quick Add is the palette's creation.
  - **Archi's behaviour** (`diagram/actions/{CopyAction,CutAction,PasteAction,PasteSpecialAction,CopySnapshot,SelectAllAction,SelectElementInTreeAction,SelectSameObjectTypeAction,GenerateViewAction,NewElementHandler,ExportAsImageToClipboardAction,FindReplaceAction}`, `ui/LocalClipboard`, `tools/GenerateView*`, `ui/findreplace/**`, `diagram/DiagramEditorFindReplaceProvider`, `views/tree/TreeModelViewerFindReplaceProvider`, `views/tree/TreeModelCutAndPaste`; Archi's own code, MIT; Eclipse's `SearchPattern`, which filters Quick Add, is EPL, and only its behaviour is rebuilt):
    - **copy:** Copy and Cut in the view's menu and Ctrl+C and Ctrl+X, enabled when an object is selected; the snapshot holds the top-level selected objects, each with all its nested children, and every connection between copied objects, whether selected or not, also to a copied connection; a selected connection with an end outside the copy is left out. Cut copies and then deletes the selected objects from the view, as one "Cut";
    - **paste:** Paste and Paste Special (Ctrl+V and Ctrl+Shift+V) in a view of the same class; the objects go into the view itself, the top left of the copied set at the last point pressed in the view, or else the copy's own place moved by 10, 20, 30... with every paste of the snapshot; the pasted top-level objects are selected; one "Paste" in the undo history. Paste Special follows a preference with two values: always a reference (Archi's default) or always a duplicate;
    - **the tree:** Cut and Paste move, as WebArchi already does; the tree has no Copy, and Duplicate is the tree's copy. One clipboard: a copy in a view replaces a cut in the tree;
    - **Generate View For...** (Ctrl+G, in the menus of the tree and the view): the selected elements of one model; a dialog with the viewpoints that allow every selected element, the name "Generated View for <first element>", and "Add all available connections", the last viewpoint and the option remembered; the selected elements and the elements related to them in either direction that the viewpoint allows (the ends of a related relationship, one level); connections for the relationships that touch a selected element, or all of them, and for relationships to connections; the view in the top-level Views folder, opened; one "Generate View";
    - **find/replace** (Ctrl+F): a modeless dialog with Find, Replace With, the direction, Case Sensitive, Whole Word, Include Folders, and Include Relations, and Find, Find All, Replace, and Replace All; names only, and the text of notes in a view; a literal match, the whole word between word boundaries; Replace replaces every occurrence in the name; in the tree, the elements, views, and the model, relationships and user folders when asked, in the tree's sorted order without wrapping around; in a view, its objects in their order with each object's connections after it, wrapping around; "Not Found" when there is no match; one "Rename" or "Replace Text" per Replace All;
    - **the select actions:** Select in Model Tree selects the concepts of the selected objects and connections, the views of view references, and the view itself from its background, all at once; Select Objects of Same Type selects every object and connection of the view of a selected class (the concept's class, or the diagram object's), nested ones too, when there is more than one; Select All selects every object, nested ones too, and every connection;
    - **Quick Add** (Shift+A with the pointer over the view): a popup at the pointer with a filter and the element types in the palette's order that the viewpoint allows, a Junction, and Note, Group, and Legend; the filter matches a part of the name, `*` and `?`, and camel case; the new object goes into the container under the pointer with its top left there, named in place, ARM's question when it lands in an element; one "Create Element";
    - **Copy As Image to Clipboard** (Ctrl+Shift+C, after Copy in the view's menu): the whole view at 100% with a margin of 10, whatever the selection and zoom.
  - **Where WebArchi differs from Archi's desktop:**
    - **the clipboard is WebArchi's own,** kept in the browser so that another tab can paste into another model; Archi's clipboard is lost when anything else is copied; WebArchi's lasts until the next Copy or Cut;
    - **Paste Special asks** which of the preference's two values to apply, the last answer chosen, kept per browser, since WebArchi has no preferences dialog yet; Archi pastes at once with the preference;
    - **a pasted object takes the position it had when it was copied;** Archi takes the original's position at the time of the paste, and a cut nested child's position relative to its old parent;
    - **a concept that no longer exists is copied, also under Paste Special's "reference",** where Archi refers to the deleted concept;
    - **find/replace searches the open model:** a workbench holds one model, so the scope of Archi's "Selected Model" and "All Models" is the model; and **Whole Word applies to Replace too,** which in Archi replaces every occurrence of the text;
    - **Find/Replace... is in the menus of the tree and the view,** since WebArchi has no Edit menu;
    - **Generate View lays the view out with ELK** (`elkjs`, EPL-2.0 or GPL-3.0-or-later, used unmodified as a library, `docs/technology-choices.md`): its layered algorithm along the relationships, the objects at their default sizes on the grid, so that no two objects overlap; Archi places the selected elements in a column and the related ones in columns of nine, where a grouping overlaps its neighbours;
    - **Copy As Image writes a PNG** through the browser's clipboard, which a page has only in a secure context (localhost or HTTPS): on the preview over the local network the action is disabled, and the Export menu saves the image.
  - **The reference tests:** `CopySnapshotTests` (with `testCopySnapshot.archimate`), `AbstractFindReplaceProviderTests`, `DiagramEditorFindReplaceProviderTests`, and `TreeModelViewerFindReplaceProviderTests` (with `testFindReplace.archimate` and Archisurance), and `SelectAllActionTests`. Archi has no tests of Paste Special, the tree's paste, Generate View, the select actions but Select All, Quick Add, or the clipboard image.
  - **Not in this iteration:** the preferences dialog ([#88](https://github.com/SynArch-NL/WebArchi/issues/88)); copying in the tree, which Archi does not have; pasting into another view class (sketch and canvas wait for iteration 19).
- **Result (done 2026-10-16, ten worksets, commit summaries `commit-summary-iteration14-*.md`):**
  - **Delivered:**
    - **The rules in `core`, ported with Archi's tests** (workset 2): the copy snapshot and the paste's choice between references and copies, with its names, offsets, and anchor; find and replace, with the order of a view and of the model tree; Select Objects of Same Type and Select in Model Tree; the content of a generated view; and Quick Add's entries and filter.
    - **The snapshot read and the `paste` operation** (workset 3): references or copies, new IDs, " (copy)", the default folders, specializations matched or copied and images copied into another model, view references to another model left out, the pasted objects in the answer, and the inverse.
    - **Copy, Cut, Paste, and Paste Special in a view** (workset 4): WebArchi's clipboard, shared by the browser's tabs, the last point pressed and the steps of 10, the pasted objects selected, Cut as one "Cut", and Paste Special's question.
    - **Generate View** (workset 5): the `generateView` operation, laid out by ELK's layered algorithm on the grid, and its dialog from the model tree and the view (Ctrl+G), with the viewpoints and the remembered choice.
    - **Find/Replace** (workset 6): the find read of the model tree in its order, the modeless dialog (Ctrl+F, and the menus of the tree and the view), and Find, Find All, Replace, and Replace All in the tree and in a view, Replace All as one edit.
    - **The select actions and Copy As Image to Clipboard** (workset 7): Select in Model Tree for the whole selection, Select Objects of Same Type, and the whole view as a PNG on the browser's clipboard (Ctrl+Shift+C).
    - **Quick Add** (workset 8): the popup at the pointer (Shift+A) with its filter, and the chosen entry created as the palette creates it, with ARM and its name edited in place.
  - **Acceptance:**
    - **The cases of Archi's tests:** `CopySnapshotTests` (in `core`, and through the snapshot read and `paste`, on Archisurance and `testCopySnapshot.archimate`), `AbstractFindReplaceProviderTests`, `DiagramEditorFindReplaceProviderTests`, `TreeModelViewerFindReplaceProviderTests` (in `core` and through the find read, on `testFindReplace.archimate` and Archisurance), and `SelectAllActionTests` pass. Archi has no tests of Paste Special, Generate View, the other select actions, Quick Add, or the clipboard image; WebArchi's own tests cover them.
    - **A paste into another model** makes copies with new IDs, matches or copies their specializations, and copies their images (workset 3).
    - **Generated views without overlap:** the views of Archisurance's six busiest elements, alone and together, random graphs of up to 30 objects (fast-check), and the views of the busiest element of Archisurance and of the large model in every run of the measurement (workset 9).
    - **A Playwright flow of every feature,** with the export checked by Archi's checker after each one that edits: `clipboard.spec.ts`, `generate-view.spec.ts`, `find-replace.spec.ts`, `select-actions.spec.ts`, and `quick-add.spec.ts`; and the conflict of two browser sessions on a Replace All (`acceptance.spec.ts`).
    - **The mutation budget** ([measurements/iteration14-mutations.md](measurements/iteration14-mutations.md)): over the three runs of the iteration, a paste of one object takes 0.19 to 0.46 s at the median, a generated view 0.67 to 0.75 s, and a Replace All, a compound of renames, 0.21 to 0.37 s for ten. A paste of a whole view is around or over the budget: as references 0.90 to 1.60 s, as copies 1.40 to 2.79 s, as the duplicate of a view is, which the user accepted on 2026-10-16.
    - **The golden images:** all 38 views of the four reference models are within the tolerance against Archi 5.5's images, with the shares of iteration 13; this iteration changed nothing in the drawing.
  - **Findings that the refinement did not foresee:**
    - **A paste read every new resource back** through the overlay, 82 calls for a view as copies; the overlay now knows the subjects that a change creates, and a paste makes 24 (workset 3).
    - **A replace could overwrite a rename made meanwhile by someone else,** as it read the names before the versions, and the single Replace in the tree took the name from the tree as it was last read; a replace now reads the versions first (workset 9).
    - **Replace All is limited to 1000 changes,** the most operations that one compound edit holds; with more matches it changes nothing and says so (workset 6).
    - **A paste right after a copy found the clipboard still empty,** since the snapshot of a copy is a read of the app-api; a paste now waits for a copy that is being read, as Archi's copy is done before a paste can start (workset 4).
  - **Deviations from Archi, recorded in the commit summaries:**
    - the clipboard is WebArchi's own and lasts until the next Copy or Cut; Paste Special asks which of the preference's values to apply; a pasted object takes the position it had when it was copied; a concept that no longer exists is copied;
    - Generate View lays the view out with ELK, so that no two objects overlap;
    - find/replace searches the open model, Whole Word applies to Replace, the replacement is inserted as typed, the dialog acts on the part from which it was opened last, and Find/Replace... is in the context menus;
    - Copy As Image is disabled outside a secure context, and its image is at 100% of the view's coordinates;
    - Quick Add finds its container as the palette does.
  - **Afterwards:** the pull request of iteration 14 was merged on 2026-10-16 ([#18](https://github.com/SynArch-NL/WebArchi/pull/18)); the image of legends was dropped (iteration 13).

### Phase D: Parity with Archi (milestone M3)

#### Iteration 15: Specializations, Properties Manager, and images (decision K)

- **Goal:** manage what a model shares across its objects: its specializations, its property keys, and its images.
- **Contents:**
  - **Managing specializations:** name, concept type, and image; specializations in the palette.
  - **Properties Manager:** rename and delete property keys model-wide.
  - **Uploading and managing images** (image manager), also for image objects and specializations. Image storage follows decision K ([ADR-0007](adr/0007-rdf-mapping-of-models.md)).
  - **Images** in `.archimate` archives, round trip.
- **Archi sources:** `tools/ProfilesManagerDialog`, `propertysections/{SpecializationSection,ImageChooserSection,ImageManagerDialog,UserPropertiesManagerDialog}`, `ArchiveManager`.
- **Acceptance** (set at the refinement, since the plan named none):
  - Archi's test cases of the parts that Archi tests pass: the specializations of `ArchimateModelUtilsTests` and `ProfileTests`, the archive manager of `ArchiveManagerTests` (bytes kept once, unsupported files refused, a new path when one is taken), and the scaled sizes of `ImageFactoryTests`.
  - A model with uploaded images (PNG and SVG), specializations with images, and renamed and deleted property keys exports as an archive that Archi's checker accepts, and imports again equal, with byte-equal images.
  - The Playwright flow of every manager and of the upload, with the export checked after each.
- **Depends on:** 14.
- **Size:** M in the plan; L after the refinement, with ten worksets.
- **Refinement (2026-10-16):** ten worksets. What shapes them:
  - **What exists and what does not.**
    - **Storage:** specializations (`mdl:Profile`), user properties (`mdl:Property`), and images (`mdl:Image`, SVG as text and other images as bytes, at most 2 MiB) are stored, imported, and exported, and their shapes are installed; nothing in the semantic assets changes.
    - **The app-api:** a concept gets or loses a specialization (`setSpecialization`), and an element or relationship is created with one; the properties of one object are edited by six operations; an object shows an image that the model holds (`setFormat`); a paste into another model matches or copies specializations and copies images. No operation creates, changes, or deletes a specialization, renames or deletes a property key across the model, or adds or deletes an image. A specialization has no version and is no operation target; the model's read lists the specializations without their usage. The images read lists every image that the model holds; the export writes only the images in use, as Archi saves. A paste names an image whose path is taken `images/id-…`, not in Archi's form.
    - **The web:** the specialization combo of the Main tab, the Specializations group of the palette and New ▸ (with the icon of the class), the Properties tab of the model, folders, concepts, and views, and the image gallery with the model's own images. There is no Specializations Manager, Properties Manager, upload, or Manage... button, and the properties of a group, note, image, or plain connection are shown read-only.
  - **New reads and operations:**
    - `addImage`: the bytes of an image under a new path in Archi's form (`images/_` and 22 characters, with the file's extension), or, when the model holds the same bytes, no change and that path, as `ArchiveManager.addByteContentEntry` keeps bytes once; `deleteImage` for an image that no object uses. Each is the inverse of the other. The images read says whether each image is used.
    - `createProfile`, `setProfile` (name, concept type, image), and `deleteProfile`, on a specialization addressed by its Archi ID with a version of its own. The concepts of a deleted specialization lose it, and its inverse gives it back to them. The specializations read answers each with its usage, as the manager's Instances column shows it.
    - `changePropertyKeys`: renames and deletes of keys across the model's user properties, as one edit; its inverse sets the earlier lists of properties back. The property keys read answers each key with its usage.
    - The managers' OK is one compound of these operations ("Change Specializations"), or one `changePropertyKeys` ("Change Properties"); Set Image with a new file is the compound of `addImage` and `setFormat` or `setProfile`.
  - **Archi's behaviour** (`tools/ProfilesManagerDialog`, `propertysections/{SpecializationSection,UserPropertiesSection,UserPropertiesManagerDialog,ImageChooserSection,ImageManagerDialog,IconSection,ImageSourceSection,DiagramModelImageSection}`, `model/impl/ArchiveManager`, `model/commands/SetProfileCommand`, `diagram/ArchimateDiagramEditorPalette`, `views/tree/actions/TreeModelViewActionFactory`, `ui/ImageFactory`, `model/util/ArchimateModelUtils`; Archi's own code, MIT):
    - **the Specializations Manager** (Tools ▸ Specializations Manager, and " ... " beside the Main tab's specialization): a working copy of the specializations, sorted by name; the columns Name, Restricted To, and Instances (empty when unused); New makes "Specialization N" of the default type (Business Actor, or the class of the selected concept) and edits its name; a name is accepted when it differs only in case, or when it is not blank and no other specialization of the type has it, ignoring case, and refused silently otherwise; the type is chosen from the elements, relationships, and Junction, sorted by name, and cannot change while a concept uses the specialization; only element types but Junction can have an image, and a change to another type removes it; Delete asks always ("Are you sure you want to delete these entries?"); Image... chooses or removes the image of the selected rows, with a preview of 100 pixels; OK applies everything as one "Change Specializations", and a deleted specialization is taken from its concepts;
    - **the Specialization combo:** "(none)" and the specializations of the first selected concept's class, by name, one "Set Specialization"; concepts of another class are skipped;
    - **the palette and New ▸:** the Specializations group after the View group, elements (by viewpoint) and then relationships, each by name; an element's entry shows the specialization's image fitted into 16 pixels, or the class's icon; a new element is named after its specialization;
    - **the Properties Manager** (Tools ▸ Properties Manager, and Manage... in the Properties tab): every property key of the model with its usage, sorted ignoring case; New Name edits a key, Delete removes keys without a question; OK renames first and then deletes, per property, as one "Change Properties"; a rename onto an existing key merges them;
    - **the image gallery** ("My Images", from the Image tab, an image object's Main tab, and the Specializations Manager): the open models with images and "Open from File..." (PNG, JPG, JPEG, GIF, TIF, TIFF, BMP, ICO, SVG); a model's images in use, the smallest first; the Image tab's preview takes a dropped file, and a double click chooses; an image of another model is copied with its bytes;
    - **the archive:** bytes that are there already keep their path; a path in use gets a new name of Archi's form; only the images in use are saved, as a zip with `model.xml`, and a model without images is saved as plain XML.
  - **Where WebArchi differs from Archi's desktop:**
    - **the managers are in the model tree's menu,** after Generate View For..., where Archi's Tools menu has them, since WebArchi has no menu bar; Manage... and " ... " open them as in Archi;
    - **an image is at most 2 MiB** (decision K), where Archi has no limit; **its format is decided by its first bytes**, or SVG as text, where Archi decodes it with its image library;
    - **the gallery shows every image that the model holds, used or not, and deletes one that no object uses;** Archi's shows the images in use, and its save drops the others. The export writes only the images in use;
    - **the gallery offers the images of the library's other models,** where Archi offers those of the models that are open;
    - **Set Image with a new file is one edit,** whose undo takes the image away again; Archi keeps the image unsaved until the model closes;
    - **the Specializations Manager conflicts as a whole** when someone else changed or deleted one of its specializations meanwhile;
    - **the Properties Manager changes user properties only:** the model's metadata entries are no user properties in WebArchi; Archi counts them, and fails when one of them is deleted;
    - **the Properties tab of a group, note, image, or plain connection becomes editable,** as Archi's is.
  - **The reference tests:** `ArchimateModelUtilsTests` (the specializations by name and type, their usage, matching) and `ProfileTests`, `ArchiveManagerTests` (with `img1.png`, `img1-copy.png`, and `model_zipped.archimate`), and `ImageFactoryTests` (scaled sizes). Archi has no tests of the managers, the specialization combo, the gallery, the image sections, or the palette.
  - **Not in this iteration:** Archi's preferences of specializations (in the palette, in New ▸, their icons in the model tree, all on by default but the icons; the preferences dialog is [#88](https://github.com/SynArch-NL/WebArchi/issues/88)); Set Concept Type, which drops a specialization ([#87](https://github.com/SynArch-NL/WebArchi/issues/87)); Archi's folder format of a model next to a `.git` folder, which has no meaning for a model stored in OneDB.
- **Result (done 2026-10-16, ten worksets, commit summaries `commit-summary-iteration15-*.md`):**
  - **Delivered:**
    - **The rules in `core`** (workset 2): the names, concept types, usage, and order of specializations and what the Specializations Manager accepts; the keys of user properties with their usage and a change of keys; the image formats with SVG, Archi's image paths moved into `core`, the bytes kept once, and the scaled size of an image; Java's comparisons of strings, shared by the rules and the reads.
    - **Images in the app-api** (workset 3): `addImage` (a new path of Archi's form, or the path of the same bytes), `deleteImage` of an unused image, the images read with their use, and a paste that keeps image bytes once and names a moved image as Archi does.
    - **Specializations in the app-api** (workset 4): a specialization as an object with a version, `createProfile`, `setProfile`, and `deleteProfile` with Archi's rules and their inverses, and the specializations read with their usage.
    - **Property keys in the app-api** (workset 5): the keys with their usage, and `changePropertyKeys` with its inverse `setPropertyLists`.
    - **Images in the GUI** (workset 6): "Open from File...", the images of the library's other models, Delete of an unused image, a file dropped on the Image tab's preview, and Set Image with a new file as one edit.
    - **The Specializations Manager** (workset 7), from the model tree's menu and the specialization's " ... ", with its changes as one "Change Specializations"; specializations' images as their icons in the palette and New ▸.
    - **The Properties Manager** (workset 8), from the model tree's menu and the Properties tab's Manage..., with its changes as one "Change Properties"; the Properties tab of a group, note, image, or plain connection editable.
  - **Acceptance:**
    - **Archi's test cases:** `ArchimateModelUtilsTests` (specializations) and `ImageFactoryTests` in `core`, and `ArchiveManagerTests` in `core` and through `addImage`. `ProfileTests` tests the accessors of Archi's EMF class `Profile`, which WebArchi has no counterpart of; the values of a specialization are covered by the RDF round trip and the tests of its operations instead. Archi has no tests of the managers, the gallery, the image sections, or the palette; WebArchi's own tests cover them.
    - **The archive round trip:** a model with uploaded PNG and SVG images, a specialization with an image, images on a group and an image object, and renamed and deleted keys exports as an archive that Archi's checker accepts, with byte-equal images, and imports again to the same bytes (workset 9). It runs in memory (`apps/app-api/test/acceptance-iteration15.test.ts`); against the stack, the operations smoke exports an SVG image through Archi's checker, and the Playwright flows check every export.
    - **The Playwright flows:** `images.spec.ts`, `specializations.spec.ts`, and `properties-manager.spec.ts`, each with the export checked by Archi's checker; and the conflict of two sessions in the Specializations Manager (`acceptance.spec.ts`).
    - **The mutation budget** ([measurements/iteration15-mutations.md](measurements/iteration15-mutations.md)): the new operations on one specialization, a key of tens of properties, or an image of up to tens of kilobytes take 0.23 to 0.66 s; an image of 2 MiB takes 1.9 to 2.1 s and the change of a key of 1,688 properties 10 to 12 s, nearly all of both in HealthyData, which writes and validates the change; that waits for the user's decision.
    - **The golden images:** all 38 views of the four reference models are within the tolerance, with the shares of iteration 14; this iteration changed nothing in the drawing.
  - **Findings that the refinement did not foresee:**
    - **Archi's Properties Manager counts the model's metadata entries** and fails when one of them is deleted; WebArchi leaves them out (workset 2).
    - **A paste into another model named a moved image `images/id-…`** and copied bytes that the target held under another path; it now names it in Archi's form and keeps the bytes once (workset 3).
    - **A menu in a modal dialog was inert,** as menus were placed in the page's body; a menu now opens in the dialog of its opener (workset 7).
    - **The change of a key across many properties grew with the square of its objects** in the app-api, 5 s of 14 s for 1,688 properties; it now groups the owned resources by their object (workset 9).
  - **Deviations from Archi, recorded in the commit summaries:**
    - the managers are in the model tree's menu; the gallery offers the library's other models and every image of the open model, used or not, with Delete for an unused one; Set Image with a new file is one edit; an image is at most 2 MiB and recognised by its bytes or, as SVG, by its text;
    - the Specializations Manager conflicts as a whole and cannot swap two names in one OK; a type without images is refused while an image stays, so the dialog removes it first;
    - the Properties Manager changes user properties only and shows a key without a name as "(blank)".
  - **Afterwards:** the pull request of iteration 15 was merged on 2026-10-17 ([#19](https://github.com/SynArch-NL/WebArchi/pull/19)); the two edits over the mutation budget wait for the user's decision [#84](https://github.com/SynArch-NL/WebArchi/issues/84); the image of legends was dropped (iteration 13).

#### Iteration 16: Validator

- **Goal:** a model is validated as Archi's Validator does it: the eight checks with the levels Error, Warning, and Advice, in a panel whose issues reveal their object in the model tree or a view, with the rules to check as settings; and the results of the import's checks are shown as Archi shows them.
- **Contents:**
  - port of the eight checks;
  - the validator panel with the levels Error, Warning, and Advice, clickable to the tree and view;
  - settings per check;
  - showing the `ModelChecker` results on import.
- **Archi sources:** `com.archimatetool.hammer/**` and the 19 test classes.
- **Acceptance** (set at the refinement, since the plan named only the tests):
  - The translated hammer tests pass: the 16 concrete test classes of `com.archimatetool.hammer.tests` (`ValidatorTests` on Archisurance, the eight checker tests, and the issue type and category tests); the two abstract bases are their shared assertions.
  - The validation of Archisurance answers within 1 s, and that of a model at the capacity budget within the hard limit of 10 s (development agreements §9); the checks on the large model take at most 2 s in `core`.
  - The Playwright flow of the panel on an imported model with issues of every level, of the rules to check, and of the import results, each with the export checked afterwards.
  - The counts of WebArchi's validation of Archisurance per check and level are offered to the user to compare with Archi 5.5's Validator.
- **Depends on:** 15.
- **Size:** M in the plan; M after the refinement, with eight worksets.
- **Refinement (2026-10-17):** eight worksets. What shapes them:
  - **What exists and what does not.**
    - **`core`:** the relationship rules of `ArchimateModelUtils` with the Junction rules (`isValidRelationship`, with the matrix installed in OneDB, ADR-0003), the viewpoints with `isAllowedConcept` (`ViewpointManager`), the nesting relationship types of the ARM settings (`isNestedConnectionTypeRelationship`), `indexModel` and `relationshipGraphOf` over an in-memory model, `defaultName` and the labels of the tree, and Archi's `ModelChecker` as `checkModel` (iteration 3). None of the eight checks exists: nothing finds the concepts that no view shows, duplicate elements, or empty views.
    - **The app-api:** no route reads a whole model but the export, which reads it in one search of all its subjects (`store.read`, 0.2 s for Archisurance and 4.4 s at the capacity budget) and maps it back; the reads of ADR-0011 are targeted. The import runs `checkModel` and refuses a file that it rejects with the problems (`ModelCheckFailed`, 400); an accepted import answers the warnings of the file and the compatibility handlers that ran, in the 201.
    - **The web:** the workbench of dockview panels (tree, outline, properties, hints, views), the Hints panel keyed on the selection, the model tree's menu with Generate View For..., the managers, and Find/Replace, the view's selection by concept ID, per-browser settings in `localStorage` (the grid, Paste Special, the linked tree), and the library's import, which lists the problems of a refused import as codes and messages and opens an accepted model without showing its warnings. There is no Validator panel and no settings of checks.
  - **One read, on demand.** The validation is `GET /api/models/:modelId/validation?checks=`: it reads the whole model as the export does, runs the asked checks in `core`, and answers the issues with the IDs, kinds, types, and labels of their objects, the time of the validation, and the model's last change. It reads only and has no side effects, as every GET does; its computation is bounded by the read budgets (within 1 s for Archisurance and the hard limit of 10 s at the capacity budget) and a budget of 2 s for the checks on the large model, which the duplicate check meets by grouping the elements by class and name instead of Archi's comparison of every pair. The web asks it when the user validates, as Archi validates on "Validate Model"; nothing validates on its own after an edit. ADR-0011 gets the route with its call bound (one search of all the model's subjects, plus pages, plus the checks of a consistent read).
  - **Archi's behaviour** (`validation/Validator`, `validation/checkers/*Checker`, `validation/issues/**`, `view/ValidatorView`, `view/ValidatorViewer`, `preferences/ValidatorPreferencePage`, `ValidateHandler`, `ShowValidatorViewHandler`, `plugin.xml`, the `messages.properties` of the checkers, issues, and view, and the help pages `validator.html` and `prefs_validator.html`; Archi's own code, MIT; SWT's tree viewer and Eclipse's preference page and selection service are rebuilt as web controls):
    - **the Validator:** walks the model once into its relationships, its elements (Junctions included), and its ArchiMate views (sketch and canvas left out), and runs the checks that are on, in the order Invalid Relations, Unused Elements, Unused Relations, Empty Views, Viewpoint, Nested Elements, Duplicate Elements, Junctions; the issues are grouped as Errors, Warnings, and Advice, in that order, each category only when it has issues, and "OK: Everything is OK" when none has;
    - **Illegal relation** (Error, the relationship): `isValidRelationship` of the ends' classes and the type is false: the ends are directly related already, a Junction end breaks the Junction rules, or the matrix has no entry; "{type} is not allowed between '{source}' and '{target}'"; specializations play no part;
    - **Junction relationships** (Error, the Junction): its incoming and outgoing relationships are not all of one type, one issue per Junction; without the Grouping and Location exception of the relationship rules;
    - **Unused Element** and **Unused Relation** (Warning, the concept): no view has a component that references the concept; a view reference does not count;
    - **Empty View** (Advice, the view): the view has no children at all, so a note or a group makes it not empty;
    - **Visual Nesting** (Advice, the nested component): an ArchiMate component directly inside another, Junctions skipped; a drawn connection between them whose relationship is no nesting type (Composition, Specialization, Aggregation, Assignment, Realization, Access), or runs from the child to the parent (from the parent to the child for Specialization), or, without a drawn connection, no nesting relationship between the two elements in the model in either direction; a group or note is neither parent nor child; the matrix plays no part;
    - **Possible duplicate** (Warning, each element): two elements of one class with exactly the same name, Junctions excepted, each reported once in model order; unnamed elements of a class count as duplicates too;
    - **Concept in Viewpoint** (Warning, the component): the view has a viewpoint that does not allow the component's element class; Junction and Grouping are always allowed, and a view without a viewpoint allows everything; connections are not checked;
    - **the Validator view** (Window ▸ Validator, the toolbar, Ctrl+Shift+8; "Validate Model" in the Tools menu and the model tree's menu): stacked with Properties; a tree of the categories with their count ("Errors (3 items)") and their issues in the columns Type, Description, and Object, sortable by a column's text, expanded after every validation; Validate for the model of the active part, enabled when there is one, run once when the view opens, and cleared when the model closes; a double click or Reveal Object selects concepts in the model tree, opens a view, or opens the view of a component and selects it; the selected issue's concept is shown in Properties and its explanation in the Hints view ("Show Explanation Hint"); Preferences... opens the page;
    - **the preferences** ("Rules to check"): eight checkboxes, all on by default: Empty views, Invalid relations, Invalid nested elements, Unused elements, Unused relations, Invalid elements in viewpoints, Possible duplicate elements, Relations to Junctions; nothing else;
    - **the model checker** (`model/ModelChecker`, iteration 3): Archi runs it before every save and after a model import, and shows "Error in model: there was an error in model: <name>" with the problems sorted; its compatibility handlers run when a model opens, and their warnings (a later model version, unknown features) are shown then.
  - **Where WebArchi differs from Archi's desktop:**
    - **the validation runs in the app-api,** as one read of the whole model, since the web holds no truth of its own about rules; Archi validates the model in memory;
    - **"Validate Model" is in the model tree's menu,** after the managers, where Archi has it in the model tree's menu and the Tools menu, and Ctrl+Shift+8 shows the panel; WebArchi has no menu bar or toolbar of views;
    - **the panel validates the open model,** which the workbench has one of; Archi validates the model of the active part;
    - **the results show when they were made,** and are marked as older than the model when its last change differs; Archi keeps them silently until the next Validate;
    - **an issue whose object was deleted meanwhile** reveals nothing and says so; in Archi the object cannot be gone without an edit by the same user;
    - **the rules to check are kept per browser,** as the grid is, until the preferences dialog ([#88](https://github.com/SynArch-NL/WebArchi/issues/88)); the app-api runs only the rules asked for;
    - **the texts correct Archi's two typing errors** ("vaild", "duplicate..");
    - **a refused import shows Archi's dialog** with the problems sorted and named by their object, where the library listed them as codes; **an accepted import shows its warnings once, before the model opens,** where Archi shows them when the model opens;
    - **the duplicate check groups by class and name,** with Archi's result, where Archi compares every pair.
  - **The reference tests:** `ValidatorTests` (Archisurance: the categories, and 120 elements, 176 relationships, and 17 views), `InvalidRelationsCheckerTests`, `JunctionsCheckerTests`, `UnusedElementsCheckerTests`, `UnusedRelationsCheckerTests`, `EmptyViewsCheckerTests`, `NestedElementsCheckerTests`, `DuplicateElementCheckerTests`, `ViewpointCheckerTests`, the type tests (`ErrorTypeTests`, `WarningTypeTests`, `AdviceTypeTests`, `OKTypeTests`, on `AbstractIssueTypeTests`), and the category tests (`ErrorsCategoryTests`, `WarningsCategoryTests`, `AdviceCategoryTests`, on `AbstractIssueCategoryTests`); the adapter cases of the type tests (a component's issue answers its concept) become the test of the issue's object and concept. Archi has no tests of the view, the handlers, or the preference page.
  - **Not in this iteration:** validating on every edit, which Archi does not do; the problems of Archi's model checker in a stored model (the export answers `StoredModelInvalid`) in the panel; the AND and OR semantics of Junctions, which Archi does not check; checking connections against the viewpoint, which Archi's loop never reaches; sketch and canvas views (iteration 19); the preferences dialog ([#88](https://github.com/SynArch-NL/WebArchi/issues/88)).
- **Result (done 2026-10-17, eight worksets, commit summaries `commit-summary-iteration16-*.md`):**
  - **Delivered:**
    - **The checks in `core`** (workset 2): `validateModel` with the eight checks of Archi's Validator, their levels and order, the installed matrix, and the duplicate check in linear time; Archi's hammer tests translated.
    - **The validation read** (workset 3): `GET /api/models/:modelId/validation?checks=`, which reads the whole model as the export does, with the model's last change; in the read smoke and measured.
    - **The Validator panel** (workset 4): next to Properties, with the categories, the sortable columns, Archi's texts and icons, the issue's object as the selection and its explanation as the hint, and Reveal Object to the tree, a view, or a component in its view; Validate Model in the model tree's menu and Ctrl+Shift+8.
    - **The rules to check** (workset 5): Archi's preference page behind Preferences..., kept per browser.
    - **The import's results** (workset 6): Archi's "Error in model" for a model that the model checker refuses, with its name, and the warnings of an accepted import before it opens.
  - **Acceptance:**
    - **The translated hammer tests:** the 16 concrete test classes of `com.archimatetool.hammer.tests`, in `core`, `archimate-io` (`ValidatorTests` on Archisurance), and the web (the texts of the issue types and categories).
    - **The budgets:** the checks 0.3 s of 2 s on the large model; the validation of Archisurance 0.20 to 0.50 s of 1 s, and at the capacity budget 4.2 to 5.2 s of 10 s ([measurements/iteration16-validation.md](measurements/iteration16-validation.md)).
    - **The Playwright flows:** `validator.spec.ts` and `import-results.spec.ts`, with the export through Archi's checker.
    - **Archisurance:** 64 Visual Nesting and 8 Possible duplicate; the comparison with Archi 5.5's Validator waits for the user.
  - **Findings that the refinement did not foresee:**
    - **Archisurance has 64 Visual Nesting advice:** its nested views (Organisation Structure, Business Function, Layered, and others) nest elements without a nesting relationship in the model, which Archi's check also reports.
    - **Archi's Validator view has no tests:** its behaviour is taken from its source and covered by WebArchi's web tests and Playwright flows.
  - **Deviations from Archi, recorded in the commit summaries:**
    - the validation runs in the app-api as one read; Validate Model is in the model tree's menu; the panel validates the open model, shows when it validated and whether the model changed since, says so when an object is gone, and selects one issue at a time;
    - the duplicate check groups the elements, with Archi's result; the texts correct Archi's two typing errors;
    - the rules to check are kept per browser, and with every rule off nothing is asked;
    - a refused import shows Error in model and stores nothing, and the warnings of an accepted import show once before it opens.
  - **Afterwards:** the pull request of iteration 16 was merged on 2026-10-17 ([#20](https://github.com/SynArch-NL/WebArchi/pull/20)); the user dropped the comparison of Archisurance with Archi 5.5's Validator (2026-11-09, [#65](https://github.com/SynArch-NL/WebArchi/issues/65)); the two edits over the mutation budget of iteration 15 are [#84](https://github.com/SynArch-NL/WebArchi/issues/84); the image of legends was dropped (iteration 13).

#### Iteration 17: Exchange

- **Goal:** a model is exchanged with other tools and with Archi beyond `.archimate`: the Open Group Exchange Format and CSV are imported and exported as Archi does it, another model or CSV data is imported into an existing model as Archi's model importer does it, and models are created from and saved as templates.
- **Contents:**
  - **Open Group Exchange Format 3.1:** import and export, with conversion between absolute and relative coordinates, XSD validation (xmllint-wasm), `organizations`, `propertyDefinitions`, styles, and language;
  - **CSV:** import and export, with the same files and options;
  - **Model import** into an existing model (update and update-all);
  - **Templates:** new model from a template, save a model as a template (in OneDB), plus import of `.architemplate`.
- **Archi sources:** `org.opengroup.archimate.xmlexchange/**`, `com.archimatetool.csv/**`, `com.archimatetool.modelimporter/**`, `com.archimatetool.templates/**`, and the corresponding tests and fixtures.
- **Acceptance** (the plan's two criteria, made concrete at the refinement):
  - WebArchi's exchange and CSV exports of Archisurance and the kitchen sink equal the output of Archi 5.5's command line (`--xmlexchange.export` with folders and the language `en`, `--csv.export` with its defaults), which the user makes: CSV byte for byte, the exchange format canonically, with the platform's default view font as the one known difference.
  - The translated tests pass: the three classes of `org.opengroup.archimate.xmlexchange.tests` with `Sample1.xml` and `bendpoint.test.xml`, the two classes of `com.archimatetool.csv.tests` with the 13 CSV fixtures, and `ModelImporterTests` of `com.archimatetool.modelimporter.tests` with `test.archimate`; Archi has no tests of the templates plug-in.
  - The round trips: Archisurance and the kitchen sink through the exchange format and through a template pass `checkModel`; an exchange export validates against the XSD.
  - The budgets: the exports stay within the export budget (0.5 s for Archisurance, the hard limit of 10 s at the capacity budget); the import of Archisurance into an empty model stays within the import budget of 5 s, and what exceeds it is measured and reported.
  - The Playwright flows of every dialog on the smoke stack, each with the export checked afterwards.
- **Depends on:** 15 (specializations and images in the exchange format, CSV, and the model importer) and 16 (the import results dialog).
- **Size:** L in the plan; L after the refinement, with fourteen worksets.
- **Refinement (2026-10-17):** fourteen worksets. What shapes them:
  - **What exists and what does not.**
    - **`archimate-io`:** the `.archimate` parser and serialiser (saxes, deterministic, archives with images through `fflate`), the compatibility handlers, the load pipeline with `checkModel`, and the canonical comparison; nothing of the exchange format, CSV, or templates. `core` has `createArchiId`, `addDefaultFolders`, `defaultFolderType`, `indexModel`, `profileByNameAndType`, `isValidRelationship`, and `checkModel`; `notation` converts relative and absolute bounds and bendpoints (`DiagramModelUtils`).
    - **The app-api:** `POST /api/models/import` takes one `.archimate` file as `application/octet-stream` and writes the model all at once; `GET /api/models/:modelId/export` reads the whole model and writes `.archimate`; `POST /api/models` makes an empty model; the operations route has a closed union with `compound` (at most 1000 steps) and `restore` for whole object trees; every write has an inverse (ADR-0014). No route merges a model into another or knows another format. The model resource carries the provenance as Dublin Core and PROV terms next to the mapped features; the shapes are not closed.
    - **The web:** the library with Open, Export, and Delete per model, "New Empty Model", and "Import .archimate file…"; Archi's "Error in model" and the warnings dialog (iteration 16); the model tree's menu with the managers and Validate Model; native dialogs without a wizard; per-browser settings in `localStorage`; the PNG export of a view. Archi's fixtures and images of iterations 3 and 8 were made by the user with Archi 5.5's command line on Windows; no exchange or CSV reference output exists.
  - **Archi's behaviour** (Archi's own code, MIT; SWT wizards, tables, galleries, and the Eclipse preference store are rebuilt as web controls):
    - **the exchange export** (`XMLModelExporter`, `XMLTypeMapper`, `XMLExchangeUtils`, `IXMLExchangeGlobals`): the root `model` in the namespace `http://www.opengroup.org/xsd/archimate/3.0/` with the schema location of version 3.1; the name (always), the purpose as documentation, the properties, the metadata (Dublin Core, 15 fields, only when set); the elements per top folder in Archi's order, each with name, documentation, and properties; the relationships with `source`, `target`, `accessType` (always), `modifier` (the strength), and `isDirected`; the folders as `organizations` with labels, documentation, and `identifierRef` items, sketch and canvas left out; the property keys as `propertyDefinitions` of type `string`, sorted; the primary profile of a concept as the property `specialization`; the ArchiMate views with their viewpoint name, nodes of type `Element`, `Container` (a group), or `Label` (a note, or a view reference with `viewRef`) in **absolute** coordinates, shifted by the view's negative offset, with a style (fill and line colour with alpha as a percentage, the font with its colour, always), and connections of type `Relationship` or `Line` with absolute bendpoints (none when an end is a connection) and a style; nested connections are dropped; an ID that starts with a digit gets the prefix `id-`; `xml:lang` on every text when a language is set. Lost: sketch and canvas views, other profiles and profile images, images, figures, text alignment and position, gradients, line styles, border types, features, the properties of folders, groups, notes, and connections, the documentation of connections, and the model version;
    - **the exchange import** (`XMLModelImporter`): validates against the XSD first (`XMLValidator`, the Diagram XSD with the View and Model XSDs, `dc.xsd`, and `xml.xsd`; unknown extension namespaces tolerated); keeps IDs verbatim; the default folders; concepts in their default folders, sub-folders from the organizations by name; a text in the default language, else the first; `Container` or a node with children as a group, `Label` with `viewRef` as a view reference, else a note; relative coordinates again; attachments as bendpoints at their midpoints; the line width clamped to 1 to 3; a missing colour as the default; a plain line between ArchiMate components dropped; nested connections re-created for every relationship between nested elements; the errors "No Elements found", "Element for type: {0} not found.", "Co-ordinate value not found", "Source Concept not found for id: ", and the others; no warnings;
    - **the exchange dialogs** (`ExportToXMLWizard`, `ExportToXMLPage`, `ExportToXMLPageMetadata`, the handlers): "Export Model" with File, Choose..., Include Folder Organization (on), Validate after export (on), Copy XSD schema files to target location (off), and the language code (the system's, else `en`), and a second page with the editable Dublin Core table and Clear All; the import is a file dialog, "Import Model" / "Error Importing …" on failure; the options are preferences;
    - **the CSV export** (`CSVExporter`, `CSVConstants`): three files, always written, every field quoted, CRLF between records, no trailing CRLF; `elements.csv` with the header ID, Type, Name, Documentation, Specialization, the model row of type `ArchimateModel` with the purpose, and the elements of each top folder (Strategy to Other, Junctions included) sorted by class and then name; `relations.csv` with Source and Target; `properties.csv` with ID, Key, Value: the model's properties, then every concept's properties in model order, with the special keys `Influence_Strength` (when set), `Access_Type` (Write, Read, Access, ReadWrite), `Directed`, and `Junction_Type` (And, Or); the options delimiter (comma, semicolon, tab), file prefix, encoding (UTF-8, UTF-8 BOM, ANSI), strip newlines (newlines to a space; a tab always), and Excel compatible (a leading space or zero as `="…"`, a leading `=`, `+`, `-`, or `@` with a space before it); views are not exported;
    - **the CSV import** (`CSVImporter`): the three files found by the chosen file's name (`…elements`, `…relations`, `…properties`, any prefix and extension); UTF-8 with the byte order mark stripped; the delimiter detected by trying comma, semicolon, and tab; `#` comments; a header required for elements and relations (case-insensitive, "Incorrect Header in Elements file"), optional for properties; the model row sets the name and purpose; an empty ID gets a new one, an ID outside `[a-zA-Z0-9._-]` is refused ("Invalid character found in ID: "); the type an exact class name ("Type should be of ArchiMate element type"); a specialization found or created by name and type; a relationship with other ends re-pointed; the ends resolved after all rows ("Could not find concept: ", "Invalid relationship: "); a property updated by key or added, the special keys applied to their types; the result applied to the model as an import with update-all on a copy, so nothing is deleted and the import is one undo;
    - **the CSV dialogs** (`ExportAsCSVWizard`, `ExportAsCSVPage`, `CSVImportHandler`): "Export Model to CSV files" with Output Folder, Delimiter, File prefix, File encoding, Strip newline characters, Excel compatible, and the output file names; "One or more files exist. Overwrite?"; the import's file dialog with "File should contain element, relations, or properties information"; the options are preferences;
    - **the model importer** (`ModelImporter`, `AbstractImporter`, `ConceptImporter`, `FolderImporter`, `ViewImporter`, `ProfileImporter`, `DefaultObjectMatcher`): objects matched by ID (an ID with another class refuses the import: "Found object with same id but different class"), profiles by type and case-insensitive name, top folders by type; a new object cloned with its ID into the source's user folder or the default folder of its type; with "Update existing objects and folders" an existing object takes the source's attributes, properties (replaced as a whole), features, folder, specializations, and relationship ends, and a view's content is **rebuilt** from the source; with "Update model information and top-level folders" also the model's name, purpose, and properties and the top folders' documentation and properties; images copied by content; after the import every connection whose relationship has other ends is reconnected to the first component of the new end in its view or removed; nothing is deleted otherwise; the status log of `[Info]` and `[Warn]` messages ("Element added: '{0}'", "View synchronized: '{0}'", "Connection '{0}' removed from View '{1}'", …); one undo; the model checker afterwards with "Error in model";
    - **the model import dialogs** (`ImportModelWizard`, `ImportModelPage`, `StatusDialog`): "Import Model" with File, Choose..., Update existing objects and folders (off), Update model information and top-level folders (off, enabled by the first), Show Status Dialog after importing (on), and Import; the Status Log with Information and Warnings filters, "Nothing updated.", Copy to Clipboard, and Close; the options are preferences;
    - **templates** (`TemplateManager`, `AbstractTemplate`, `ArchimateTemplateManager`, `TemplateUtils`, the wizards, `TemplateManagerDialog`): `.architemplate` is a zip with `manifest.xml` (type `model`, a timestamp, name, description, key thumbnail `Thumbnails/1.png`), `model.archimate` (plain, or an archive when the model has images), and `Thumbnails/<n>.png` (the key view first, at most 50, each at most 512 px with a 1 px border); "New Model From Template..." shows "Installed Templates" and "My Templates" with a gallery (size 64 to 480, scrubbing through a template's thumbnails), the bold name and description, Open... for a file, and Manage...; a new model gets **new IDs**, the name "(new) <name>", and no file; "Save As Template..." asks File, Name (the model's), Description (the purpose), Include thumbnails, the key thumbnail in a views tree with a preview, and whether to add it to the collection with a category; the copy gets new IDs and passes the model checker ("Error in model! Please check the error log."); the manager renames, describes, removes, adds files, and drags templates into categories; the one installed template, "Customizable Report (with tag support)", configures Archi's HTML report;
    - **the command line** (`ExportXMLProvider`, `ImportXMLProvider`, `ExportCSVProvider`, `ImportCSVProvider`, `ImportModelProvider`, `CreateEmptyModelProvider`): the same code without dialogs; it is the oracle of the acceptance.
  - **Where WebArchi differs from Archi's desktop:**
    - **the formats are pure conversions in `archimate-io`,** isomorphic, next to the `.archimate` serialiser (`exchange/`, `csv/`, `template/`), with `xmllint-wasm`, `csv-parse`, `csv-stringify`, and `fflate`; the merge of models is a pure function in `core`; the XSDs are copied from Archi's plug-in by a generator and recorded in `THIRD_PARTY_NOTICES.md` under Archi's MIT licence with The Open Group as a copyright holder, pending the user's decision on redistribution;
    - **the exports are the export route with a format** (`GET /api/models/:modelId/export?format=archimate|exchange|csv` and the format's options as query parameters); the exchange file is validated before it is answered, as Archi's default does; the CSV export is one zip with Archi's three file names, as a browser downloads one file; Archi's "Copy XSD schema files" and the overwrite question have no counterpart;
    - **`POST /api/models/import` recognises the format** by the content (`.archimate`, an exchange file validated first, an `.architemplate` as a new model with new IDs and the name "(new) <name>", as Archi's "Open..." does), with `format` as an explicit choice;
    - **the import into a model is one write with one inverse** (`POST /api/models/:modelId/import?update=&updateAll=&dryRun=`, an `.archimate` file or a JSON body with the CSV texts): the app-api reads the target as the export does, merges in `core`, **refuses** a result that `checkModel` rejects before writing (`ModelCheckFailed`), where Archi applies it and shows "Error in model" for the user to undo, writes the difference of the triples in one transaction checked against the model's last change, and answers the status log, the counts, the last change, and the inverse as a compound of `delete` and `restore` steps; the limit of 1000 steps holds for requests, not for an inverse the app-api built; the dry run answers the log without writing;
    - **the CSV import takes one to three files chosen in the browser,** matched by Archi's name rule, since a browser cannot find the sibling files of one chosen file;
    - **templates are models in the dataset,** marked on their model resource with their description and key thumbnail as Dublin Core terms, their thumbnails as `mdl:Image`s under `Thumbnails/` (which the `.archimate` export leaves out, as it writes only the images in use), listed by `GET /api/templates`, left out of `GET /api/models`, and counted in the capacity budget; the web renders the thumbnails (PNG, at most 512 px, a 1 px border) and sends them with "Save As Template..."; a template can be added from an `.architemplate` file and downloaded as one; Archi's categories and the installed "Customizable Report" template are dropped (the template configures the HTML report, which WebArchi does not have; categories are a per-user collection that waits for users, iteration 20);
    - **the menus:** the library's Export per model becomes a menu of the three formats, its Import button accepts the three file kinds, and "New Model From Template..." stands next to "New Empty Model"; the model tree's menu gets "Import ▸" (Another Model Into Selected Model..., CSV Data Into Selected Model...), "Export ▸" (Model To Open Exchange File..., Model To CSV...), and "Save As Template..." after Validate Model, where Archi has them in the File menu, which WebArchi does not have;
    - **the dialogs are Archi's, as one dialog each** (the two export wizard pages as one dialog; the Save As Template pages as one), with their options remembered per browser, as the grid is, until the preferences dialog ([#88](https://github.com/SynArch-NL/WebArchi/issues/88)); the texts are Archi's in the web's i18n;
    - **the acceptance compares with Archi 5.5's command line,** which the user runs on Windows; the source in `archi-master/` is 5.10, so a difference between the versions in these plug-ins, if any, shows up in the comparison and is recorded.
  - **The reference tests:** `XMLExchangeUtilsTests` (the negative offset), `XMLModelExporterTests` (Archisurance exported with metadata validates), `XMLModelImporterTests` (`Sample1.xml`: the elements and the relationship; the round trip of Archisurance passes the model checker; `bendpoint.test.xml`: one bendpoint per connection from the attachments); `CSVExporterTests` (the header, `normalise`, the quotes and the Excel hacks, the rows, the sort, the file names) and `CSVImporterTests` (`test1` to `test6`: the import with undo, the update by ID, the generated IDs, the relationships and their re-pointing, the properties, the comments, the file names, the ID characters, the delimiters, the duplicate relationship); `ModelImporterTests` (update, update-all, and no update on `test.archimate`); `ZipUtilsTests` for the zip handling. Archi has no tests of the templates plug-in, the wizards, the dialogs, or the handlers; WebArchi's own tests cover what Archi leaves untested (profiles, images, the view rebuild, the reconnection, and the class mismatch of the model importer; the manifest and thumbnails of a template).
  - **Not in this iteration:** sketch and canvas views in any format (iteration 19); template categories and per-user collections (iteration 20, then [#339](https://github.com/SynArch-NL/WebArchi/issues/339)); the HTML report that the installed template configures (iteration 18 replaces it); the "Copy XSD schema files" option; Archi's command line itself (dropped, `docs/archi-analysis.md` §8); the preferences dialog ([#88](https://github.com/SynArch-NL/WebArchi/issues/88)).
- **Result (done 2026-10-18, fourteen worksets, commit summaries `commit-summary-iteration17-*.md`):**
  - **Delivered:**
    - **The Open Group Exchange Format** (worksets 2 to 4): `writeExchangeXml`, `parseExchangeXml`, and `validateExchangeXml` in the new isomorphic package `packages/exchange`, ported with Archi's three test classes; the export route with `format=exchange`, validated against the XSDs before it answers, and the import of an exchange file as a new model; Archi's export dialog and the library's Export menu of the three formats.
    - **The import of a model into a model** (worksets 5 to 7): `importModel` in `core` as Archi's `ModelImporter` with its status log, ported with `ModelImporterTests`; `POST /api/models/:modelId/import` as one write with the inverse `replaceModel`, refused before writing when Archi's model checker would refuse the result; Archi's dialog and Status Log, with the import as one entry of the undo stack.
    - **CSV** (worksets 8 and 9): Archi's CSV export and import in `packages/exchange`, ported with its two test classes and 13 fixtures; the export as one zip with Archi's three file names, the import of one to three files through the import into a model with update-all; Archi's dialogs.
    - **Templates** (worksets 10 to 12): `readTemplate` and `writeTemplate` for `.architemplate` files, `withNewIds` in `core`; a template stored as a model with the class `mdl:Template`, its name, description, and key thumbnail, and its thumbnails as images; the template routes (list, thumbnails, Save As Template, add, download, rename, delete, a new model from a template or a file); New Model From Template with Archi's gallery and template manager, and Save As Template with the thumbnails that the browser draws of every view.
  - **Acceptance:**
    - **The translated tests pass:** the three classes of `org.opengroup.archimate.xmlexchange.tests`, the two of `com.archimatetool.csv.tests`, and `ModelImporterTests`; WebArchi's own tests cover the templates, which Archi does not test.
    - **The round trips:** Archisurance and the kitchen sink through the exchange format and through a template pass `checkModel`; an exchange export validates against the XSDs.
    - **The budgets:** the exports of Archisurance in all three formats within 0.33 s of 0.5 s, those of the large model within 5.1 s of 10 s; the writes of a whole model (an exchange import, Save As Template, a new model from a template) within 2.6 s of 5 s; the import of Archisurance into an empty model 6.1 to 7.5 s, above the 5 s ([measurements/iteration17-exchange.md](measurements/iteration17-exchange.md)).
    - **The suites:** the smoke suite (98 steps) and the GUI suite (103 Playwright tests with the golden images) on a clean smoke stack with HealthyData `main` `a7c0f3a`.
    - **Archi 5.5's command line:** the comparison waits for the user's reference exports.
  - **Findings that the refinement did not foresee:**
    - **The formats need the notation:** the exchange format writes colours and absolute geometry, so the formats live in `packages/exchange` rather than in `archimate-io`, which stays free of the notation.
    - **`xmllint-wasm` was too slow for the export budget** (0.27 s to validate Archisurance, as it compiles the schema per file); `libxml2-wasm` compiles it once (0.04 s).
    - **Archi's CSV behaviour depends on Commons CSV's details** (the delimiter detection by the error of a character after a quoted field), which an own reader and writer rebuild exactly instead of `csv-parse` and `csv-stringify`.
    - **The inverse of a whole-model import** cannot be built from per-object versions; `replaceModel` expects a hash of the whole content.
    - **The import into a model is over the import budget,** as the other large writes of a transaction are: HealthyData validates the change in the dry run and again in the commit.
    - **`dcterms:description` is the purpose of a model,** so a template's description is `dcterms:abstract`; Dublin Core has no key thumbnail, so it is `mdl:keyThumbnail`.
  - **Deviations from Archi, recorded in the commit summaries:**
    - the exchange import stores defaults as nothing, as an `.archimate` import does; the CSV files are one zip; the CSV import takes the files chosen, matched by Archi's name rule;
    - the import into a model is refused before writing when the model checker would refuse its result, where Archi applies it and shows "Error in model";
    - templates live in the dataset, without Archi's categories and its installed template; the thumbnails are drawn by the browser with the view export's margin and numbered in the order of the model tree;
    - the menus and dialogs of Archi's File menu are in the library and the model tree's menu, each wizard as one dialog, with the options kept per browser.
  - **Decided by the user:** the XSDs of The Open Group are redistributed under the MIT licence of Archi's plug-in, which names The Open Group as a copyright holder; the import into a model may stay over the import budget, as the other large writes of a transaction do (both 2026-10-18).
  - **Afterwards:** the pull request of iteration 17 was merged on 2026-10-18 ([#21](https://github.com/SynArch-NL/WebArchi/pull/21)); the comparison with Archi 5.5's reference exports is [#85](https://github.com/SynArch-NL/WebArchi/issues/85).

#### Iteration 18: Visualiser, navigator, and sharing

- **Contents:**
  - **Visualiser:** a relationship graph around an element with depth, direction, and a viewpoint and relationship filter, with its own layout (improve);
  - **Navigator:** incoming and outgoing relationships as a tree;
  - **Read-only share links** as a replacement for the static HTML report (improve). A static export may follow later.
- **Archi sources:** `com.archimatetool.zest/**`, `views/navigator/**`, `com.archimatetool.reports/**` (as inspiration for the content).
- **Size:** M.

#### Iteration 19: Sketch and Canvas (decision point)

- **Contents:** at the start of this iteration, decide whether Sketch and Canvas views are needed.
  - **If so:** model types, rendering, palette, and round trip.
  - **If not:** keep them on import and export them back without loss, but not editable.
- **Archi sources:** `diagram/sketch/**`, `com.archimatetool.canvas/**` (8,928 lines).
- **Size:** M to L, depending on the decision.
- **Milestone M3:** parity with Archi for the features declared relevant in iteration 19.

### Phase E: Collaboration and production (milestone M4)

#### Iteration 20: Users, permissions, and HTTPS (decision H)

- **Goal:** people sign in to WebArchi with a username and a password, an administrator creates users and sets their level, owners share their models with others as readers, editors, or co-owners, every route of the app-api is authorised, every change is attributed to a person, and the web is served over HTTPS in every environment.
- **Contents:**
  - the access vocabulary `acc:` with its shapes: users, credentials, external identities, grants, and the registry, as triples in OneDB;
  - the app-api: scrypt, the stateless signed session (a `Secure` cookie for the web, a bearer header for other shells), the actor per request in the provenance and in `x-on-behalf-of`, the bootstrap admin and its reset, the users' routes, the grants' routes, a declared requirement per route that fails closed, `GET /api/models` filtered per role;
  - the levels `admin`, `model-admin`, and `user` as administrators of grants and users, never as invisible owners; the roles `owner`, `editor`, and `reader` per model;
  - the web: the login with the kept route, the forced password change, the roles in the library, the "Access..." dialog, the read-only workbench of a reader, losing access while a model is open, and the administration of users;
  - HTTPS for the web: the smoke stack from its own CA, the preview with a publicly trusted certificate for its DNS name (Let's Encrypt, DNS-01 delegated to deSEC), the redirect of plain HTTP, HSTS for the preview's name only;
  - the stacks, the scripts, the smoke suite's 401/403 matrix, the GUI tests' storage states, and two preview rollouts.
- **Archi sources:** none. Archi has no users, no permissions, and no transport security; nothing is ported.
- **Acceptance:**
  - the smoke suite's matrix calls every route of the app-api as anonymous, a user without a grant, a reader, an editor, an owner, a model admin, and an admin, and every answer is the one the matrix of the plan's section 2.2 prescribes;
  - after an edit by a signed-in user the model's last change and HealthyData's audit line name `<base>user/<id>`;
  - a login writes nothing: the read smoke's dataset fingerprint is equal before and after its reads;
  - the web is HTTPS on both stacks, verified against the stack's root by the smoke suite, and a plain-HTTP request is redirected; no `Strict-Transport-Security` comes from `localhost`;
  - the Playwright flows: the login with a kept route, the forced change, a reader without edit entry points, an editor editing, an owner sharing, a grant taken away while the model is open, the administration;
  - the preview runs with the login and the first admin, every existing model has an owner, and devices on the local network open `https://<preview-name>:5273` without a root to install.
- **Depends on:** W0 to W6 of the HealthyData authentication plan (merged and rolled out).
- **Size:** L in the plan; L after the refinement, with HTTPS added: thirteen worksets (1 to 10, with 4, 6, and 8 split in two) in three pull requests.
- **Result (2026-10-31):** worksets 1 to 9 are merged through pull requests A ([#43](https://github.com/SynArch-NL/WebArchi/pull/43), the plan, ADR-0016, and HTTPS for the web) and B ([#44](https://github.com/SynArch-NL/WebArchi/pull/44), the vocabulary, the sessions, the users, the grants, the matrix, and the three GUI slices), each after the independent review of `AGENTS.md` (B: fifteen findings, none refuted, all fixed) and green CI. The acceptance holds on the smoke stack with HealthyData `main` `7a96e79` and in CI: the smoke suite's matrix as every role over the OpenAPI document, the provenance naming `<base>user/<id>` in the model and in HealthyData's audit line, the equal fingerprint around the read smoke, HTTPS on both stacks with the redirect and without HSTS from `localhost`, and the Playwright flows of the login, the forced change, the reader, the editor, the owner, the taken grant, and the administration (135 smoke steps, 111 GUI tests). **The preview rollout** followed on 2026-11-01, one for both pull requests since A and B were merged before it: HTTPS on the public name with a Let's Encrypt certificate, the login, the first admin, and the owner grants together, the dataset grown by the access triples only; finding D1 is closed (`commit-summary-iteration20-preview-rollout.md`). The planned "two preview rollouts" above became that one. Workset 10 closed the iteration with pull request C ([#45](https://github.com/SynArch-NL/WebArchi/pull/45), 2026-10-31).
- **Refinement (2026-10-29 and 2026-10-30):** the plan [end-user-authentication-plan.md](end-user-authentication-plan.md) (requirements, design, worksets, decisions, risks), reviewed by three independent lenses and reworked with the user's twenty decisions, recorded in [ADR-0016](adr/0016-end-user-authentication-and-https.md); its worksets are in the plan's section 3.
- **Deviations from this plan's earlier text, with their reasons:**
  - **local accounts before OIDC:** the user's requirement of 2026-10-29; single sign-on is iteration 20b, designed now (the plan, section 2.9) so that nothing of 20 is redone;
  - **HTTPS for the web now,** instead of with iteration 22's hosting: the user's requirement of 2026-10-29, so that no password crosses plain HTTP;
  - **the levels administer grants** instead of being implicit owners: the user's reading of "the access to models" (decision 5.11);
  - **share links with permissions and per-user template collections** move out of the iteration: they need a token of their own on a view and a collection concept, after the roles exist; whether they are still wanted is [#339](https://github.com/SynArch-NL/WebArchi/issues/339).
- **Not in this iteration:** single sign-on (20b); share links with permissions, per-user template collections, and a grant to everyone ([#339](https://github.com/SynArch-NL/WebArchi/issues/339)); multi-factor authentication, a forgotten-password flow, self-registration, an audit log screen (not asked for); TLS between nginx and the app-api (one host group); the production hosting itself (iteration 22, which reuses the nginx configuration and the ACME sidecar).

#### Iteration 20b: Single sign-on

- **Contents:** OpenID Connect with the authorization code flow and PKCE in the app-api as a confidential client against one pinned issuer; the state, nonce, PKCE verifier, and return route in a `SameSite=Lax` cookie; external identities linked to users by an admin (`provision=none`, decision 5.20; no linking by e-mail); the local login optional per environment with the bootstrap admin as the break-glass; `GET /api/session/methods` for the web's buttons; a mock provider in the smoke stack on another host name than the web.
- **Refinement (2026-11-12):** [end-user-authentication-plan.md](end-user-authentication-plan.md), section 10 (the requirements, the design added to section 2.9, decisions 10.1 to 10.13, worksets O1 to O5 as issues #119 to #123 of the milestone). The user's decisions: the provider is Microsoft Entra ID, the Microsoft 365 tenant of the mail; the local login stays beside it; an unknown identity is refused until an admin links it (5.20 confirmed); the levels stay WebArchi's. The agent's: the identity's key is `iss` and `sub`, unlinked attempts are kept for the admin to link from, the discovery address is apart from the issuer for the smoke stack's mock provider, sign-out ends WebArchi's session only, `openid-client` 6, the mock provider in the repository, the preview's credentials in an optional file under `.cache/`.
- **Depends on:** 20 and 20c (merged and rolled out); the preview's rollout on an app registration in the user's tenant.
- **Size:** L: five worksets, one pull request each.

#### Iteration 20c: The e-mail address as the login, and one-time codes

- **Goal:** every user signs in with a verified e-mail address, with the password or with a one-time code that WebArchi sends to that address (the user's request of 2026-11-02, after iteration 20's rollout).
- **Contents:** the address as the login (the username no longer asked or used), its verification by a code, `acc:emailVerifiedAt`, six-digit codes (eight digits since #296) in the app-api's memory with their limits, the code routes, mail through SMTP with Mailpit in the smoke stack, or through Microsoft Graph for a Microsoft 365 tenant, the bootstrap admin's address from the configuration, the web's sign-in with the code step and the administration with the address; the smoke suite, the GUI tests, and the scripts sign in by address.
- **Refinement (2026-11-02):** [end-user-authentication-plan.md](end-user-authentication-plan.md), section 9 (the design, decisions 9.1 to 9.12, worksets E1 to E8), recorded in [ADR-0017](adr/0017-email-login-and-one-time-codes.md); most decisions are the agent's choices under the user's request, the preview's mail provider (9.8) is the user's: Microsoft 365, chosen on 2026-11-02.
- **Archi sources:** none; Archi has no users.
- **Depends on:** 20 (merged and rolled out); the preview's rollout on the app registration in the user's Microsoft 365 tenant.
- **Size:** M to L: eight worksets in one pull request.

#### Iteration 21: Concurrent work and history

- **Contents:**
  - change notifications to open sessions (SSE) and visibility of who is working;
  - resolving conflicts in the UI;
  - model history, named versions or snapshots, and restoring, according to ADR B;
  - a comparison between versions.
- **Size:** L.
- **Taken first (2026-11-17):** the change notifications, after two users testing the production installation did not see each other's changes ([#145](https://github.com/SynArch-NL/WebArchi/issues/145), [ADR-0019](adr/0019-model-event-streams.md)). An event stream per open model tells the workbench of another tab's change, and the workbench reads what it changed again. Who else is working, the conflicts in the UI, the history, and the comparison stay for the refinement ([#100](https://github.com/SynArch-NL/WebArchi/issues/100)).

#### Iteration 22: Production-ready

- **Contents:**
  - performance with large models (lazy loading, virtualisation, caching);
  - accessibility (WCAG 2.2 AA for the workbench);
  - multiple languages according to decision G;
  - production hosting, backup and restore of OneDB, monitoring;
  - user documentation;
  - the product name according to decision F.
- **Size:** L.
- **Milestone M4.**

### Phase F: The touch shell

#### Iteration 23: The touch shell

- **Goal:** a second shell of the web app, built for touch on a phone, a tablet, and a PC, in which the view takes the screen, and which does everything that the classic shell does; the user switches between the two at any moment without losing the open model's state ([ADR-0020](adr/0020-touch-shell.md)).
- **Contents:**
  - touch in the diagram engine: the pinch, two fingers, the long press, the double tap, hit areas by the type of pointer, and the `⊕` handle;
  - the touch shell in `apps/web/src/touch/`, beside the classic shell, on the web's own origin, with the switch that keeps the route, the selection, the command stack, and the read models;
  - one bar, the view on the rest of the screen, an action bar and context menus at the selection, and the details sheet;
  - one picker that finds the model's elements and creates new ones, opened by a double tap, the context menu, Shift+A, or `⊕`; the magic connector asking for the target first;
  - the search over the model, elements created without a view, and every other function of the classic shell, as the plan's section 2.7 lists them.
- **Archi sources:** none ported anew; the functions are the classic shell's. For the deviations of the presentation: `NewElementHandler`, `MagicConnectionCreationTool`, `ArchimateDiagramEditorPalette`.
- **Acceptance:** every row of the plan's section 2.7 has its place in the touch shell, with a GUI flow in the phone, tablet, and PC projects or a reason why not; the switch keeps the open model's state both ways; a pinch, a move of the view, and a drag on the view of 500 objects stay within a frame with the CPU slowed down four times; the classic shell's GUI suite and the smoke suite stay green.
- **Tests:** unit tests of the engine's gestures and the picker; the touch projects of the GUI suite and a WebKit run of their flows; the measurement; checks by the user on real devices on the preview.
- **Depends on:** M2 (editing) and 20 (the session and the access answers); [#74](https://github.com/SynArch-NL/WebArchi/issues/74) of the performance plan before T3, and [#73](https://github.com/SynArch-NL/WebArchi/issues/73) and [#74](https://github.com/SynArch-NL/WebArchi/issues/74) for T11's measurement.
- **Size:** XL, more than fifteen worksets; split after the design into eleven issues (T1 to T11, [#169](https://github.com/SynArch-NL/WebArchi/issues/169) to [#179](https://github.com/SynArch-NL/WebArchi/issues/179)), one pull request each.
- **Refinement (2026-11-22):** the plan [touch-shell-plan.md](touch-shell-plan.md) (the requirements, the design, the iteration's issues in the milestone, fourteen decisions, the risks), with [ADR-0020](adr/0020-touch-shell.md). The user chose the next iteration for it; its number follows iteration 22, as iteration 20 came before 18 and 19.

## 5. Decision points

Decisions taken are in the [ADR index](adr/README.md), with their letters. The ones still open are GitHub issues with the label `waiting-for-user`: F, the product name ([#81](https://github.com/SynArch-NL/WebArchi/issues/81)), before any publication outside the own organisation, and S, Sketch and Canvas ([#86](https://github.com/SynArch-NL/WebArchi/issues/86)), at the start of iteration 19.

## 6. Design direction for the domain model in RDF

This was the starting point for iterations 2 and 4; where it differs from the ADRs, the ADRs apply. The vocabularies and namespaces are decided in [ADR-0005](adr/0005-rdf-namespaces.md), the metamodel in RDF (naming, rules and viewpoints as data, structural shapes) in [ADR-0006](adr/0006-metamodel-in-rdf.md), and the mapping of models in [ADR-0007](adr/0007-rdf-mapping-of-models.md).

- **Two own vocabularies** ([ADR-0005](adr/0005-rdf-namespaces.md)):
  - `am:` (`https://synarch.nl/ns/archimate#`) for the ArchiMate language: element and relationship classes, abstract categories, relationship attributes, viewpoints, and the relationship rules as data (generated from `archimate.ecore`, `relationships.xml`, and `viewpoints.xml`), with alignment triples to `https://purl.org/archimate#`;
  - `mdl:` (`https://synarch.nl/ns/modelling#`) for model, folder, view, diagram object, connection, bendpoint, profile, property, and feature.

  Existing vocabularies are reused where they fit: `rdfs:label` for names, `dcterms:description` for documentation, `prov:` for provenance, and SKOS for value lists. No existing ArchiMate ontology is usable as the storage vocabulary ([research/archimate-ontologies.md](research/archimate-ontologies.md)).
- **IRIs with model scope:** `<SEMANTIC_BASE_IRI>model/<modelId>/<kind>/<archiId>`. The Archi ID is kept as a literal (development agreements §6).
- **Relationships as resources:** with `source`/`target` to concepts or to other relationships. Relationship types are classes, not predicates, so relationships can have their own properties and specializations.
- **Explicit order:** properties, folder contents, the z-order of children, and bendpoints get a sequence number. Duplicate keys in properties remain possible.
- **Generic features:** name/value per object, so unknown features from newer Archi versions are kept.
- **Viewpoints, concept types, and enumerations as SKOS concepts or classes** in the installed metamodel. The app-api can then read them from OneDB, and the code does not need to duplicate them.
- **SHACL for structure:** required fields, cardinality, datatypes, and enumerations. The ArchiMate relationship rules are enforced in the app-api (decision D, [ADR-0003](adr/0003-relationship-rules-as-data.md)), because they are too heavy as SHACL per write.

## 7. Test strategy across the plan

| Layer | From | Source of test cases |
| --- | --- | --- |
| Unit and property-based (`core`, `archimate-io`, `notation`) | 2 | Translated Archi tests (archi-analysis §7); generated models (fast-check) |
| Round trip (file ↔ memory ↔ OneDB) | 3, 4 | Reference models; from iteration 3 mandatory for every change that affects the model |
| Contract (OpenAPI, HealthyData client) | 5 | OpenAPI documents; daily run against HealthyData `main` |
| Smoke (`webarchi-smoke`) | 2 | Per process action and per read model; the read smoke with a database fingerprint |
| GUI (Playwright) | 7 | Flows per GUI slice |
| Visual regression | 8 | Reference images from the Archi CLI (frozen, subject to review), compared in CI since issue #388 (`pnpm compare:archi`); since issue #293 the notation's own drawings as frozen markup, compared in `pnpm check` |
| Exchange | 17 | Reference output of the Archi CLI for CSV and the exchange format |
| Performance | 4 | Budgets from the iteration 4 ADR; measurement per read model and mutation in the smoke tests |

Every iteration ends with the full relevant smoke suite on a clean smoke stack, with HealthyData at the current `main`, and with an updated preview (`AGENTS.md`).

## 8. Way of working per iteration

1. A branch per issue from `main`; the detailed design is in the first workset of the iteration, and its refinement is recorded as the issues of its milestone. Whoever starts an iteration, or a batch of issues, first goes through the open alerts of the code scan ([testing.md, "The code scan"](testing.md#the-code-scan)).
2. Per feature: read the Archi sources, record the behaviour and edge cases, confirm the strategy (generate, port, rebuild, improve), and put the reason for any deviation in the commit summary.
3. When porting: first translate Archi's test cases, then the implementation. The source files are named in a header comment and in `THIRD_PARTY_NOTICES.md`.
4. GUI according to the slice protocol, with the Archi reference behaviour in the screen intent.
5. A commit summary for every workset. At the end of the iteration: update this plan with deviations, new insights, and the next iteration, and record the decisions taken in the [ADR index](adr/README.md). Where the iteration stands is its milestone, which the README's roadmap links; a new milestone gets its link there.

## 9. Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| SHACL validation per mutation is too slow for interactive editing | High | Measured in iteration 4, before the editor, and met for a single edit since HealthyData validates incrementally (development agreements §9). If it returns: more compact geometry storage, smaller SHACL scope, or a generic HealthyData proposal (with approval). |
| Visual fidelity of 104 figures and the routing | High | Pure geometry functions, reference images from the Archi CLI, and splitting per figure group. Routing implemented by us (EPL boundary). |
| Data loss in the round trip (features, newer model versions) | High | Keep features generically, the kitchen sink model, and the round trip as a permanent regression requirement |
| The chosen diagram engine falls short later | Medium | Prototyped with the hardest cases in iteration 6 ([ADR-0012](adr/0012-diagram-engine.md)); the engine stays framework-independent |
| Changes in HealthyData `main` break WebArchi | Medium | Daily CI run, contract check, and the procedure in `AGENTS.md` |
| Archi upstream evolves (new features, ArchiMate version) | Medium | Update the submodule deliberately, rerun the generators, and record differences in the commit summary. Keep features generic. |
| Licences (EPL draw2d, The Open Group XSDs, trademarks) | Medium | archi-analysis §9: do not copy EPL code; the XSDs are redistributed under the MIT licence of Archi's plug-in (decided 2026-10-18, the [ADR index](adr/README.md#other-decisions)); decision F |
| Size (more than 20 iterations) | Medium | Milestones with standalone value; reassess the plan per iteration |
| Interruptions (for example when credits run out) | Low | Small, pushed commits per workset and the exact next step on the issue as the resume point (development agreements §11) |

## 10. Deliberately out of scope (for now)

- Jasper reports, Eclipse plug-in management (p2/dropins), the browser editor, Eclipse help and cheat sheets, update checks, and network preferences.
- A scripting API in the style of jArchi. It is taken up as a separate design question after M3; the isomorphic core makes it technically possible.
- Real-time co-editing at drawing level (CRDT). Concurrent work goes through operations with conflict detection (iteration 21).
