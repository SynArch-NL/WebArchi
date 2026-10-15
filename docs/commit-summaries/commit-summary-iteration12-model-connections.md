# Commit summary: iteration 12, the connection operations of the model

## Scope

Workset 4 of iteration 12 adds the connection operations to the app-api that change the model as well as a view:

- `reconnect`, with Archi's propagation to this view and the other views, the views it affects in its dry run, and an exact inverse;
- `invertRelationships`, which turns relationships round in every view;
- `setConnectionEnds`, the exact inverse of both;
- the model's ARM settings: `setArmSettings`, stored as features of the model, answered by the model's read model, and honoured by the scene that the web draws.

The GUI uses these operations from workset 5 on.

## Archi sources and strategy

All are Archi's own code (MIT). Their behaviour is rebuilt as operations.

- **`reconnect`** follows `ReconnectDiagramConnectionCommand` ("Change Source Connection" and "Change Target Connection") and the propagation in `ArchimateDiagramConnectionPolicy.getReconnectCommand` and `createArchimateReconnectCommand`:
  - a plain connection keeps a note, a group, or a view reference at an end;
  - a relationship's connection needs a concept at the new end, and the two ends are not both relationships;
  - when the new component shows another concept:
    - the relationship's end moves in the model, under the relationship rules, which see the relationship where it is, as Archi's policy checks it;
    - the relationship's other connections in this view move to the new component;
    - in every other view, a connection moves to the first component of the new concept in the view's depth-first order (Archi's `findDiagramModelComponentsForArchimateConcept`, with an object's connections before its children), or is deleted with what is attached to it when the view has none;
  - when the new component shows the same concept, only this connection moves;
  - a connection that becomes circular without bendpoints gets the three of a new one (`ReconnectDiagramConnectionCommand.execute`);
  - the bendpoints otherwise stay as they are, relative to the new end, as in Archi.
- **`invertRelationships`** follows `InvertConnectionAction` and `InvertConnectionCommand` ("Invert Connection Direction"):
  - it is refused unless the rules allow the reverse with the relationship where it is (`canExecute`);
  - every connection of the relationship in every view swaps its ends, with its bendpoints reversed and their offsets swapped (`invertedBendpoints` of workset 2);
  - the text position stays, since `invertConnectionLabels` is off by default.
- **`setConnectionEnds`** sets the ends of connections and relationships exactly, with each connection's place in its source's list, its place at its target, and its bendpoints. It is the undo of both operations, as Archi's commands restore ends and list places.
  - Under the relationship rules it sees a moving relationship as gone from its old ends.
  - It refuses a relationship whose ends change while one of its connections is left out.
- **The ARM settings** follow `ConnectionPreferences` and `PreferenceInitializer`. Archi keeps them per workspace; WebArchi keeps them per model (archi-analysis §4.4, the refinement):
  - they are stored as features of the model named `arm.*`, a flag as `true` or `false` and a list of types as class names in ARM's order;
  - a setting at its default is not stored, so a model with Archi's defaults has no such features;
  - an `.archimate` file keeps the features, and Archi ignores them.

## Deviations from Archi

- **The warning comes before the change.** A dry run answers `affectedViews`, the other views whose connections a reconnect moves or deletes, so that the GUI can ask before the change (refinement). Archi asks after it and undoes when the user answers No.
- **The undo is a `setConnectionEnds`, with a `restore` of what was deleted, not a reconnect back.** A reconnect back could not undo a move exactly: an object can occur more than once in a view, and "the first object of the concept" may not be where a connection was. The inverse of a reconnect that deletes connections is a compound of the two.
- **A compound flattens the inverse of an operation within it** that is a compound itself (the inverse of such a reconnect), since a compound holds single operations only.
- **A `setConnectionEnds` checks the rules as if the moving relationship were gone from its old ends.** Archi's commands check with the relationship in place. Leaving it out is no stricter, so an inverse is never refused for the relationship itself.

## Main changes

- **The contracts:**
  - **`apps/app-api/src/models/operations-contract.ts`:** `ReconnectOperation`, `InvertRelationshipsOperation`, `SetConnectionEndsOperation`, and `SetArmSettingsOperation`, and `affectedViews` in the answer of an operation;
  - **`apps/app-api/src/models/read-contract.ts`:** `ArmSettings`, and `arm` in `ModelDetails`.
- **`apps/app-api/src/models/operations.ts`:**
  - `buildReconnect`, `buildInvert`, and `buildSetConnectionEnds`. A reconnect deletes in an overlay first and then sets the ends, as one change with one last change of the model;
  - `setArmSettings` as an edit of the model's features;
  - `checkRelationship` can leave a moving relationship out;
  - the compound takes the operations of a compound inverse;
  - the dry run and the answer carry `affectedViews`.
- **`apps/app-api/src/models/reader.ts`:** the model's read answers its ARM settings, with Archi's defaults for what it does not store.
- **`packages/core/src/nested-relations.ts`:** `ARM_FEATURES`, `armSettingsOf`, and `withArmSettings`, the settings as features of a model.
- **`apps/web`:**
  - `ViewEditor` builds the scene with the model's ARM settings, waiting for the model's read; it falls back to Archi's defaults when that read fails;
  - `ownVersions.ts` follows the new operations;
  - the frozen fixtures are recorded again, deliberately, for the new `arm` field of the model's read.
- **The generated client and its OpenAPI document** are regenerated.

## Tests

- **`apps/app-api/test/model-connections.test.ts`:**
  - **`reconnect`:**
    - a plain connection's target and source moved and undone, back to the view and the versions as read;
    - the refusals: a plain connection between two goals, a component of another view, and a stale version;
    - a relationship shown in three views, reconnected to a goal that one other view shows twice and the other view not at all. The dry run names both views and writes nothing. The connection in this view moves with its bendpoints, the connection in the first other view goes to the first of the two goals, and the one in the second other view leaves it. The undo brings back all three views and the relationship, with their versions;
    - another object of the same concept: only the connection moves, and the relationship keeps its version;
    - a plain connection that becomes circular gets the three bendpoints, and the undo removes them;
    - the refusals: a composition from a goal to an actor (`InvalidRelationship`) and a relationship's connection to a note (`InvalidConnection`).
  - **`invertRelationships`:**
    - the ends swap in the model and in all three views, with the bendpoints of `InvertConnectionCommandTests`, and the undo restores the views and the versions exactly;
    - a type that the matrix allows one way only is refused.
  - **`setConnectionEnds`:** the refusals of a relationship's new ends without all its connections, of ends that do not show the relationship's ends, and of an empty edit.
  - **`setArmSettings`:**
    - Archi's defaults first;
    - the new settings in the model's read and as features in the export;
    - the undo back to the defaults and the version;
    - a stale version.
- **`apps/app-api/test/round-trip.test.ts`:** a step for each of the four new operations. The export reads as the stored model and passes Archi's model checker, model features included.
- **`apps/app-api/test/models.test.ts`:** the model's details answer Archi's default ARM settings.
- **`packages/core/test/nested-relations.test.ts`:** the settings as features. Only what differs from the defaults is stored, and it reads back. A stored setting is replaced in its place, once. A value that is not one reads as the default.
- **`tests/integration/operations-smoke.mjs`:** "app-api reconnects a connection across views, turns a relationship round, sets the ARM settings, and undoes it all". The dry run names the other view; the connection leaves the view that lacks the new end; the relationship turns round; the model answers its settings; and the inverses bring the view and the model back.
- **`tests/integration/measure-mutations.mjs`:** `reconnect` (the relationship's end moves too), `invertRelationships`, and `setArmSettings`.

## Validation

- **Checks:** `pnpm check` passed in full: the generators, typecheck, lint, format, and dependency rules.
- **Tests:** `pnpm test` passed (1454 tests in 122 files), the web on the fixtures recorded again, and `pnpm test:performance` (6 tests).
- **The smoke stack:** started clean with `pnpm stack:test:down` and `pnpm stack:test:up`. On it:
  - `node scripts/record-web-fixtures.mjs` recorded the web fixtures again. The diff adds `arm` to the model's details. The recorded operations change their versions and times, as on every recording, since the copy they edit has a new model ID;
  - `pnpm smoke:integration` passed all 77 steps on HealthyData `main` `a7c0f3a`. Timings: the setup compound 675 ms, `reconnect` 747 ms, `invertRelationships` 604 ms, and `setArmSettings` 401 ms.
- **Mutation budget:** measured with `pnpm measure:mutations` on a clean smoke stack. Every new operation is within the budget of 1 s. The table gives medians, of 10 runs on Archisurance and 5 on the largest view of the large model of 197,051 triples:

  | Operation | Archisurance | Large model |
  | --- | --- | --- |
  | `reconnect` of a connection to an object of another element (the relationship's end moves too) | 455 ms (p95 712 ms) in 47 HealthyData calls, inverse 322 ms | 490 ms (p95 548 ms) in 41 calls, inverse 412 ms |
  | `invertRelationships` of one relationship with its connection | 405 ms (p95 508 ms) in 29 calls, inverse 370 ms | 465 ms (p95 614 ms) in 29 calls, inverse 406 ms |
  | `setArmSettings` of the model | 305 ms (p95 358 ms) in 4 calls, inverse 298 ms | 397 ms (p95 413 ms) in 4 calls, inverse 350 ms |

  The large model imported in 120 s, just under the app-api's write timeout of 120 s. The backlog keeps this, as before.
- **Preview:** rolled out with `pnpm stack:preview:update`.
- **Golden images:** not affected. The scene hides the same connections under the default settings, which every imported model has.

## Known limitations and follow-up

- **The first component of a concept in another view** follows Archi's depth-first order by the stored places. A connection to a connection inside that order is placed by the place of its source object, which is close to Archi's iterator but not proven equal for connections nested on connections.
- **A reconnect reads several resources per connection** of the relationship, in every view. The measurements give the cost for a relationship with one connection.
- **The GUI** of reconnect, invert, and the ARM settings: worksets 8 and 10.
