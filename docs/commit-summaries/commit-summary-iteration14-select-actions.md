# Commit summary: iteration 14, the select actions and Copy As Image

## Scope

Workset 7 of iteration 14 (copy, paste, generate view, and find). The select actions of a view work as Archi's do, with the rules of `core` from workset 2: Select in Model Tree for the whole selection, Select Objects of Same Type, and Select All. Copy As Image to Clipboard puts the whole view as a PNG on the browser's clipboard. The workset changes the web only; the app-api, its contract, and the smoke suite are unchanged.

## Main changes

- **Select in Model Tree** (`ViewEditor.tsx`, Archi's `SelectElementInTreeAction`):
  - It selects in the model tree, all at once, the concepts of the selected objects and connections and the views of selected view references (`modelTreeSelection`); from the background, the view itself.
  - The menu shows it when there is something to select there, also on the background. It selected only the first concept before.
  - `useRevealInTree` takes several objects: it reads their tree paths together, opens their folders, selects them, and scrolls to the first (the tree's reveal takes several items since workset 6).
- **Select Objects of Same Type** (Archi's `SelectSameObjectTypeAction`): every object and connection of the view, nested ones too, of a class that a selected one has, the concept's class or the diagram object's, when there is more than one (`sameTypeSelection`); hidden connections are left out. The menu shows it for any selected object or connection; it was disabled before.
- **Select All** (Ctrl+A) is unchanged: the diagram package's `selectAll` selects every object and every connection that is shown, which the notation's test of Archi's `SelectAllActionTests` counts (47 on the Actor Cooperation View).
- **Copy As Image to Clipboard** (Archi's `ExportAsImageToClipboardAction`, Ctrl+Shift+C, after Copy in the view's menu):
  - It puts the whole view at 100% with a margin of 10 on the clipboard as a PNG, whatever the selection and the zoom. It is the image of the PNG export (`exportView.ts`, whose PNG making it now shares).
  - The image goes to the clipboard as part of the user's gesture, with the image still to come.
  - The item is disabled where the page is no secure context, such as the preview over the local network, since the browser then has no clipboard for it; the Export menu saves the image there. A failure shows below the toolbar, as one of the export does.

## Archi sources

From `archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/` (MIT):

- `actions/SelectElementInTreeAction.java` and `actions/SelectSameObjectTypeAction.java` (their rules ported in workset 2), `actions/ExportAsImageToClipboardAction.java`, and `actions/messages.properties`;
- `AbstractDiagramEditorContextMenuProvider.java` (the places in the menu);
- the key M1+M2+C of `plugin.xml`.

The actions are rebuilt; no code is copied.

## Tests

- **`apps/web/test/viewMenu.test.ts`:** Copy As Image to Clipboard after Copy with its key, enabled where the browser has a clipboard for images, also without a selection; Select in Model Tree shown when there is something to select there; Select Objects of Same Type shown and enabled for a selected object.
- **`apps/web/test/copyImage.test.ts`:** the action is possible only in a secure context with a clipboard for images.
- **`apps/web/test/views.test.tsx`:** Select in Model Tree for two figures selects both concepts in the tree, and from the background the view; Select Objects of Same Type selects both business actors. The menu lists of a figure and of the background have the new items.
- **`tests/gui/specs/select-actions.spec.ts`** (Playwright, smoke stack, on the demo model, which it only reads): Select in Model Tree for two figures and for the view; Select Objects of Same Type; Ctrl+A; and the whole view on the clipboard from the menu and with Ctrl+Shift+C after a zoom, of the size of the export at 100%.

## Deviations from Archi

- **Copy As Image is disabled outside a secure context.** Archi's is always enabled.
- **The image is at 100% of the view's coordinates.** Archi draws it at the scale of the display (`getImageDeviceZoom`), so on a display at 200% its image is twice as large.

## Validation

- **`pnpm check`:** passed, with 1849 tests and the performance tests.
- **The GUI flows** `select-actions.spec.ts` (3 of 3), with `views.spec.ts` (9), `find-replace.spec.ts` (2), and `clipboard.spec.ts` (4), passed on the smoke stack rebuilt with this web, with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`).
- **The smoke suite** is not affected: this workset changes no app-api route, contract, fixture, or operation. It passed 82 of 82 steps for workset 6 on the same app-api.
- **Preview:** updated with `pnpm stack:preview:update`, with the install profile `demo` and the imported models kept; the menu of a group in the Layered View has Copy As Image to Clipboard (enabled on `localhost`) and Select Objects of Same Type. Nothing in the preview was changed.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- Select in Model Tree reads the tree path of each object; a selection of hundreds of objects makes as many small reads.
