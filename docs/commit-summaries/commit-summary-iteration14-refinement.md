# Commit summary: iteration 14, refinement

## Scope

Workset 1 of iteration 14 (copy, paste, generate view, and find; phase C, milestone M2). The user asked on 2026-10-15 to merge pull request #17 of iteration 13 once its CI was green, which it was (`95cdb4b`), and then to start iteration 14. This workset is on the branch `iteration14`, made from `main` at `95cdb4b`. It refines the iteration into ten worksets and changes documentation only.

## Sources studied

- **The agreements:**
  - `AGENTS.md` and `docs/development-agreements.md`: mutations and undo (§7), the budgets (§9), and the GUI slice protocol (§11);
  - ADR-0007 (the RDF mapping, images, and specializations), ADR-0008, and ADR-0014 (one operation route, versions per object, and the inverse of every operation);
  - `docs/archi-analysis.md` §4.6, §4.8, §4.12, §6.3, and §10, `docs/technology-choices.md` (the diagram engine, and `elkjs` as a possible layout library), and the iteration 14 entry of the development plan.
- **WebArchi today:**
  - `apps/app-api`:
    - 37 operations and `compound`. `duplicate` copies elements and views with Archi's " (copy)" and new IDs derived from the copy's ID (`duplicate.ts`, with `node:crypto`). `addComponents` adds components with their nested children and connections under the connection rules, with IDs and the model's appearance defaults given by the client.
    - No operation copies between models, writes an image or a specialization, or generates a view.
    - The view read model (`ViewContent`) carries the concepts' notation, not their documentation, properties, or features.
    - The search (`GET /search`) follows Archi's tree filter, with RE2 and the fields of the filter; it is not Archi's find.
    - Operations take a body of up to 32 MiB.
  - `packages/core`: the ID factory (`createArchiId`; `UUIDFactory.generateNewIDs` is not ported), the tree's labels and order (`treeLabel`, `compareLabels`), viewpoints, the connection and relationship rules, ARM, formats, the appearance defaults of new components, and the Format Painter, each with Archi's tests where Archi has them.
  - `packages/notation` draws a whole view as a standalone SVG (`sceneSvgDocument`) with Archi's export area (`imageBounds`, a margin of 10, 100 × 100 when empty), which the Export menu saves as SVG or PNG.
  - `apps/web`:
    - the view editor handles Ctrl+A (`selectAll`: every object and every visible connection), the arrows, F2, Delete, and Shift+Delete, but not Ctrl+C, Ctrl+X, or Ctrl+V;
    - the view's menu shows Cut, Copy, Paste, and Select Objects of Same Type disabled ("iteration 14"); Select in Model Tree reveals the first selected concept only, since the workbench reveals one item;
    - the tree's Cut and Paste move objects through an in-app clipboard (`move.tsx`), Ctrl+D duplicates, and the tree's menu has no Generate View;
    - there is no menu bar, no use of the browser's clipboard, and no layout library in any package;
    - a workbench holds one model (`#/models/<id>`), and the preview is reachable over plain HTTP on the local network.
- **Archi sources** (Archi's own code, MIT; `com.archimatetool.editor` unless named otherwise):
  - `diagram/actions/`: `CopySnapshot`, `CopyAction`, `CutAction`, `PasteAction`, `PasteSpecialAction`, `SelectAllAction`, `SelectElementInTreeAction`, `SelectSameObjectTypeAction`, `GenerateViewAction`, `NewElementHandler`, `ExportAsImageToClipboardAction`, and `FindReplaceAction`; `diagram/AbstractDiagramEditor`, `ArchimateDiagramEditor`, the context menu providers, and the action bar contributors;
  - `ui/LocalClipboard` and `ui/ClipboardImageTransfer`; `diagram/util/DiagramUtils` (the image of a view);
  - `tools/GenerateViewCommand` and `GenerateViewDialog`; `views/tree/actions/GenerateViewAction`;
  - `ui/findreplace/AbstractFindReplaceProvider`, `FindReplaceDialog`, and `IFindReplaceProvider`; `diagram/DiagramEditorFindReplaceProvider`; `views/tree/TreeModelViewerFindReplaceProvider`; the two `FindReplaceAction`s;
  - `views/tree/TreeModelCutAndPaste`, the tree's `CutAction` and `PasteAction`, and `DuplicateCommandHandler`;
  - `preferences/IPreferenceConstants`, `PreferenceInitializer`, and `DiagramPreferencePage` (the Paste Special behaviour), and `plugin.xml` (the commands and their keys);
  - `com.archimatetool.model`: the `getCopy` methods of the diagram components and concepts;
  - the help pages `view_copy_paste_delete`, `generate_view`, `view_palette` (the Quick Add popup), `model_tree_search`, and `view_nav`.
- **The reference tests:**
  - `CopySnapshotTests` with `testCopySnapshot.archimate` and Archisurance;
  - `AbstractFindReplaceProviderTests`, `DiagramEditorFindReplaceProviderTests`, and `TreeModelViewerFindReplaceProviderTests`, with `testFindReplace.archimate` and Archisurance;
  - `SelectAllActionTests` (47 objects and connections on Archisurance's Actor Cooperation View);
  - `DiagramUtilsTests` (the image of a view).

  Archi has no tests of Paste Special, the tree's paste, Generate View, Select in Model Tree, Select Objects of Same Type, Quick Add, or the clipboard image.
- **Eclipse:** Quick Add filters with Eclipse's `SearchPattern` (a part of the name, `*` and `?`, camel case), which is EPL; its behaviour is rebuilt, not its code.

## Findings

- **Archi's copy is a frozen copy.** `CopySnapshot` copies the selected objects, every nested child, and the concepts they show (name, documentation, properties, features, and specialization) at the time of the copy. Every connection between copied objects is copied, selected or not, also to a copied connection; a selected connection with an end outside the copy is not. A selection of connections alone cannot be copied.
- **Archi decides between references and copies for the whole paste, at every paste:** copies when the target is another model, when any concept was deleted, or when the target view already shows any of them; references otherwise. So the first paste into another view refers to the concepts, the second into the same view copies them. Copies get new IDs, " (copy)" for elements within the same model only, and the top-level folder of their type.
- **The position:** the top left of the copied set lands at the last point pressed in the view; without one, every paste of the snapshot moves the copy by another 10. The pasted top-level objects are selected.
- **Into another model,** Archi copies the image bytes and matches a specialization by name and concept type, or copies it. A view reference to a view of another model is left out with its connections.
- **Paste Special has no dialog in Archi:** it follows a preference, "Always paste a reference" (the default) or "Always paste a duplicate". With "reference", Archi refers even to a deleted concept, which leaves it outside every folder.
- **The snapshot is not in the view read model:** documentation, properties, and features of the concepts must be read at the time of the copy. A snapshot kept by the app-api would be state outside the models; the app-api answers it as a read and the web keeps it.
- **The tree has no Copy in Archi;** Cut and Paste move within a top-level folder, and Duplicate copies. Archi's one clipboard holds either a view's copy or a tree's cut.
- **Archi's find searches names only,** and the text of notes in a view, as a literal text; Whole Word puts the text between word boundaries, but Replace ignores it and replaces every occurrence. The tree is searched in its sorted order, collapsed folders too, without wrapping around; a view in its order of objects, with each object's connections after it, wrapping around. Replace All is one compound per model.
- **Generate View** takes the selected elements and the elements related to them in either direction that the viewpoint allows, in fixed columns (selected at x = 20, related from x = 170 in columns of nine), so a grouping (400 × 140) overlaps its neighbours. Its connections are those that touch a selected element, or all of them, and those to connections.
- **Select Objects of Same Type** compares classes: the concept's class for elements and relationships, the diagram object's class otherwise; nothing happens when only one object matches. **Select in Model Tree** selects every concept, the views of view references, and the view itself from its background.
- **Quick Add** (Shift+A) lists the element types in the palette's order, filtered by the viewpoint, a Junction, and Note, Group, and Legend; the new object goes into the container under the pointer.
- **Copy As Image** copies the whole view at 100% with a margin of 10. A web page can write an image to the clipboard only in a secure context (localhost or HTTPS), which the preview over the local network is not.
- **The browser's keys:** Ctrl+F, Ctrl+G, and Ctrl+Shift+C have browser meanings that the workbench takes over when the tree or view has the focus.

## Choices, with a default until the user decides otherwise

- **WebArchi's own clipboard,** kept in the browser so that another tab can paste into another model; it lasts until the next Copy or Cut.
- **Paste Special asks** which of the two values of Archi's preference to apply, with the last answer chosen, since WebArchi has no preferences dialog yet.
- **A pasted object takes the position it had when it was copied.** Archi takes the original's position at the time of the paste, and a cut nested child's position relative to its old parent.
- **A concept that no longer exists is copied,** also under Paste Special's "reference".
- **Find/replace searches the open model,** since a workbench holds one model; **Whole Word applies to Replace too;** and **Find/Replace... is in the menus of the tree and the view,** since WebArchi has no Edit menu.
- **Generate View lays the view out with ELK's layered algorithm** (`elkjs`, EPL-2.0, used unmodified as a library, as `docs/technology-choices.md` foresees), with no two objects overlapping.
- **Copy As Image is disabled where the page is not a secure context;** the Export menu saves the image there.

## Worksets

1. this refinement;
2. the rules in `core`, with Archi's tests;
3. the snapshot read and the `paste` operation;
4. Copy, Cut, Paste, and Paste Special in the view;
5. Generate View;
6. find/replace;
7. the select actions and Copy As Image;
8. Quick Add;
9. the acceptance;
10. the close.

## Main changes

- **`docs/todo.md`:**
  - iteration 14, with its worksets and the choices of the refinement;
  - the merge of iteration 13;
  - the question of a legend image from Archi 5.10, no longer tied to a workset;
  - the next step.
- **`docs/development-plan.md`:** the refinement of iteration 14.
- **`docs/archi-analysis.md` §4.6:** the paste takes the snapshot, which the app-api answers as a read and the web keeps, instead of "snapshot IDs".

## Validation

- **`pnpm format:check` and `git diff --check`:** passed. This workset changes documentation only, so no tests were run.
- **Smoke tests:** not affected.
- **Preview:** no update needed for this workset.
- **HealthyData:** `main` `a7c0f3a`. `pnpm healthydata:check` was not run for this documentation-only workset.

## Known limitations and follow-up

- The user can revise the choices above at the iteration's check-in; until then the worksets follow them.
- `elkjs` becomes a dependency of the app-api in workset 5, and `docs/technology-choices.md` then records it as chosen rather than possible.
