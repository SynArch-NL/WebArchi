# Commit summary: iteration 10, refinement

## Scope

Workset 1 of iteration 10 (editing in the model tree and properties, phase C, milestone M2), on the branch `iteration10` from `main` at `65964bb`, which the user asked for on 2026-10-12 after the merge of iteration 9. The iteration is refined into thirteen worksets. Documentation only.

## Sources studied

- **The agreements:**
  - `AGENTS.md` and `docs/development-agreements.md`: the GUI slice protocol (§11), mutations and undo (§7), data-first work, and the GUI tests on the smoke stack;
  - ADR-0011 and ADR-0014: the read models, versions per object, the inverse of every operation, and the command stack of this iteration;
  - `docs/archi-analysis.md` §6 and §10, and the result of iteration 9 in the development plan.
- **The web app:** the workbench and its context, the model tree (headless-tree with its selection, drag-and-drop, and renaming features available in 1.7.0), the properties panel and its sections, the queries, the MSW fixtures, and the GUI tests.
- **The app-api:** the operations contract, the read contract (which read models carry a version), and how a compound checks the versions of its operations.
- **Archi sources** (Archi's own code, MIT; `com.archimatetool.editor`):
  - `views/tree/TreeModelView` (`fillContextMenu`, `makeActions`, `handleOpenAction`), `views/tree/TreeModelViewer` (the cell editor), `views/tree/actions/**` (`TreeModelViewActionFactory`, `NewMenuContributionItem`, `RenameAction`, `DeleteAction`, `DuplicateAction`, `CutAction`, `PasteAction`, `OpenDiagramAction`, `PropertiesAction`), `views/tree/TreeModelViewerDragDropHandler`, `views/tree/TreeModelCutAndPaste`;
  - `views/tree/commands/**` (`NewElementCommand`, `NewFolderCommand`, `NewDiagramCommand`, `RenameCommandHandler`, `DeleteCommandHandler`, `DuplicateCommandHandler`, `MoveObjectCommand`, `MoveFolderCommand`);
  - `propertysections/**` (`AbstractECorePropertySection`, `PropertySectionTextControl`, `AbstractNameDocumentationSection`, `ArchimateModelSection`, `FolderSection`, `UserPropertiesSection`, `SpecializationSection`, `AccessRelationshipSection`, `AssociationRelationshipSection`, `InfluenceRelationshipSection`, `JunctionTypeSection`, `ViewpointSection`), `ui/dialog/UserPropertiesKeySelectionDialog`, `ui/components/TreeTextCellEditor`, `ui/components/StyledTextControl`;
  - `model/impl/EditorModelManager` (one command stack per model) and `preferences/PreferenceInitializer` (`showWarningOnDeleteFromTree`, `SHOW_SPECIALIZATIONS_IN_MODEL_TREE_MENU`, `linkView`);
  - the help pages `model_tree_working.html`, `model_tree_add.html`, `properties_element.html`, `properties_relation.html`, and `properties_user_properties.html`.
  - **The reference tests:** `TreeModelViewerDragDropHandlerTests`, `DeleteCommandHandlerTests`, `DuplicateCommandHandlerTests`, and `CommandsTests`. Archi has no tests of its property sections.
- **GEF's `CommandStack`, `CompoundCommand`, `UndoAction`, and `RedoAction`** are EPL. Their behaviour is described, not their code.

## Findings

- **The operations exist; the GUI misses four contracts:**
  - **the versions of a selection.** A node of the tree carries no version (ADR-0014), so a move or delete of several objects would need the details of each object, and for a view the whole view;
  - **the values used with a property key,** which Archi's value cell offers; the app-api answers the keys only;
  - **the viewpoint of a view,** which Archi's Main tab edits (`ViewpointSection`) and the operations of iteration 9 leave out;
  - **a specialization for a new element,** which Archi's New menu offers for the layer. A compound of a create and `setSpecialization` cannot name the version of the element it creates.
- **Several edits of one object in one compound conflict:** the second operation would expect the version that the first one left, which the client cannot know. Archi's "Add Properties", "Remove Properties", and "Move Properties" of one object are therefore one `setProperties`.
- **Archi's behaviour, as the worksets will follow it:**
  - **the context menu:** New ▸ (Folder, then the layer's elements in Archi's order, the views in the Views folder, and the layer's specializations), Open View, Cut, Paste, Delete, Duplicate, Rename..., and Properties, each with its enablement and key;
  - **create** selects the new object and renames it inline; a new view opens without the focus;
  - **rename** starts by F2 or the menu only, for one object; Enter commits, Escape cancels, focus out commits, and line breaks are stripped; top-level folders keep their names, and the model can be renamed;
  - **move** drops on a folder only, within the same top-level folder, never into a moved folder or below it; Cut and Paste move as a drag does;
  - **delete** asks first, and says when a selected object is shown in a view; afterwards the item before the first deleted one is selected, or its folder;
  - **duplicate** applies to elements and views, and selects the copies;
  - **the properties** show a section when it applies to every selected object, show the first one's values, and apply an edit to all of them. A single-line field commits on Enter or focus out, a documentation field on Ctrl+Enter or focus out;
  - **the user properties** are edited inline with the model's keys and values as suggestions. New inserts after the selected row; there is New Multiple..., Remove, reordering by dragging, and sorting by the Name header, but no Move Up or Move Down;
  - **undo and redo:** one stack per model, without a limit, labelled by the command ("Undo Rename"); Ctrl+Z and Ctrl+Y, or Ctrl+Shift+Z; inside a text field, the keys act on the text.
- **What a web application changes:**
  - every edit is stored when it is made, so Save, the dirty marker, and Close Model do not apply;
  - another user can change the model in between: an edit or undo that meets a changed object gets 409 `ConflictingChange`, which the GUI shows before it reads the model again.

## Choices, with a default until the user decides otherwise

- The undo stack lives per model in the browser tab, without a limit, as in Archi; a reload empties it.
- An undo or redo that the app-api refuses leaves the stack with a message, because the state it would restore no longer fits.
- A delete always shows its impact first, as Archi's default preference does.
- Set Concept Type, the drill-down, and dropping files on the tree are not part of this iteration; they are in the backlog. The Properties Manager and the Specializations Manager stay with iteration 15, Generate View with iteration 14, dragging into a view with iteration 11, and Canvas with iteration 19.

## Worksets

1. this refinement;
2. the contracts that the GUI still misses;
3. the editing foundation: operations client, command stack, undo and redo, messages;
4. selection and the context menu of the model tree;
5. creating in the model tree;
6. renaming;
7. moving;
8. deleting and duplicating;
9. the Main tab;
10. the Properties tab;
11. the model library: new and delete;
12. the acceptance flows and the conflict of two browser sessions;
13. the close.

## Main changes

- **`docs/todo.md`:**
  - iteration 10 with its worksets and the choices of the refinement;
  - the backlog gains Set Concept Type, the drill-down, and dropping files on the tree;
  - the next step.
- **`docs/development-plan.md`:** the refinement of iteration 10.

## Validation

- **`pnpm format:check` and `git diff --check`:** passed. Documentation only, so no tests were run.
- **Smoke tests:** not affected.
- **Preview:** no update needed.
- **HealthyData:** `main` `a323979` (`pnpm healthydata:check`: both stacks run it).
