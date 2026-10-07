# Commit summary: iteration 2, metamodel generator and relationship matrix

## Scope

Workset 2 of iteration 2: a generator that turns Archi's metamodel sources into committed TypeScript tables in the new package `packages/core`, the port of Archi's `RelationshipsMatrix` on top of those tables, the tests against the Archi XML files, the CI generator check, and `THIRD_PARTY_NOTICES.md`.

## Main changes

- **Generator** (`scripts/generate-metamodel.mjs`, `pnpm generate:metamodel`, `pnpm generate:check`):
  - `scripts/lib/xml.mjs`: a small element tree on top of `saxes` (new root dev dependency, the XML parser chosen in technology-choices).
  - `scripts/lib/archi-metamodel.mjs`: parses the Archi sources and builds a validated, neutral metamodel description. It fails on any inconsistency: unknown or duplicate key letters, unknown concepts in the matrix or a viewpoint, duplicate sources, targets, or viewpoints, element or relationship types missing from Archi's class groups, unknown supertypes or reference types, and invalid defaults.
  - `scripts/lib/metamodel-typescript.mjs`: renders the description as `packages/core/src/generated/metamodel.ts` and formats it with the repository's Prettier configuration, so regeneration is byte-for-byte reproducible.
- **Generated module** `packages/core/src/generated/metamodel.ts`:
  - `ARCHI_SOURCE_COMMIT`;
  - `ELEMENT_CATEGORIES` (strategy … implementationMigration, other, connector) and `ELEMENT_TYPES` (61) in Archi's order;
  - `RELATIONSHIP_TYPES` (11) in the order of `getRelationsClasses()`;
  - `RELATIONSHIP_KEY_LETTERS`, `RELATIONSHIP_MATRIX` (62 sources × 62 targets, raw key letters), and `RELATIONSHIP_MATRIX_VERSION` (`3.2`);
  - `VIEWPOINTS` (25, collections expanded into element and relationship types) and `VIEWPOINTS_VERSION`;
  - `METAMODEL_CLASSES` (every class of `archimate.ecore` with supertypes, attributes with their EMF default values, references, and the XML names and kinds of the ExtendedMetaData annotations) and `METAMODEL_ENUMS` (`FolderType`);
  - the derived types `ElementType`, `RelationshipType`, `ConceptType`, `MatrixConcept`, `ElementCategoryId`.
- **`packages/core`** (new workspace package `@webarchi/core`, exported as TypeScript source):
  - `src/metamodel.ts`: `isElementType`, `isRelationshipType`, `isConceptType`, `getElementCategory`, `getMetamodelClass`, `isSubtypeOf` (EMF `isSuperTypeOf` semantics);
  - `src/relationships-matrix.ts`: `RelationshipsMatrix` and the instance `relationshipsMatrix` with `getRelationKeyMap`, `getRelationKeys`, `isValidRelationshipStart`, `isValidRelationship`, `getRelationshipDerivation`, `getRelationshipsByDerivation`, `getTargetRelations`;
  - separate TypeScript projects for `src` (no Node types) and `test` (Node types), like `apps/web`.
- **Tests:**
  - `packages/core/test/relationships-matrix.test.ts`: all cases of Archi's `RelationshipsMatrixTests`; all 62 × 62 × 11 combinations compared with `relationships.xml` (3,844 pairs, 11,569 allowed relationships); relationship types looked up as the `Relationship` pseudo concept; `isValidRelationshipStart` for every source and type; uppercase (direct) letters and error cases with small tables.
  - `packages/core/test/viewpoints.test.ts`: all 25 viewpoints with names and expanded collections compared with `viewpoints.xml`, plus the organization viewpoint of Archi's `ViewpointManagerTests`.
  - `packages/core/test/metamodel.test.ts`: categories and order, relationship order, every ecore class in file order, the supertype hierarchy, and the defaults and XML names that matter for import, export, and diagram storage.
  - `packages/core/test/archi-sources.ts` reads the Archi XML files with its own simple parsing, independent of the generator's parser.
  - `scripts/lib/archi-metamodel.test.mjs`: the parsers and `buildMetamodel` on synthetic sources, every rejection path, and a check that the committed module equals a fresh generation.
- **Architecture rules** (`.dependency-cruiser.cjs`): the isomorphic packages (`core`, `archimate-io`, `notation`) use no Node built-ins; packages import nothing from `scripts/`; package `src` code imports no devDependencies. Both new rules were verified with a deliberate violation.
- **CI** (`.github/workflows/ci.yml`): the `checks` job checks out the Archi submodule and runs `pnpm generate:check`. `pnpm check` runs it first as well.
- **`THIRD_PARTY_NOTICES.md`** (new): Archi's MIT notice and the list of derived parts.
- **Documentation:** `README.md` (layout, licence section), `docs/development-agreements.md` (§5 layout, §8 generated assets, §11 CI jobs), `docs/testing.md` (submodule requirement, test layers, generated code), `docs/todo.md`.

## Affected Archi sources

Relative to `archi-master/com.archimatetool.model/` at `fbfa447`:

- generated from: `model/archimate.ecore`, `model/relationships.xml`, `model/relationships-keys.xml`, `model/viewpoints.xml`, the `get*Classes()` methods of `src/com/archimatetool/model/util/ArchimateModelUtils.java`, and the collections of `src/com/archimatetool/model/viewpoints/ViewpointManager.java`;
- ported: `src/com/archimatetool/model/util/RelationshipsMatrix.java`;
- test cases translated: `tests/com.archimatetool.model.tests/src/com/archimatetool/model/util/RelationshipsMatrixTests.java` and the organization case of `…/viewpoints/ViewpointManagerTests.java`.

## Deviations from Archi

| Archi | WebArchi | Reason |
| --- | --- | --- |
| Parses `relationships.xml` and `viewpoints.xml` at runtime | Tables generated at build time and committed | Isomorphic code without an XML parser in the browser; reviewable diffs when Archi changes |
| Logs and skips inconsistent entries | The generator fails | A source change must never silently drop rules |
| Matrix and viewpoint entries may name any `EClassifier` | Only element types and the `Relationship` pseudo concept in the matrix; only element and relationship types in viewpoints | Stricter input; Archi ignores the other cases anyway |
| Concept types are `EClass` objects | Type names (`'BusinessActor'`) with union types | No EMF in WebArchi |
| `getRelationsKeyMap()` and `getRelationshipsByDerivation()` return unmodifiable collections (tested with `UnsupportedOperationException`) | `ReadonlyMap` and a fresh `ReadonlySet` | Immutability is enforced by the type system; the translated tests check the contents instead |
| Viewpoint names from localised `$nl$` files | English names only | OneDB has no language tags; translations belong in i18n files (archi-analysis §4.2) |

## Validation

- `pnpm check` (generator check, typecheck, lint, format, depcruise, 79 unit tests): passed.
- The staleness detection was verified: a deliberately edited generated module made `pnpm generate:check` and three tests fail; the module was then regenerated.
- **Smoke tests:** the change does not touch the app-api, web, or runtime contracts, but it changes the lockfile that the Docker images install from. The smoke stack was rebuilt and the smoke suite run: the Docker images build, and 7 of 7 smoke steps passed against HealthyData `e4bbfa1` (`origin/main`).
- **Preview:** no update needed; nothing that runs in the preview changed.

## Limitations and follow-up

- Concept-level rules (junctions, `hasDirectRelationship`, `getValidRelationships`, viewpoint checks) and Archi-style IDs follow in workset 3, with property-based tests.
- The Turtle output of the same generator follows in workset 4.
- `@webarchi/core` is exported as TypeScript source. How the app-api image builds and runs it is settled in workset 6, when the app-api first imports it.
