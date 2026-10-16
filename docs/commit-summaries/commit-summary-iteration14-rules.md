# Commit summary: iteration 14, the rules in core

## Scope

Workset 2 of iteration 14 (copy, paste, generate view, and find). It ports the pure rules of the iteration's features to `packages/core`, with Archi's tests: the copy snapshot and the paste, find and replace, the select actions, the content of a generated view, and Quick Add's entries and filter. Nothing uses them yet; the app-api's reads and operations and the GUI follow in worksets 3 to 8.

## Main changes

- **`packages/core/src/copy-snapshot.ts`:**
  - `canCopy`;
  - `copySnapshot`: the selected objects without a selected ancestor, in the view's order, each with all its nested children and its absolute place, and every connection between copied objects, also to a copied connection, with the concepts as they are;
  - `canPaste`: the same view class, and a view reference only with its view in the target's model;
  - `pasteMakesCopies`: references or copies for the whole paste, with Paste Special's two behaviours;
  - `nextPasteOffset` and `snapshotOrigin`: the point pressed, or another 10 per paste;
  - `pastePlan`: new IDs, copies of the snapshot's concepts named " (copy)" within the model, copied relationships connected to the concepts of their new ends, and view references outside the model left out with their connections;
  - `matchingProfile`;
  - `copyName`.
- **`packages/core/src/find-replace.ts`:**
  - `canFind`, `canReplace`, `matchesFindText`, and `replacedText`: a literal text, Case Sensitive with Unicode case folding, and Whole Word between word boundaries;
  - `findNext`: forward or backward from the selection, wrapping around in a view and not in the tree;
  - `matchesInTree`: user folders and relationships only when asked;
  - `viewFindCandidates` and `matchesInView`: each object, its connections, then its children; a note's text, a concept's or a referenced view's name; hidden connections not selectable.
- **`packages/core/src/select-actions.ts`:**
  - `sameTypeSelection`: classes of concepts or diagram components, nested objects and connections, only when more than one matches;
  - `modelTreeSelection`: concepts, the views of view references, and the view from its background.
- **`packages/core/src/generate-view.ts`:**
  - `generatedViewContent`: the selected elements, the related elements that the viewpoint allows, and the ends of a related relationship; the connections of the selected elements or all of them, and the connections to connections along their chains;
  - `generateViewViewpoints` and `generatedViewName`.
- **`packages/core/src/quick-add.ts`:**
  - `quickAddEntries` in Archi's order, limited to the viewpoint, then Note, Group, and Legend; `quickAddLabel`;
  - `quickAddMatch`: an empty filter, a part of the label, camel case, `*` and `?`, and an exact match after a space or "<", with the parts that the popup shows in bold.
- **`THIRD_PARTY_NOTICES.md`:** the five ported files with their Archi sources and tests.

## Archi sources ported

All from `archi-master/com.archimatetool.editor/src/com/archimatetool/editor/` (MIT) unless named otherwise:

- `diagram/actions/CopySnapshot.java`, `CopyAction.java` (`calculateEnabled`), `PasteAction.java` and `PasteSpecialAction.java` (the Paste Special behaviour);
- `com.archimatetool.model/…/util/ArchimateModelUtils.java` (`getProfileByNameAndType`);
- `ui/findreplace/AbstractFindReplaceProvider.java`, `diagram/DiagramEditorFindReplaceProvider.java`, and `views/tree/TreeModelViewerFindReplaceProvider.java`;
- `diagram/actions/SelectSameObjectTypeAction.java` and `SelectElementInTreeAction.java`;
- `tools/GenerateViewCommand.java` and `GenerateViewDialog.java`;
- `diagram/actions/NewElementHandler.java`.

Eclipse's `SearchPattern` and JFace's `StyledStringHighlighter`, which filter and mark Quick Add, are EPL-2.0 and not in this repository. Their documented behaviour is rebuilt, not their code.

## Tests

- **`packages/core/test/copy-snapshot.test.ts`:**
  - the cases of `CopySnapshotTests` on `testCopySnapshot.archimate`, rebuilt in the test: `testCanPasteToDiagram`, `testCanPasteToDiagram_DifferentModelDiagramReference`, `testNestedConnectionIsCopied`, `testDiagramCopyContainsAllConnectionsAndObjects` (8 objects, 11 connections), and `testCopiedObjectsHaveIdentifiersAndParents` into the same view, a new view, and a new model;
  - the snapshot's rules, the choice between references and copies, the offsets, the names, the concepts frozen at the copy, and the profiles.
- **`apps/app-api/test/copy-snapshot.test.ts`:** the same cases on Archi's own model files, read as the app-api reads imported models: the Layered View of Archisurance (37 objects, 28 connections) and `testCopySnapshot.archimate`.
- **`packages/core/test/find-replace.test.ts`:**
  - every case of `AbstractFindReplaceProviderTests`, with `testGetSearchStringPattern` checked by what the pattern matches;
  - `DiagramEditorFindReplaceProviderTests` on the view "FindMe 10" of `testFindReplace.archimate`;
  - the cases of `TreeModelViewerFindReplaceProviderTests` on that model's tree, in Archi's order.
- **`packages/core/test/select-actions.test.ts`, `generate-view.test.ts`, and `quick-add.test.ts`:** Archi has no tests of these; the cases follow its code.
- **`packages/notation/test/scene.test.ts`:** `SelectAllActionTests`, 47 components on Archisurance's Actor Cooperation View, which the scene has and the diagram package's `selectAll` selects.

## Deviations from Archi

- **The snapshot keeps the place of each top-level object at the time of the copy,** and a paste uses it. Archi takes the original's place at the time of the paste, and a cut nested child's place relative to its old parent.
- **The top-level objects keep the view's order.** Archi's comparator orders siblings only.
- **A concept that no longer exists is copied under Paste Special's "reference" too.** Archi refers to it, and it ends up in no folder.
- **Whole Word applies to a replace, and the replacement is inserted as typed.** Archi replaces every occurrence and reads `$` and `\` in the replacement.
- **Generate View follows chains of connections to connections to their end,** and has no layout in `core`; the app-api lays the view out with ELK (workset 5).
- **Kept as Archi does it:** a paste with copies gives every object of the same concept its own copy.

## Validation

- **`pnpm check`:** passed. It covers the generators, the typecheck, lint, format, depcruise, 1784 tests, and the performance tests.
- **Smoke tests:** not affected. No route, contract, or GUI flow changes.
- **Preview:** no update needed. Nothing in the app-api or web uses the new rules yet.
- **HealthyData:** `main` `a7c0f3a`. No stack test was run for this workset.

## Known limitations and follow-up

- The tree's order for find, and the cases of `TreeModelViewerFindReplaceProviderTests` on Archisurance (Director, Customer), need the model's tree as the app-api orders it. They come with the find read in workset 6.
- New IDs come from the caller (`newId`). The paste operation decides how to make them (workset 3).
