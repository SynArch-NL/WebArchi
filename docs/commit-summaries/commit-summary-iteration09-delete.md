# Commit summary: iteration 9, deleting with its impact, and the restore

## Scope

Workset 6 of iteration 9 (the model edits API), on the branch `iteration09`. The operation `delete` deletes concepts, views, and user folders with everything they take along, as Archi deletes from its model tree. A dry run reports the impact. The answer carries the inverse, `restore`, which brings back everything deleted at its place.

Deleting comes before creating, since the inverse of a create is a delete. The worksets of `docs/todo.md` are renumbered accordingly.

## Archi sources

Archi's own code, MIT; only behaviour is taken over. GEF's command classes are EPL and are not used.

- **`views/tree/commands/DeleteCommandHandler`:**
  - `canDelete`: concepts, views, and user folders; never a top-level folder or the model;
  - `getObjectsToDelete`, `addFolderChildElements`, `addElementRelationships`: folder contents, and relationships attached to deleted concepts, recursively;
  - `getReferencingDiagramComponents` and the references to deleted views.
- **`diagram/commands/DiagramCommandFactory`:** a diagram object goes with its connections and all its nested children, and a connection with the connections attached to it.
- **The reference test:** `DeleteCommandHandlerTests`, on its model `testDeleteHandler.archimate`.

## Deviations

- **The delete does not ignore what it cannot delete.**
  - Archi skips a top-level folder in a selection without a word. The route refuses it with 400 `FixedFolder`, and deletes nothing.
  - Archi's model tree never offers to delete one anyway.
- **The undo of a delete is a restore operation,** not a command in memory (ADR-0014).
  - It carries the deleted objects in the form of the read models, at their containers and positions.
  - It puts an object at the end of its list when another object took its place since. Archi's undo inserts at the old index.
  - It answers 409 `ObjectExists` when an object is stored already, and 409 `ConflictingChange` when its container is gone.

## Main changes

**`apps/app-api/src/models/deletion.ts` (new):**

- **`gatherDeletion`** searches outwards from the deleted resources until nothing new turns up. Per round, in parallel, chunked by 200 objects:
  - what they contain (by `mdl:container`), so folder contents, diagram children, the connections that start at a component, and what each owns;
  - the relationships with a deleted concept as source or target;
  - the diagram objects and connections that show a deleted element or relationship;
  - the view references to a deleted view;
  - the connections that end at a deleted component.
- **Every search stays within the model.**
- **`impactOf`:**
  - the deleted concepts, views, and folders, with their types and names;
  - the diagram components that views which stay show no longer.
- **`restorableOf`:**
  - the deleted resources whose container stays, each with what was deleted with it, as objects;
  - the places of the deleted connections among those of their targets.

**`apps/app-api/src/models/operations.ts`:**

- **`delete`:**
  - checks the kind and version of every target;
  - refuses a top-level folder;
  - deletes every triple of what it takes along, with the last change, in one transaction.
- **`restore`:**
  - writes the objects back with `objectsToTriples`, with the stored places of the connections;
  - checks that none is stored, and that every container outside them exists with its kind;
  - keeps every place that is free.
  - Its inverse deletes again, with the versions it wrote.
- **New codes:** `ObjectExists` (409) and `InvalidObject` (400, a restored object that the mapping refuses).

**The contract (`operations-contract.ts`):**

- `DeleteOperation`, `RestoreOperation`, `ContainerRef`, `RestoredObject`, `ModelObjectJson`;
- `DeleteImpact` in the result.

**The route** takes request bodies up to the import's limit, since a restore carries everything a delete took along.

## Tests

**`apps/app-api/test/deletion.test.ts` (new)**, through the route, on `testDeleteHandler.archimate`, stored twice:

| Archi's test | Here |
| --- | --- |
| `testDelete_Elements` | four elements gone and shown nowhere; one restore brings them back shown, and the stored triples equal those before |
| `testDelete_Folder_Deleted_SubElements` | the folder, its subfolder, and their elements gone, with the relationship between them |
| `testDelete_Elements_Deleted_Attached_Relations` | the assignment goes with its ends |
| `testDelete_Relations_Deleted_Diagram_Connections` | the relationship and its connections gone, its ends stay |
| `testDelete_DiagramModel_Deleted_Diagram_Reference` | the view and the reference to it gone |
| `testDelete_CannotDeleteMainFolders` | 400 `FixedFolder`, nothing deleted |
| `testHasDiagramReferences` | the impact of the dry run, with and without diagram components; nothing deleted |
| `testDelete_More_Than_One_Model` | a delete in one model leaves the other copy as it was |

Beyond Archi's tests:

- the nested diagram objects of a deleted object go along, their concepts stay;
- 409 for an outdated version;
- the redo through the inverse of a restore;
- `ObjectExists` for a second restore;
- `ConflictingChange` for a restore into a deleted folder;
- the export after a delete.

**`tests/integration/operations-smoke.mjs`:**

- a dry run of a delete reports its impact and writes nothing;
- a delete of a concept: 404 afterwards, the export still valid, and the restore gives the concept back with its earlier version.

The audit of the dataset after the smoke covers it with HealthyData's real SHACL validation.

## Validation

- **`pnpm check`:** passed with 1080 tests and the 6 performance budgets.
- **Integration smoke:** 53/53 steps. The delete of a concept of Archisurance took 695 ms and its restore 704 ms; the audit afterwards found the dataset valid, on a smoke stack rebuilt from clean.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a323979`.

## Known limitations and follow-up

- **The impact lists the diagram components without their views.** Finding the view of a component in a view that stays would need a walk up its containers. Archi's warning does not name the views either.
- **A restore puts an object that lost its place at the end of its list.** It does not move the objects that took its place.
