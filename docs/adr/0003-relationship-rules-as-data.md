# 0003. Relationship rules as data, enforced in the app-api

- Status: Accepted
- Date: 2026-10-06
- Resolves: open decision D from [development-agreements.md](../development-agreements.md) §12

## Context

ArchiMate allows a relationship between two concepts only for specific combinations of source type, target type, and relationship type. Archi records these rules in `com.archimatetool.model/model/relationships.xml`: 62 source concepts (61 element types plus `Relationship`), 3,844 source/target combinations, and 11,569 allowed combinations in total ([archi-analysis.md](../archi-analysis.md) §4.1). On top of the matrix, Archi applies procedural rules for junctions and for relationships between a concept and its own relationships (`ArchimateModelUtils.isValidRelationship`).

The rules are needed in two places: in the client for immediate feedback (palette, magic connector) and on the server for enforcement. HealthyData validates every write with SHACL Core against the entire final graph.

## Options

1. **Rules as data, enforced in the app-api.** The rule matrix and viewpoints are generated from Archi into TTL and installed in OneDB. The app-api enforces them with a pure evaluator from `packages/core`; the client uses the same evaluator for feedback. SHACL guards only the structure (required fields, cardinality, datatypes, enumerations).
2. **Rules as SHACL shapes.** Every allowed combination becomes a SHACL constraint, so HealthyData enforces it on every write. Fully declarative, but heavy per write: the junction rules need logic that SHACL Core expresses poorly, and thousands of alternatives would be evaluated on every mutation.
3. **Rules only in code.** A generated table in `packages/core`, not stored in OneDB. Simplest, but the rules cannot be queried as data in the database.

## Decision

Option 1.

## Consequences

- The generator in `scripts/` reads `relationships.xml`, `relationships-keys.xml`, and `viewpoints.xml` and produces both TTL assets (installed in OneDB) and a generated TS table (for unit tests and the installation check). A CI check verifies that both outputs are current.
- At runtime, OneDB is the authoritative source: the app-api reads the installed rules (cached) and exposes them to the client through the metamodel route. The evaluator in `core` is a pure function that takes the rule table as input.
- The installation verifies that the installed rules equal the generated assets.
- The junction rules and `hasDirectRelationship` are ported from Archi as pure functions, with Archi's tests as test cases.
- Every process action that creates or reconnects a relationship validates it in the app-api; invalid relationships are rejected with 400 and a reason code (development agreements §7); 409 stays reserved for concurrency conflicts and disallowed state transitions. The client never decides on its own.
- SHACL shapes cover structural constraints only. That keeps SHACL validation per write as light as possible, which matters for the storage measurements in iteration 4.
