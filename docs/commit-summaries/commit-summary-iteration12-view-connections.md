# Commit summary: iteration 12, the connection operations of a view

## Scope

Workset 3 of iteration 12 adds the connection operations of a view to the app-api:

- **Archi's connection rules in `addComponents`:** plain connections need a note, a group, or a view reference at one end, and circular connections are allowed.
- **`setBendpoints`:** sets the bendpoints of connections.
- **`setConnectionRouter`:** sets the router of a view.

Each operation has its contract, inverse, refusals, round trip, smoke step, and measurement. While testing, the workset found and fixed a defect of iteration 11: an added or restored connection took a place at its target that a stored connection already had, after which the view could no longer be read.

## Archi sources and strategy

All of these are Archi's own code (MIT). The behaviour is rebuilt as operations; nothing is ported beyond the rules of workset 2.

- **`ArchimateDiagramConnectionPolicy.isValidConnection`:** the plain connection's rule. The new `isValidPlainConnection` in `core` holds it by the classes of the ends, and agrees with `isValidConnection` (workset 2).
- **`CreateDiagramConnectionCommand`:** a connection from an object to itself is allowed. The client sends Archi's three bendpoints of a new circular connection with it (`circularConnectionBendpoints`, workset 2), as the palette and the Magic Connector will.
- **`CreateBendpointCommand`, `MoveBendpointCommand`, `DeleteBendpointCommand`, and `DeleteBendpointsAction`:** one `setBendpoints` with the whole list of every connection that a gesture or an action changes. The inverse sets the old lists back.
- **`ConnectionRouterAction` and `ConnectionRouterTypeCommand` (`IDiagramModel.connectionRouterType`):** `setConnectionRouter` with 0 for Manual and 2 for Manhattan. It also accepts 1, the shortest path router that Archi no longer offers, so that an undo restores a view that has it. The bendpoints stay stored under Manhattan, as in Archi.

## Main changes

- **The contract (`apps/app-api/src/models/operations-contract.ts`):** `Bendpoint`, `SetBendpointsOperation`, and `SetConnectionRouterOperation`, in the union of single operations. The generated client and the OpenAPI document are regenerated.
- **The operations (`apps/app-api/src/models/operations.ts`):**
  - **`setConnectionRouter`** is a text operation on a view: any diagram model, since Archi's action is in every diagram editor.
  - **`setBendpoints`** is a component edit next to `setBounds`. It refuses a diagram object with `NotApplicable`, keeps the connection's place among the connections that end at its target, and names a connection only once.
  - **`addComponents`:**
    - allows a connection from an object to itself, and refuses only a connection to itself;
    - refuses a plain connection without a note, a group, or a view reference at an end with the new 400 `InvalidConnection`. A plain connection is never an end.
  - **The defect of iteration 11 (`buildRestore`, used by `addComponents` and `restore`):** a connection to a stored component now takes the place it is given when no stored connection has it, and otherwise the place after the last one. The given places are kept first. The stored connections that end at the target are read in the same round of reads.
    - Before the fix, the part that was written counted only its own connections. An added connection, such as one from a drop of the model tree, took place 0 at a target that already had a connection there.
    - The undo of a delete could hit the same collision after another connection took the place meanwhile.
    - The view read then answered 500 `StoredModelInvalid` ("Two connections have position 0").
- **`packages/core`:** `isValidPlainConnection`, tested against `isValidConnection` for every pair of classes.
- **`apps/web/src/editing/ownVersions.ts`:** the client follows its own versions over the new operations as it does over `setBounds`.

## Comparable paths checked for the defect

- **The other writers of a connection keep its stored place:**
  - `buildText`, for a connection's name and documentation;
  - the component edits (`setBendpoints`);
  - a duplicate of a view and an import, which write whole views whose places are counted within them;
  - `reparentComponents`, which moves objects, while their connections keep their triples.
- **The web writes connections only through `addComponents`,** from a drop of the model tree, and restores them through the inverse of a delete. Both now go through the fixed path.
- **The workset 4 operations that move connection ends** (`reconnect`, `invertRelationships`) will write the place at the new target with the same rule.

## Tests

- **`apps/app-api/test/connection-operations.test.ts`:**
  - **circular and plain connections:**
    - a circular connection with its three bendpoints;
    - plain connections from a note to itself and to a relationship's connection, from a group to a goal, and from a goal to a note;
    - the refusals: a plain connection between two goals, one to a plain connection, and a connection to itself;
  - **`setBendpoints`:**
    - created, moved, and deleted, then undone to the version as read, with the versions of the view and the ends unchanged;
    - no change for the same list;
    - the refusals: a diagram object, a stale version (409 with the conflict), and a connection named twice;
  - **`setConnectionRouter`:** Manhattan and back with the bendpoints kept; the shortest path router restored; a stale version; a value outside 0, 1, and 2;
  - **the regression tests of the defect:** two added connections after the stored one at their target; and a restored connection placed after one that took its place meanwhile.
- **`apps/app-api/test/round-trip.test.ts`:** a step for each new operation (a plain connection, a circular one with its bendpoints, the bendpoints of a connection, and Manhattan routing). The export reads as the stored model and passes Archi's model checker.
- **`tests/integration/operations-smoke.mjs`:** "app-api draws connections". The step covers:
  - a new relationship with its connection as one compound;
  - a note with a plain connection to a goal that has a connection already, whose two places are checked, and a circular one with its bendpoints;
  - the refusal of a plain connection between two goals;
  - a bendpoint edit, and a stale one (409);
  - Manhattan routing;
  - all of it undone, back to the view as it was.
- **`tests/integration/measure-mutations.mjs`:** a new relationship with its connection, `setBendpoints`, and `setConnectionRouter` on the largest view.

## Validation

- **Checks:** `pnpm generate:check`, `pnpm typecheck`, `pnpm lint`, and `pnpm format:check` passed.
- **Unit tests:** the app-api's tests passed (354 tests in 29 files).
- **Smoke:** after `pnpm stack:test:up`, `pnpm smoke:integration` passed all 76 steps on HealthyData `main` `a7c0f3a`. Timings: the compound 482 ms, `addComponents` 510 ms, `setBendpoints` 371 ms, and `setConnectionRouter` 433 ms.
- **Mutation budget:** every new operation is within the budget of 1 s. It was measured with `pnpm measure:mutations` on a clean smoke stack (`pnpm stack:test:down` and `pnpm stack:test:up`); the results are in the section below.
- **Preview:** rolled out with `pnpm stack:preview:update`.
- **Golden images:** not affected, because no drawing changed.

## Measurements

`pnpm measure:mutations` ran on a clean smoke stack with HealthyData `main` `a7c0f3a`. The table gives the medians: 10 runs on Archisurance, and 5 on the largest view of the large model (197,051 triples, 3300 elements, 132 views). The budget is 1 s.

| Operation | Archisurance | Large model |
| --- | --- | --- |
| A new relationship with its connection (a compound of `createRelationship` and `addComponents`) | 360 ms (p95 418 ms), inverse 292 ms | 607 ms (p95 877 ms), inverse 438 ms |
| `setBendpoints` of one connection | 272 ms (p95 361 ms), inverse 257 ms | 387 ms (p95 429 ms), inverse 372 ms |
| `setConnectionRouter` of the view | 237 ms (p95 254 ms), inverse 225 ms | 330 ms (p95 366 ms), inverse 338 ms |

- **The other operations** measure as in iteration 11. The duplicate of a view stays above the budget at 2.0 s, which the user accepted on 2026-10-12.
- **The large model** imported at its full size in 89 s.
- **A first run failed.** It ran on the smoke stack directly after the smoke suite, and could not import the large model:
  - HealthyData answered 503 `StorageUnavailable` after the write timeout, yet stored the model after all;
  - the next, smaller model then got 507 `DatasetFull`.

  This is the import near the write timeout that the backlog keeps. The run in the table starts from a clean stack, as `docs/testing.md` prescribes for the measurements.

## Known limitations and follow-up

- `reconnect`, `invertRelationships`, and the ARM settings are workset 4. The GUI uses these operations from workset 5.
