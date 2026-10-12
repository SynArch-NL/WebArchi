# Commit summary: iteration 9, creating elements, folders, and views

## Scope

Workset 7 of iteration 9 (the model edits API), on the branch `iteration09`. The operations `createElement`, `createFolder`, and `createView` create an object at the end of a folder, with Archi's default names and folder rules. The client may give the Archi ID, so that a redo creates the same object again. The inverse is a delete.

## Archi sources

Archi's own code, MIT; only behaviour is taken over.

- **`views/tree/commands/NewElementCommand`, `NewFolderCommand`, `NewDiagramCommand`:** the new object goes to the end of the folder's list.
- **`views/tree/actions/TreeModelViewActionFactory`:**
  - which classes a folder offers, by the type of its top-level folder;
  - the names "New Folder", "New ArchiMate View", and "New Sketch";
  - the default name of an element (`ArchiLabelProvider.getDefaultName`, in `core` as `defaultName`).
- **`ArchimateModel.getDefaultFolderForObject`, in `core` as `defaultFolderType`:**
  - technology and physical elements go to the Technology & Physical folder;
  - junctions, locations, and groupings to Other;
  - views to Views.
- **`UUIDFactory`, in `core` as `createArchiId`:** a new Archi ID when the client gives none.

## Deviations

- **Archi's model tree offers only the classes of the folder in its menu.**
  - The route checks the same rule and answers 400 `WrongFolder` for an element or view outside the top-level folder of its class.
  - It answers 400 `UnknownType` for a relationship or an unknown class: relationships are created between their ends, in workset 10.
- **A new sketch gets no background of its own.** Archi sets it from a preference whose default, 1, is also the stored default.
- **Canvas views** come with iteration 19.
- **A new element of a specialization**, which Archi's menu offers when the model has profiles, comes with the specializations (workset 11).

## Main changes

**`apps/app-api/src/models/operations.ts`:**

- **`buildCreate`** for the three operations. It reads, in parallel:
  - the folder, and the type of its top-level folder, by walking up its containers;
  - the model resource;
  - whether the Archi ID is in use;
  - the folder's contents, for the end of the list.
- **It writes the object with `objectsToTriples`, and the last change.**
- **The version of the new object, and a delete with that version as the inverse.**
- **New codes:**
  - `WrongFolder` and `UnknownType` (400);
  - `StoredModelInvalid` (500) for a folder that lies in no top-level folder.

**The contract:** `CreateElementOperation`, `CreateFolderOperation`, and `CreateViewOperation`.

**Tests: `apps/app-api/test/operations-app.ts` (new)**, a shared app over HealthyData in memory for the tests of operations.

## Tests

**`apps/app-api/test/creation.test.ts` (new)**, over Archisurance:

- an element gets "Business Actor", its folder, and the position after the folder's last element; the answer has its version, a delete as the inverse, and the last change;
- an undo deletes the element, and a redo with the client's ID creates it again;
- 409 `ObjectExists` for an Archi ID in use;
- an element in a user folder within the folder of its layer;
- a junction, grouping, and location in Other;
- 400 `WrongFolder` for an application component in Business;
- 400 `UnknownType` for a relationship, an unknown class, and a folder;
- "New Folder" in the Relations, Views, and Business folders;
- "New ArchiMate View" and "New Sketch" in Views, and 400 `WrongFolder` in Business;
- 404 for a missing folder;
- the export after creating.

**`tests/integration/operations-smoke.mjs`:** an element is created in the Business folder of the imported Archisurance, read back, and deleted through its inverse.

## Validation

- **`pnpm check`:** passed with 1090 tests and the 6 performance budgets.
- **Integration smoke:** 54/54 steps; the create took 537 ms, on a smoke stack rebuilt from clean.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a323979`.

## Known limitations and follow-up

- **The end of a folder's list is found by reading all its contents.** That is slow for a folder of thousands of objects. Workset 14 measures it against the mutation budget.
- **The tests of the rename and of the delete** still build their app themselves; they can use `operations-app.ts`.
