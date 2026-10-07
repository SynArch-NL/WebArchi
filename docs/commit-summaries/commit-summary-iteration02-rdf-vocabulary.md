# Commit summary: iteration 2, the ArchiMate metamodel in RDF and its SHACL shapes

## Scope

Workset 4 of iteration 2: the `am:` vocabulary, the relationship rules and viewpoints as data, value lists, and SHACL Core shapes for model data, generated as Turtle by the metamodel generator; the minimal `mdl:` vocabulary; the new package `packages/semantic-install` with tests that check the assets against HealthyData's storage contract and validate the shapes the way HealthyData does. The design is recorded in ADR-0006.

## Main changes

- **Generator:**
  - `scripts/lib/archi-metamodel.mjs` reads four more Archi sources: the access types of `IAccessRelationship.java`, the junction types of `IJunction.java`, and the default concept names of the element and relationship UI providers (`messages.properties`). Source paths are now relative to `archi-master/`.
  - `scripts/lib/metamodel-turtle.mjs` (new) renders four Turtle files into `packages/semantic-install/assets/generated/`: `archimate.ttl` (classes, hierarchy, labels, alignment, properties, value lists, and the terms for rules and viewpoints), `relationship-rules.ttl`, `viewpoints.ttl`, and `archimate-shapes.ttl`.
  - `scripts/lib/generate.mjs` (new) runs the whole generator once for the CLI and the tests. `pnpm generate:check` now checks all five generated files and reports generated files that are no longer produced; `pnpm generate:metamodel` removes them.
- **Generated TypeScript:** `DEFAULT_NAMES`, `ACCESS_TYPES`, and `JUNCTION_TYPES` in `packages/core/src/generated/metamodel.ts`.
- **`packages/core/src/namespaces.ts`** (new): `AM_NAMESPACE`, `MDL_NAMESPACE`, `SHAPES_NAMESPACE`, `PURL_ARCHIMATE_NAMESPACE`, and `DEFAULT_SEMANTIC_BASE_IRI`; the Turtle renderer imports them, so the namespaces are defined once.
- **`packages/semantic-install`** (new workspace package `@webarchi/semantic-install`):
  - `assets/modelling.ttl`: `mdl:Model`, `mdl:model`, and `mdl:archiId`, written by hand;
  - `src/assets.ts`: the assets in installation order, `readAsset`, and `parseAsset` (N3);
  - `test/assets.test.ts`: every asset parses into the default graph; no language tags; only the literal datatypes that OneDB stores; blank nodes only in RDF lists; every `am:`, `mdl:`, and `shape:` term that is used is defined; fewer than 20,000 triples in total (16,368 now);
  - `test/vocabulary.test.ts`: the Turtle equals the tables of `packages/core`: one class with Archi's default name and its alignment per concept type, the class hierarchy below `ArchimateConcept`, the value lists, the key letters, all 3,841 non-empty rules, and all 25 viewpoints;
  - `test/shapes.test.ts`: the assets alone and a valid model conform; violations for a concept without a model or with two or empty Archi IDs, two names, a non-string documentation, a relationship without a target, with two sources, or with a target that is not a concept, and attribute values outside their value list or datatype;
  - `test/shacl.ts` validates with `shacl-engine` 1.1.2, `@rdfjs/data-model` 2.1.1, and `@rdfjs/dataset` 2.0.2, with shapes and data in one graph, as HealthyData's worker does; `test/rdfjs-modules.d.ts` declares the types these packages lack.
- **Generator tests** (`scripts/lib/archi-metamodel.test.mjs`): parsing of `.properties` files (including `\uXXXX` escapes), access types, and junction types (commented-out types are skipped); default names in the metamodel and the error for a missing one; the up-to-date check covers all generated files.
- **`.dependency-cruiser.cjs`:** resolves types-only packages such as `@rdfjs/types` through their `types` field.
- **ADR-0006** (new, accepted): naming, classes, value lists, rules and viewpoints as data, shapes, and blank nodes.
- **Documentation:** ADR index, `README.md` (layout), `docs/development-agreements.md` §8, `docs/development-plan.md` §6, `docs/testing.md` (generated code, the SHACL tests), `THIRD_PARTY_NOTICES.md` (the generated Turtle and the new sources), `docs/todo.md`.

## Affected Archi sources

Relative to `archi-master/` at `fbfa447`, read by the generator (no code ported in this workset):

- `com.archimatetool.model/src/com/archimatetool/model/IAccessRelationship.java` and `IJunction.java` (constants);
- `com.archimatetool.editor/src/com/archimatetool/editor/ui/factory/elements/messages.properties` and `…/relationships/messages.properties` (default names);
- the sources of workset 2.

## Deviations from Archi

| Archi | WebArchi | Reason |
| --- | --- | --- |
| Class names `ArchimateConcept`, `ArchimateElement`, `ArchimateRelationship`, `DependendencyRelationship` | `am:Concept`, `am:Element`, `am:Relationship`, `am:DependencyRelationship` in RDF | The permanent IRIs follow the ArchiMate specification and correct Archi's misspelling; the TypeScript tables keep Archi's names |
| `Junction.type` | `am:junctionType` | A property named `type` would be ambiguous next to `rdf:type` |
| Access type as an integer, junction type as a string | SKOS concepts with the Archi value as `skos:notation` | Value lists as data (development plan §6) |

## Validation

- `pnpm check` (generator check of five files, typecheck, lint, format, depcruise, 143 unit tests): passed.
- Removing `sh:minCount 1` from the target shape of relationships made the shapes test fail; the file was then restored, and `pnpm generate:check` confirmed it was current again.
- The `skos:exactMatch` names were checked once against `https://purl.org/archimate#` (`ontology/archimate.ttl` of AlbertoDMendoza/archimate_ontology, 2026-10-07): all 61 element classes and the 11 relationship properties exist. The tests do not access that ontology.
- **Smoke tests:** not affected in content; no app uses the new packages yet, and the installation on the stacks follows in workset 5. Because the lockfile gains about 400 packages for the `packages/semantic-install` importer, the smoke stack was rebuilt and the suite run: the Docker images build, and 7 of 7 smoke steps passed against HealthyData `e4bbfa1` (`origin/main`). **Preview:** no update needed.

## Limitations and follow-up

- The installer (skolemisation, batch writes, profiles, capability check) follows in workset 5; only then does HealthyData itself accept or reject the shapes.
- The rule functions of `packages/core` use the generated matrix directly. ADR-0003 makes OneDB the authoritative source; workset 6 lets the app-api build the matrix from the installed rules and pass it to the rules.
- `mdl:` and the shapes grow with the model mapping in iteration 4.
