# Commit summary: iteration 15, the Specializations Manager

## Scope

Workset 7 of iteration 15 (specializations, the Properties Manager, and images), on the branch `iteration15`. A modeller manages the specializations of a model in the workbench, as in Archi's Specializations Manager, and sees a specialization's image as its icon in the palette and New ▸. It follows the GUI slice protocol (development agreements §11):

- **Screen intent:** a modeller creates, renames, retypes, gives an image to, and deletes specializations, all applied at once, and finds them with their images where new objects are made. Archi's reference: `ProfilesManagerDialog`, the " ... " button of `SpecializationSection`, `ArchimateDiagramEditorPalette`, and `TreeModelViewActionFactory`.
- **Information architecture:** the dialog "Specializations Manager" with "Create and Edit Specializations in '<model>'."; a table of the icon of the concept type, Name, Restricted To, and Instances, sorted by name; New, Delete, and Image... (Choose Image..., Remove Image) beside it, with the preview of the first selected row's image; OK and Cancel. Loading and failure each show a line in the dialog.
- **Contract matrix:** the specializations read with usage and versions (workset 4), `createProfile`, `setProfile`, and `deleteProfile` in one compound, `addImage` for a new image (workset 3), and the gallery of workset 6.

## Archi sources

Archi's own code, MIT; only behaviour is rebuilt, with the rules of `core` (workset 2).

- **`tools/ProfilesManagerDialog`:** the working copy sorted by name; the columns; New with `generateNewProfileName` of the default type and the name edited at once; the rename that is refused without a message; the Restricted To column, its types by name and no change while in use; `canHaveImage` and the image taken away by a type without images; Delete with "Are you sure you want to delete these entries?"; Choose Image... and Remove Image for the selected rows; the preview of 100 pixels that a double click lets choose; OK as "Change Specializations".
- **`propertysections/SpecializationSection`:** " ... " with "Open Specializations Manager...", which opens the manager with the concept's class as the default type.
- **`diagram/ArchimateDiagramEditorPalette`** and **`views/tree/actions/TreeModelViewActionFactory`:** a specialization's image as its icon, fitted into 16 pixels (`ArchiLabelProvider.getImageDescriptorForSpecialization`), the element specializations that the viewpoint allows, Junction included, with the concept type's name as their description.
- **`plugin.xml`:** the manager in the Tools menu after Generate View For....

## Main changes

- **`apps/web/src/workbench/SpecializationsManager.tsx` (new):** the dialog, and `managerOperations`, which turns the working copy into the operations of OK: the `addImage` of the new images that the result shows, then the deletes, the changes (only the fields that changed), and the new specializations, so that a name or image that a deleted specialization held is free; one operation alone, several as one compound.
- **`apps/web/src/workbench/managers.ts`** and **`ManagerDialogs.tsx` (new):** the manager that is open in the workbench, which `Workbench.tsx` shows and closes with its model.
- **The model tree's menu** (`treeMenu.ts`, `TreeRows.tsx`): "Specializations Manager" after Generate View For...; the specializations of New ▸ with their images (`menuProfiles`, `profileIcon`).
- **The palette** (`Palette.tsx`) and the view's New ▸: the images of specializations as their icons, the specializations of Junction, the order of the tree's comparator, and the concept type as the description of an entry.
- **`icons.tsx`:** `MenuIcon`, an image fitted into 16 pixels without growing, or the icon of a class.
- **The Main tab** (`PropertiesPanel.tsx`, `sections.tsx`): " ... " beside the specialization, which opens the manager with the concept's class.
- **`api/queries.ts`:** the specializations read. **`editing/imageChoice.ts`:** the preview of a new image before OK stores it. **`@webarchi/app-api-client`:** the types of the specializations read and the property key usage read.
- **`apps/web/src/menu/ContextMenu.tsx`:** a menu opened from within a modal dialog is placed in that dialog, not in the page's body, which a modal dialog makes inert; the Image... menu of the manager could not be used otherwise. The menus outside dialogs are placed as before.
- **The manager reads the specializations when it opens** (`refetchOnMount: 'always'`), and makes its working copy from that read, not from an older one in the cache: a usage that changed since would otherwise leave the type of a specialization in use editable.
- **The texts** of the manager.

## Deviations from Archi

- **The manager is in the model tree's menu,** where Archi's Tools menu has it; WebArchi has no menu bar.
- **A name is edited in its field** and taken when the field is left or Enter is pressed; Archi's table edits a cell on a click and Tab moves on.
- **OK sends the changes as operations** of the app-api; a specialization that someone else changed meanwhile makes the whole edit conflict, as the refinement decided.
- **Two specializations cannot swap their names in one OK,** as each rename is checked against the specializations of the moment; Archi swaps the objects themselves.
- **The context menu of the table** is left out: New, Delete, and Image... are its buttons.

## Tests

- **`apps/web/test/specializationsManager.test.tsx` (new):** the table by name with the disabled type of a specialization in use and its instances; New with "Specialization 1" of the default type, renamed and created by OK; a taken name refused without a message and a change of case taken; Delete after its question and a type without images that removes the image, as one compound; an image of the model chosen for a row, with its preview; Cancel; and the order of `managerOperations`.
- **`apps/web/test/create.test.tsx`:** the images of specializations as their icons in New ▸ and the palette, none for a relationship's, and the specializations of junctions in the palette.
- **`contextMenu.test.tsx`, `treeSelection.test.tsx`,** and the GUI spec **`selection.spec.ts`:** the menu with the manager.
- **`tests/gui/specs/specializations.spec.ts` (new):** the flow above, with the export checked by Archi's checker twice.
- **`tests/gui/specs/editing.spec.ts`:** the flow that edits Client's documentation waits until the Main tab shows Client's read before it types, so that the read cannot arrive after the typing and set the field back, which happened once under load.

## Validation

- **`pnpm check`:** the generators, typecheck, lint, format, and dependency rules passed; `pnpm test` passed 1939 of 1940 tests in 160 files, and `pnpm test:performance` its 6 budgets. The one that failed, the view's menu in `views.test.tsx` (a right click on the background that selects the view), timed out under the load of the full run, as it did once in workset 4; it passes on its own, 58 of 58 in its file.
- **GUI:** on the smoke stack rebuilt with this workset, `specializations.spec.ts`, `selection.spec.ts`, `editing.spec.ts`, `images.spec.ts`, and `formatting.spec.ts` passed, 20 of 20 flows in 5.9 minutes. The first runs found the two problems above (the inert menu in the dialog, and the working copy made from an older read), and a flow of `editing.spec.ts` that typed before Client's read arrived; each is fixed.
- **Smoke tests:** `pnpm smoke:integration` passed 89 of 89 steps.
- **Visual check:** on the preview, the model tree's menu with "Specializations Manager" between Generate View For... and Find/Replace..., and the dialog with its message and the empty table of the demo model, which has no specializations; closed without changes.
- **Preview:** rolled out with `pnpm stack:preview:update`, its data and install profile `demo` kept.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- **Next:** workset 8, the Properties Manager, which opens from the same menu and the Properties tab.
