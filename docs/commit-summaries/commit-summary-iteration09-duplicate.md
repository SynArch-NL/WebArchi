# Commit summary: iteration 9, duplicate

## Scope

Workset 12 of iteration 9 (the model edits API), on the branch `iteration09`. Elements and views are duplicated as Archi's `DuplicateCommandHandler` duplicates them:

- each copy is named with " (copy)";
- it goes to the end of the folder of its original, in the order of the selection;
- **an element** keeps its documentation, properties, features, and specialization, without relationships;
- **a view** is copied with everything it contains:
  - every object gets a new ID;
  - its connections join the copies;
  - its components keep their concepts and view references.

The inverse deletes the copies. A redo with the same client ID creates the same copy again.

## Archi sources

Archi's own code, MIT; only behaviour is taken over. GEF's `Command` and EMF's `EcoreUtil` are EPL; their behaviour is rebuilt, not their code.

- **`views/tree/commands/DuplicateCommandHandler`:**
  - `canDuplicate`: elements and diagram models only;
  - `DuplicateElementCommand`: `getCopy()`, the name plus " (copy)", appended to the folder of the original;
  - `DuplicateDiagramModelCommand`: `EcoreUtil.copy` and `UUIDFactory.generateNewIDs`, the name plus " (copy)", appended to the folder of the original.
- **`model/impl/ArchimateConcept.getCopy`:** `EcoreUtil.copy` with a new ID. References outside the copy (the specialization) stay; the relationships are not part of an element.
- **`messages.properties`:** `DuplicateCommandHandler_3=(copy)`.
- **Tests mirrored, from `DuplicateCommandHandlerTests`:**
  - `testDuplicateArchimateElements`;
  - `testDuplicateDiagramModel`;
  - `testDuplicateDiagramModel_AddsConnectionsToConnections`;
  - `testCorrectDiagramReferencesAfterDuplicateDiagram`.

## Deviations

- **The IDs within a copied view derive from the ID of the copy and the ID of their original** (`id-` and 32 hex digits of a SHA-256). A redo with the client's ID then creates the same copy again, as Archi's redo keeps its copy (ADR-0014).
- **A relationship in the selection is answered with 400 `NotApplicable`.** Archi leaves it out of the selection silently.
- **Folders are no targets of the operation.** The contract allows a concept or a view only.

## Main changes

**`apps/app-api/src/models/duplicate.ts` (new):** `copyObject` copies an object with everything it contains, by the features of the metamodel:

- containments are copied;
- every ID gets a new value;
- references to objects within the copy follow the copies; references outside it stay;
- the name is followed by " (copy)".

**`apps/app-api/src/models/operations.ts`:**

- `subtreeOf` reads an object with everything it contains, one search per level, as the reader reads a view;
- `duplicate`:
  - reads each original;
  - checks the copies' IDs (409 `ObjectExists`);
  - places each copy at the end of the folder of its original, in the order of the selection;
  - writes the copies through the partial mapping;
  - answers a delete of the copies as the inverse.

**The contract:** `DuplicateOperation` with `targets: [{ target, id? }]`.

**The generated client:** regenerated.

## Tests

**`apps/app-api/test/duplicates.test.ts` (new):**

- Two elements are copied to the end of their folder, at places 2 and 3, with:
  - " (copy)";
  - documentation, properties, and specialization;
  - no relationships, although their originals have one.
- A view of Archisurance with connections is copied:
  - every object has a new ID;
  - references within the view follow the copies; references to concepts and views stay;
  - the copy shows the same concepts.
- The copy counts among the views of its concepts ("Used in Views").
- The inverse deletes the copy, and a redo with the client's ID gives the same versions; a third run answers 409 `ObjectExists`.
- 400 `NotApplicable` for a relationship; 404 for a missing view.
- The exported model holds the copy of the view once.
- **`copyObject`:**
  - a connection to a connection is copied between the copies (`AddsConnectionsToConnections`);
  - an object without a name becomes " (copy)", as in Archi.

**`tests/integration/operations-smoke.mjs`:** the first view of the imported Archisurance with connections is duplicated, read with the same concepts, and deleted through the inverse.

## Validation

- **`pnpm check`:** passed with 1136 tests and the 6 performance budgets.
- **Integration smoke:** 59/59 steps on a smoke stack rebuilt from clean. The duplicate of the view took 2078 ms; the other operations take about 500 ms.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a323979`.

## Known limitations and follow-up

- **A duplicate of a view reads the view one level per search, and writes every copied object in one transaction.** It took 2.1 s in the smoke. Workset 14 measures the mutation budget, a large view included.
- **Next:** workset 13 creates and deletes models.
