# Commit summary: iteration 9, refinement

## Scope

Workset 1 of iteration 9 (the model edits API, phase C, milestone M2), on the branch `iteration09` from `main` at `cc93d35`, which the user asked for on 2026-10-11. The iteration is refined into fifteen worksets. Documentation only.

## Sources studied

- **The agreements:**
  - `AGENTS.md` and `docs/development-agreements.md`: process actions, the mutation token, the error shape, the budget of an editor mutation, the smoke suite, and data-first work;
  - ADR-0003, ADR-0007 to ADR-0011, and `docs/archi-analysis.md` §4.1, §4.6, §4.7, §4.10, and §10.
- **The write path:**
  - HealthyData's `POST /triples/transaction` (`docs/api/api-layer.md`, `TripleService.mutateTriples`, `core-dataset.ts`);
  - the app-api's HealthyData client, model store, reader, and import;
  - `packages/model-rdf`, `packages/core`, and the modelling shapes;
  - the rename in `tests/integration/measure-storage.mjs`, and `replace()` of the semantic installation.
- **Archi sources** (Archi's own code, MIT):
  - `views/tree/commands/**`: `DeleteCommandHandler`, `DuplicateCommandHandler`, `MoveObjectCommand`, `MoveFolderCommand`, `NewElementCommand`, `NewFolderCommand`, `NewDiagramCommand`, `RenameCommandHandler`;
  - `views/tree/TreeModelViewerDragDropHandler`, `views/tree/actions/{TreeModelViewActionFactory,DeleteAction,CutAction,PasteAction}`;
  - `model/commands/**`: `EObjectFeatureCommand`, `SetProfileCommand`, `Delete*Command`, `FeatureCommand`;
  - `propertysections/{UserPropertiesSection,SpecializationSection,AccessRelationshipSection,ArchimateModelSection,AbstractECorePropertySection}`, `tools/ProfilesManagerDialog`;
  - `ArchimateModelUtils`, `DiagramModelUtils`, `RelationshipsMatrix`, `UUIDFactory`, `ArchimateModel.getDefaultFolderForObject`, `ModelChecker`.
  - **The reference tests:**
    - `DeleteCommandHandlerTests` with `testDeleteHandler.archimate`;
    - `DuplicateCommandHandlerTests`, `TreeModelViewerDragDropHandlerTests`, `CommandsTests`, `DiagramModelUtilsTests`;
    - `ArchimateModelUtilsTests`, `RelationshipsMatrixTests`.
- **GEF's command classes** (`Command`, `CompoundCommand`, `CommandStack`) are EPL. Their behaviour is described, not their code.

## The user's decisions (2026-10-11)

- **The demo model** is installed only when it is missing, so edits to it are kept.
- **The scope grows:** elements are duplicated as views are, and models are created and deleted.
- **A conflict concerns the same object:** an edit gets 409 only when an object it changes has changed since it was read.
- **The last change is recorded per model:**
  - who, when, and which operation;
  - replaced by every edit;
  - without history in the dataset, as ADR-0009 decides.

## Findings

- **The write path does not exist yet.**
  - The app-api has no mutation token and no transaction in its HealthyData client.
  - It reads without triple IDs, which a delete needs.
  - Its error mapping turns HealthyData's 409 and 403 into `StorageUnavailable`.
- **HealthyData's hash protects only the app-api's own dry run and commit.**
  - It covers the triples whose subject the transaction touches, not the references to them from other subjects.
  - The client needs a version per object from the read models; none returns one yet.
- **A dry run that breaks the shapes answers 200** with `valid: false`, so the app-api must check the result itself.
- **The shapes leave two guards to the app-api:**
  - whether a container exists and is a folder of the right type;
  - whether positions are unique within a list.
- **`model-rdf` maps whole models only.** The operations need:
  - a part of a model mapped to triples, with references outside that part;
  - the difference with the stored triples, as the deletes and inserts of one transaction.
- **Archi's behaviour, as the operations will follow it:**
  - **delete** cascades over relationships (recursively), diagram components in every view with their nested children and connections, view references to deleted views, and folder contents;
  - **duplicate** appends " (copy)" and gives new IDs;
  - **move** stays within one top-level folder;
  - **create** uses the default names and the folder of the layer;
  - **rename** has no validation;
  - **properties** keep their order and may repeat keys;
  - **a specialization** needs exactly the concept's type;
  - **a relationship** follows the matrix, the junction rules, and `hasDirectRelationship`.
- **Metadata has no command in Archi**, so it stays read-only.

## Worksets

1. this refinement;
2. the write path and ADR-0014;
3. partial mapping and the difference with the stored triples;
4. the operations route, versions, the last change, and renaming and documenting;
5. the demo model installed only when it is missing;
6. creating elements, folders, and views;
7. properties;
8. moving and sorting;
9. relationships and their attributes;
10. specializations;
11. deleting with its impact, and the restore;
12. duplicating elements and views;
13. creating and deleting models;
14. compound operations, the conflict scenario, random operations with their inverses, and the mutation budget;
15. the close.

## Main changes

- **`docs/todo.md`:**
  - iteration 9 with its worksets and the user's decisions;
  - the decisions in the table of decisions taken;
  - the backlog item of the demo model removed, now decided; the item of the smoke stack's models points to workset 13;
  - the next step.
- **`docs/development-plan.md`:** the refinement of iteration 9.

## Validation

- **`pnpm format:check` and `git diff --check`:** passed. Documentation only, so no tests were run.
- **Smoke tests:** not affected.
- **Preview:** no update needed.
- **HealthyData:** `main` `1faecc6`.
