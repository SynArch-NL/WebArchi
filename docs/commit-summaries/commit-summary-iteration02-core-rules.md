# Commit summary: iteration 2, relationship rules, viewpoints, and IDs in packages/core

## Scope

Workset 3 of iteration 2: port Archi's relationship rules on concepts (including the junction rules), the viewpoint rules, and Archi-style ID generation to `packages/core`, on top of the generated tables and `relationshipsMatrix` of workset 2. Archi's test cases were translated first; property-based tests with fast-check were added on top.

## Main changes

- **`packages/core/src/relationship-rules.ts`:**
  - `ConceptRef` (`id`, `type`), `RelationshipRef` (with `source` and `target`), and `RelationshipGraph` (`outgoing`, `incoming`), with the in-memory `createRelationshipGraph`. The browser store and the app-api can both offer this view of a model, so the same rules run in both.
  - `isValidRelationshipStart` and `isValidRelationship` with the junction rules: all relationships of a junction have one type; every concept that leads into a source junction must allow the relationship to the target; the source must allow it to every concept a target junction leads to; aggregation and composition from a Grouping or Location are exempt (ArchiMate 3 Appendix B, Archi issue #1229).
  - `hasDirectRelationship`, `getAllRelationshipsForConcept`, `getValidRelationships` (concepts in a graph), `getValidRelationshipTypes` (concept types), and `sortConceptTypes`.
- **`packages/core/src/viewpoints.ts`:** `NONE_VIEWPOINT`, `getViewpoint`, `getAllViewpoints` (none first, then by name as Java's `String.compareTo`), `isAllowedConcept` (empty lists allow everything; Junction and Grouping are always allowed), and `isAllowedViewComponent`, which checks a connection and both of its ends recursively.
- **`packages/core/src/ids.ts`:** `createArchiId` (`id-` followed by a UUID without dashes) through the Web Crypto API, available in browsers and Node; the UUID source can be injected for tests.
- **Tests** (`packages/core/test/`):
  - `relationship-rules.test.ts`: the relationship cases of Archi's `ArchimateModelUtilsTests` (`hasDirectRelationship`, derivation, `getValidRelationships`, `getAllRelationshipsForConcept`, `sortClasses`, the class groups, and the six Grouping/Location junction cases), plus junction cases beyond Archi's tests: the checks through a source and a target junction, the single-type rule, the Grouping bypass, the start rule, and relationships to relationships.
  - `relationship-rules.property.test.ts`: exhaustively, without existing relationships, the rules accept exactly the matrix for every pair of the 72 concept types and every relationship type. On random models with junctions, Groupings, Locations, and relationships between relationships (500 runs per property): the rules never allow what the matrix forbids; without an applicable junction rule or direct relationship they equal the matrix; junctions keep one type; a relationship never connects to its own ends, and `hasDirectRelationship` is symmetric; the valid relationships are a subsequence of the matrix types.
  - `viewpoints.test.ts`: Archi's `ViewpointManagerTests` translated, plus the rules for Junction and Grouping, empty relationship lists, a viewpoint with relationship types, and connections to connections.
  - `ids.test.ts`: format, uniqueness, and the injected UUID source.
  - `test-model.ts`: a small model builder that stands in for Archi's EMF objects.
  - Removing the junction single-type check or the direct-relationship check made translated and property tests fail; the code was then restored.
- **Dev dependency:** `fast-check` in `packages/core`.
- **`THIRD_PARTY_NOTICES.md`:** the newly ported parts and translated tests.

## Affected Archi sources

Relative to `archi-master/` at `fbfa447`:

- ported: `com.archimatetool.model/src/com/archimatetool/model/util/ArchimateModelUtils.java` (`isValidRelationshipStart`, `isValidRelationship`, `isGroupingOrLocationAggregationOrCompositionRelationship`, `hasDirectRelationship`, `getValidRelationships`, `getAllRelationshipsForConcept`, `sortClasses`), `…/viewpoints/ViewpointManager.java`, `…/viewpoints/Viewpoint.java`, `…/viewpoints/messages.properties` (`None`), and `…/util/UUIDFactory.java` (`createID`);
- test cases translated: `tests/com.archimatetool.model.tests/src/com/archimatetool/model/util/ArchimateModelUtilsTests.java` and `…/viewpoints/ViewpointManagerTests.java`.

## Deviations from Archi

| Archi | WebArchi | Reason |
| --- | --- | --- |
| Rules take EMF concepts with source and target relationship lists | Rules take plain concept values and a `RelationshipGraph` | No EMF; the app-api builds the graph from OneDB, the browser from its store |
| `getValidRelationships` is overloaded for `EClass` and concepts | `getValidRelationshipTypes` for types, `getValidRelationships` for concepts | TypeScript has no overloading on runtime types |
| `sortClasses` sorts by any given master array | `sortConceptTypes` always uses Archi's full order | All callers in Archi use one of the category orders, which are consistent with it |
| `isAllowedDiagramModelComponent` takes diagram objects and answers true outside ArchiMate views | `isAllowedViewComponent` takes the concept types of a component and its ends | The caller only asks for ArchiMate views |
| Viewpoint names may be localised | English names | Translations belong in the user interface |
| `UUIDFactory.generateNewIDs` renews the IDs of copied object trees | Not ported yet | Needed with copy and paste (iteration 14) |

Archi behaviour that is kept on purpose, with a test: the exemption for Grouping and Location compositions applies to the single-type rule of a junction, but not to the check of the concepts that lead into a source junction.

## Validation

- `pnpm check` (generator check, typecheck, lint, format, depcruise, 123 unit tests): passed.
- **Smoke tests:** not affected. The change adds library code and tests in `packages/core`, which no app imports yet, and a dev dependency of that package. The lockfile change only touches the `packages/core` importer, which the filtered installs of the Docker images skip; workset 2 verified that kind of change with a full smoke run. **Preview:** no update needed.

## Limitations and follow-up

- The app-api starts using these rules with the relationship routes (iteration 9); `GET /api/metamodel` (workset 6) publishes the tables.
- The distinction between direct (uppercase) and derived (lowercase) relationships is supported by the matrix, but Archi's `relationships.xml` does not use uppercase letters yet, so every allowed relationship counts as derived.
