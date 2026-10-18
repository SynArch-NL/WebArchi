# Commit summary: iteration 17, the model importer

## Scope

Workset 5 of iteration 17 (exchange): the import of a model into another, as Archi's "Import ▸ Another Model Into Selected Model" does it, as a pure function of `core`, ported with Archi's tests. The route (workset 6) and the GUI (workset 7) follow.

## Main changes

- **`importModel(target, source, { update, updateAll })`** (`packages/core/src/import-model.ts`) answers the target with the source imported into it, its images, and Archi's status log, and leaves the target unchanged:
  - objects are matched by ID, specializations by their concept type and their name without case, and top-level folders also by their type (`DefaultObjectMatcher`, `FolderImporter`);
  - what the target lacks is copied with its ID into the folder of the source, or the default folder of its type (`AbstractImporter.addToParentFolder`); a relationship's ends that are not imported yet are imported first (`ConceptImporter`);
  - with `update`, an existing folder, concept, view, or specialization takes the source's attributes, its properties and features as a whole, its folder, its specializations, and a relationship its ends; an updated view's content is rebuilt from the source, so what only the target's view has is gone; its connections set their relationships' ends, as Archi's `connect` does, with a warning (`ViewImporter`);
  - with `updateAll`, also the model's name, purpose, properties, and features, and the top-level folders' (`ModelImporter.getCommand`);
  - images are copied by their bytes, kept once, under a free path (`importImageBytes`, `addImage` of iteration 15);
  - after the walk, the specializations of the imported concepts are set, and every ArchiMate connection of the target whose relationship has another end than its object's concept is reconnected to the first object of that end in its view, or removed with the connections on it (`SetArchimateReconnectionCommand`);
  - the status log has Archi's lines (`ElementAdded`, `ViewSynchronized`, `ConnectionRemoved`, …) with their level and the labels and IDs of their objects, the labels taken from the result as Archi shows them;
  - Archi's `ImportException` is `ModelImportConflict` with a code: `ClassMismatch`, `MissingParentFolder`, `MissingConcept`, `MissingSource`, `MissingTarget`, and `InvalidImage`.
- **`THIRD_PARTY_NOTICES.md`** and **`docs/testing.md`**: the ported sources and the tests.

## Archi sources

`com.archimatetool.modelimporter`: `ModelImporter`, `AbstractImporter`, `ConceptImporter`, `FolderImporter`, `ViewImporter`, `ProfileImporter`, `DefaultObjectMatcher`, `IObjectMatcher`, `ImportException`, `StatusMessage`, and `messages.properties`; `com.archimatetool.editor`: `model/DiagramModelUtils` (`findDiagramModelComponentsForArchimateConcept`), `diagram/DiagramCommandFactory` (`createDeleteDiagramConnectionCommand`), and `ui/ArchiLabelProvider` (`getLabel`); `com.archimatetool.model`: `impl/DiagramModelArchimateConnection` (`connect`, `reconnect`).

## Deviations from Archi

- **A function, not commands:** Archi builds commands and executes them as one undoable command; `importModel` computes their result on a copy of the target, and resolves after the walk what Archi resolves when the commands execute (specializations, view references, the reconnection). The route answers the inverse (workset 6).
- **The order of a rebuilt view's connections** is the source's, plain connections first, where Archi takes them from a hash table in no defined order.
- **A connection that an earlier removal took away** is not reconnected or removed again, where Archi's commands act on the detached connection.
- **The message of a class mismatch** names the class and the ID, where Archi prints the Java object.
- **The option `updateFolderStructure`,** which no dialog of Archi offers, is always on, as in Archi.

## Validation

- **Archi's tests, translated** (`packages/archimate-io/test/import-model.test.ts`): `importModel_Initialised`, `doImport_Update`, `doImport_UpdateAll`, and `doImport_NoUpdate` on `test.archimate`.
- **WebArchi's tests** (`packages/core/test/import-model.test.ts`, 10 tests): the status log of a new import; a model imported into itself, which stays the same with "not updated" lines; specializations matched without case, kept without update and taken over with it, with their images kept once by their bytes; the rebuild of an updated view with its relationship's new ends and the warning; the reconnection to another object in one view and the removal in another, with Archi's warnings; the move of an existing concept to the source's folder; the ends of a relationship imported before their folder; the class mismatch, which changes nothing; a missing concept; and `updateAll`.
- **Speed:** the large model imports into an empty model in 0.8 s and into itself with update in 0.9 s, in memory.
- **`pnpm check`:** passed, 2098 tests in 175 files and the 10 performance tests.
- **Smoke tests:** not affected; nothing of the app-api or the web changes.

## Known limitations and follow-up

- The route that reads the target, merges, checks, and writes the difference with its inverse (workset 6), and the dialogs (workset 7), follow.
