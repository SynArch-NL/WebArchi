# Commit summary: iteration 17, the templates GUI

## Scope

Workset 12 of iteration 17 (exchange): Archi's three template dialogs in the web, on the routes of workset 11: "New Model From Template..." in the library with Archi's gallery, its template manager, and "Save As Template..." in the model tree's menu, with the thumbnails that the browser draws of every view.

## GUI slice

1. **Screen intent:** a modeller starts a model from a template, keeps the templates of a team in order, and saves a model as a template. Archi's reference: `wizard/NewModelFromTemplateWizardPage`, `impl/wizard/NewArchimateModelFromTemplateWizard` and its page, `dialog/TemplateManagerDialog`, `impl/wizard/SaveArchimateModelAsTemplateWizard` and its page, `wizard/TemplateUtils`, and `wizard/ModelViewsTreeViewer` of `com.archimatetool.templates`. The dialogs do not offer Archi's categories, its installed template, or a file location (see the deviations).
2. **Information architecture:** the gallery reads the list of templates once and each key thumbnail as an image; the other thumbnails load when the pointer scrubs through them. States: loading, "The templates cannot be read.", "There are no templates yet: …" with Create disabled, and a busy state while the model is created; the manager works on a copy until OK, with "Error saving template: …" for a refusal; Save As Template reads the views of the model through the tree's folders, draws the preview of the key view, shows the progress of the thumbnails, "Provide a template name" with Save disabled, and Archi's "Save As Template" dialog for a refusal, such as "Error in model! Please check the error log.".
3. **Contract matrix:** `GET /api/templates` (the gallery and the manager), `GET /api/templates/:id/thumbnails/:n` (the pictures), `POST /api/models` with `templateId` (Create, a double click, Enter), `POST /api/models/import` (Open...), `POST /api/templates/import`, `PATCH`, and `DELETE` (the manager, on OK), `GET /api/templates/:id/export` (Download), `POST /api/templates` (Save), and the existing view, tree, folder, model, and image reads for the thumbnails; all of workset 11.
4. **App-api slice:** none new; the types `TemplateList` and `TemplateSummary` are added to `packages/app-api-client`.
5. **Mock slice:** the tests answer the template routes with MSW in the contract's shape, and the Save As Template tests read the Archisurance fixtures.
6. **GUI slice:** below; checked against Archi's dialogs and with a screenshot of the gallery and a thumbnail on the smoke stack.

## Main changes

- **`NewModelFromTemplateDialog`** (`apps/web/src/templates/`): "New ArchiMate Model", "Choose a Template for your Model"; Templates with Open... and Manage..., My Templates with All; the gallery of the templates by name with their key thumbnails, the bold name and the description of the template chosen (the first to begin with), the size slider from 64 to 480 in steps of 8 (120 to begin with), scrubbing through a template's thumbnails one per 6 pixels of the pointer, and Create, a double click, or Enter. The library opens it with "New Model From Template..." next to "New Empty Model"; the new model opens in its workbench, which renames it at once; Open... sends an `.architemplate` file through the library's import, whose Import button now accepts the file kind too.
- **`TemplateManagerDialog`:** "Manage Templates", "My Templates"; the templates, Add Template... for a file, Remove, and Name, Description, and File of the template chosen, with Download; an emptied name or description is not taken, as in Archi; the changes apply on OK, and Cancel drops them.
- **`SaveAsTemplateDialog`**, opened by "Save As Template..." after Export ▸ in the model tree's menu: Name (the model's), Description (its purpose), Include thumbnails (on, possible only with views), and the key thumbnail chosen among the views (the first to begin with) with its preview; Save draws a thumbnail of every view, the key view as 1 and the others as 2 to 50 in their order, and stores the template.
- **`thumbnails.ts`:** the scene of a stored view, as its editor draws it, as a PNG of at most 512 by 512 pixels on white, never scaled up, with a border of one pixel in rgb(64, 64, 64), as `TemplateUtils.createThumbnailImage` draws it; the images of the view inlined as the view's image export does (`inlineImages`, now exported); Archi's numbering of the thumbnails.
- **i18n:** Archi's texts of the plug-in under `templates.*`.
- **Documentation:** `docs/testing.md` (the Playwright flow), `THIRD_PARTY_NOTICES.md`.

## Archi sources

`com.archimatetool.templates`: `wizard/NewModelFromTemplateWizardPage` (the gallery, the slider, `registerMouseMoveHandler`, `handleOpenAction`, `handleManageTemplatesAction`), `impl/wizard/NewArchimateModelFromTemplateWizard`, `dialog/TemplateManagerDialog` (the modify listeners, Remove, OK), `impl/wizard/SaveArchimateModelAsTemplateWizard` (`createZipFile`), `impl/wizard/SaveArchimateModelAsTemplateWizardPage` (the defaults, Include thumbnails, the key thumbnail), `wizard/TemplateUtils` (`createThumbnailImage`, `createThumbnailPreviewImage`), and the `messages.properties` of `wizard/`, `impl/wizard/`, and `dialog/`. No SWT, Nebula Gallery, or GEF code is used; the drawing is the web's own scene.

## Deviations from Archi

- **No categories, no installed template, no file location:** templates are stored in the dataset (workset 11); "My Templates" holds All only, Save As Template has no File field and no page for the collection, and the manager's File is the name of the file a template came from, with a download.
- **The views are listed and numbered in the order of the model tree,** where Archi numbers them in the order of the model's contents and lists them in its own tree; the thumbnails of a template keep their numbers.
- **The thumbnails have the view export's margin of 10 pixels,** where Archi pads them by 5 and expands the extents by 10; the preview is drawn at most 240 pixels and without the border.
- **The manager is a dialog over the gallery,** where Archi hides the wizard while it is open.
- **The rule of the numbers lives in the web too:** the web does not load `@webarchi/exchange`, which holds libxml2-wasm, so `thumbnailNumbers` is repeated there with its tests.

## Validation

- **Unit tests:** `apps/web/test/templates.test.tsx` (the gallery with its key thumbnails, the first chosen, and the description; scrubbing right, left, and around, and back to the key thumbnail when the pointer leaves; Create, a double click, Open..., Manage..., and the slider's range; no templates; the manager's rename, the emptied name not taken, the file name, Remove, the requests only on OK and none on Cancel; Save As Template's defaults, the views with the first chosen, "Provide a template name" with Save disabled, a save without thumbnails, and a refusal in Archi's dialog; the numbering and the scale), and the menus of `contextMenu.test.tsx` and `treeSelection.test.tsx` with "Save As Template...".
- **Playwright:** `tests/gui/specs/templates.spec.ts` on the rebuilt smoke stack passed (23 s): the save of a copy of Archisurance with 17 thumbnails, the gallery, scrubbing, the manager's rename, and a double click that creates and opens "(new) Archisurance", whose export Archi's checker accepts. A screenshot of the gallery and the key thumbnail were checked by eye.
- **`pnpm check`:** passed, 2195 tests in 187 files and the 10 performance tests.
- **Smoke tests:** not affected beyond workset 11's step, as the app-api does not change; the smoke stack was rebuilt for the Playwright flow with HealthyData `main` `a7c0f3a`. The full GUI suite runs in workset 13.
- **Preview:** rolled out after this commit with `pnpm stack:preview:update`, which keeps its data.

## Known limitations and follow-up

- Save As Template draws the views one after the other in the browser; a model with many large views takes a while, with the progress shown.
- The full GUI suite and the acceptance follow in worksets 13 and 14.
