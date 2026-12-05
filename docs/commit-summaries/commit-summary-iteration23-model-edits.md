# Commit summary: the model tree's and the properties panel's logic, shared by both shells (iteration 23, T5, workset 1)

## Scope

The first workset of #173 (T5), on the branch `feat/173-touch-shell-model` from `main` at `b655d64` (the merge of #188). From T5 on, the touch shell searches, browses, and edits the model without a view, with the classic shell's rules and edits (`docs/touch-shell-plan.md` §2.6 and §2.7). Those lived in the classic model tree and properties panel. As for T3's and T4's editing cores (`commit-summary-iteration23-view-edits.md`, `commit-summary-iteration23-connection-edits.md`), this workset moves their non-visual logic to `apps/web/src/model/` without a change of behaviour, and the touch shell follows in the next workset of the same pull request. Each hook takes what it needs as an input object instead of `useWorkbench()`, which the touch shell does not have (ADR-0020, the dependency rules).

## Changes

Moved to `apps/web/src/model/` (and one to `views/`), with their comments:

- **`managers.ts`** (from `workbench/`): opening the Properties and Specializations managers, unchanged.
- **`treeItems.ts`** (from `workbench/tree/items.ts`): the items of the model tree and their rules (`isExpandable`, `isUnused`, `canRename`). `selectionOf`, which makes the workbench's selection of an item, stays in `workbench/tree/items.ts`.
- **`treeActions.ts`** (from `workbench/tree/treeMenu.ts`): the tree's actions (`TreeActionId`), which a reader's or a non-owner's standing refuses (`refusedTreeAction`), and the entries of New ▸ of a top-level folder (`newEntries`, `NewId`, `NewIn`). The menu itself stays in `treeMenu.ts`.
- **`treeCreate.ts`** (from `workbench/tree/create.ts`): `newPlaceOf`, and `useCreate({ profiles, onCreated, reveal, openView, closeViews })`.
- **`treeRename.ts`** (from `workbench/tree/inlineRename.ts`): `useInlineRename({ modelId })`.
- **`treeMove.ts`** (from `workbench/tree/move.tsx`): `Placed`, `parentOf`, `canMove`, `canDrag`, `canGoInto`, `canDropOn`, `pasteable`, and `useMove({ modelId })`. The drag's feedback and the clipboard stay in `move.tsx`.
- **`removeAndDuplicate.tsx`** (from `workbench/tree/`): `useDelete({ modelId, closeViews })` with its question as `dialog`, and `useDuplicate({ select, openView, closeViews })`.
- **`selected.ts`** (new): `SelectedObject` and `SelectedComponent`, what both shells select; the workbench's `Selected` extends it.
- **`propertyEdits.ts`** (from `workbench/properties/edits.ts` and the fields of `PropertiesPanel.tsx`): `useEditSelection({ modelId, selection, canEdit })`, `useRenameSelection`, `keepsName`, and the builders of the Main tab's edits (`renameEdit`, `documentationEdit`, `purposeEdit`, `specializationEdit`, `accessTypeEdit`, `directedEdit`, `strengthEdit`, `junctionTypeEdit`, `folderLabelExpressionEdit`) with `specializationsOf`, `ACCESS_TYPES`, and `JUNCTION_TYPES`.
- **`armSettings.ts`** (from `ArmSettingsTab.tsx`): `ARM_OFFERS`, `armEnabled`, `withArmType`, and `armSettingsEdit`.
- **`owners.ts`** (from `PropertiesTab.tsx`): `ownerQuery` and `useOwners({ modelId, selection })`, the objects whose user properties the table edits.
- **`draft.ts`** (from `sections.tsx`): `useDraft(value, version, onCommit)`, a field's text while it is typed, applied at the version that the field showed when the typing started.
- **`labelPreview.ts`** (from `labelSection.tsx`): `useLabelPreview`, the preview of a label expression.
- **`views/generateView.tsx`** (from `workbench/views/GenerateView.tsx`): `useGenerateView({ openView })` with its dialog, and `generatableElements`.

The classic files use them: `ModelTree.tsx`, `TreeRows.tsx`, `FilteredTree.tsx`, `move.tsx`, `treeFind.ts`, `treeMenu.ts` (350 to 197 lines), `PropertiesPanel.tsx` (795 to 748), `PropertiesTab.tsx` (744 to 652), `ArmSettingsTab.tsx`, `AppearanceDefaultsTabs.tsx`, `labelSection.tsx` (231 to 155), `sections.tsx`, `ViewEditor.tsx`, `Workbench.tsx`, `ManagerDialogs.tsx`, and `WorkbenchContext.tsx`. The unit tests of the tree and the managers import from the new places.

## Behaviour

The moved code is the same, with its comments; only what calls it changed, by the input objects instead of `useWorkbench()`. Nothing can be observed in the classic shell.

## Archi sources

Nothing is newly ported. The moved code keeps its references to Archi's model tree and property sections in its header comments (`archi-master/com.archimatetool.editor/src/com/archimatetool/editor/views/tree/`: TreeModelViewActionFactory, TreeModelViewerDragDropHandler, CutAction, PasteAction, DeleteAction, RenameAction, DeleteCommandHandler, DuplicateCommandHandler; `propertysections/`: AbstractECorePropertySection, PropertySectionTextControl, LabelRendererSection, UserPropertiesSection; the ARM preference page ConnectionsARMPreferencePage; GenerateViewAction and GenerateViewDialog).

## Validation

- `pnpm check` on this workset alone: green (3,048 tests passed).
- The smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`): `pnpm smoke:integration` 151 of 151 steps, and `pnpm test:gui` 144 passed and 4 skipped (the switch between the shells and the mouse in the touch shell run on the PC only), the classic shell's suite with its model tree, properties, managers, and Generate View unchanged. They ran on this workset without the touch shell's work of the next.

## Limitations and follow-up

- The touch shell's search, Browse, details, and their edits on this code: the next workset of #173.
