# Commit summary: iteration 17, the template routes

## Scope

Workset 11 of iteration 17 (exchange): the routes of the app-api for templates, on the stored form of workset 10. A model is saved as a template, a template is listed, shown by its thumbnails, downloaded and added as an `.architemplate` file, renamed and described, and deleted; a new model is created from a stored template or from a template file. The GUI follows in workset 12.

## Main changes

- **`GET /api/templates`** and **`GET /api/templates/:templateId`** (`apps/app-api/src/routes/templates.ts`, `models/templates.ts`): the templates by their class `mdl:Template`, with the name, description, the name of their model, the numbers of their thumbnails (from the image paths of the dataset, in one call), the key thumbnail, the source file, and the time they were stored; by name and then by time. A model is no template (`404` `TemplateNotFound`).
- **`GET /api/templates/:templateId/thumbnails/:number`**: the PNG of a thumbnail.
- **`POST /api/templates`** (Save As Template): `{modelId, name, description, thumbnails: [{number, png}]}`; the model is read as the export reads it, copied with new IDs (`withNewIds`), checked with Archi's model checker ("Error in model! Please check the error log."), and stored with the images it uses, the thumbnails that the web rendered (PNG, numbered 1 to 50, each once), and the key thumbnail `Thumbnails/1.png` when there are thumbnails, as Archi's `createManifest` names it. An empty name answers Archi's "Provide a template name" (`400` `InvalidName`).
- **`POST /api/templates/import`**: an `.architemplate` file as Archi's template manager adds one: its manifest, its thumbnails, and its model, opened as a `.archimate` file and checked; the model keeps its IDs. A file that is no template answers `400` `InvalidFile` with Archi's message, such as "Template manifest is missing.".
- **`GET /api/templates/:templateId/export`**: the `.architemplate` file, as Archi saves a template (workset 10's `writeTemplate`), named after the template.
- **`PATCH /api/templates/:templateId`** (name, description) and **`DELETE /api/templates/:templateId`**, each in one transaction.
- **`POST /api/models` with `templateId`**: New Model From Template, the template's model with new IDs and the name "(new) <name>" (`modelFromTemplate`), and the images it uses; `404` `TemplateNotFound` for an unknown template.
- **`POST /api/models/import` with an `.architemplate` file**, recognised by its content (a zip with a manifest and no `model.xml`) or by `format=template`: Archi's Open... of New Model From Template, a new model with new IDs and the name "(new) <name>"; the template is not kept.
- **The catalog** reads a model for others (`readModel`); the importer stores a given model as a new model (`createModel` with `from`).
- **Contract and client:** OpenAPI with the tag `templates`, and `packages/app-api-client` generated again.
- **Documentation:** ADR-0007, `docs/testing.md` (the smoke step), `THIRD_PARTY_NOTICES.md`.

## Archi sources

`com.archimatetool.templates`: `impl/wizard/SaveArchimateModelAsTemplateWizard` (`saveModelToTempFile`, `createManifest`), `impl/wizard/SaveArchimateModelAsTemplateWizardPage` ("Provide a template name"), `impl/wizard/NewArchimateModelFromTemplateWizard` (`createNewModel`), `wizard/NewModelFromTemplateWizardPage` (`handleOpenAction`), and `dialog/TemplateManagerDialog` (the name and description, Add Template..., Remove), through the functions of workset 10.

## Deviations from Archi

- **A template lives in the dataset,** not as a file in a user's collection: Save As Template stores it without a file name, Remove deletes it, and Add Template... stores a copy of the file. Archi's categories are dropped (refinement of iteration 17).
- **The thumbnails come from the web,** which renders the views (workset 12); the app-api checks that they are PNG files with numbers from 1 to 50.
- **An empty description can be set** through `PATCH`, where Archi's template manager ignores an emptied text field; the GUI follows Archi.
- **The model routes still read a template's model by its ID,** and `DELETE /api/models/:id` would delete a template too; templates are not listed as models, so the web does not reach them that way.
- **Save As Template is above the import budget of a write for a large model:** it writes the whole copy, as an import does (Archisurance in 3.2 s on the smoke stack).

## Validation

- **Tests:** `apps/app-api/test/templates.test.ts` (Save As Template with new IDs, images, thumbnails, and the key thumbnail; the lists of templates and of models; the thumbnails and a missing one; the refusals of an empty name, a thumbnail that is no PNG or comes twice, and an unknown model; the download read back with `readTemplate` and added again with its IDs; Archi's installed template added; a model file refused with "Template manifest is missing."; the rename, the empty description, the delete, and `404` on every route afterwards and for a model; a new model from a template with new IDs, its images, and the name; an `.architemplate` opened as a new model and not listed as a template; the reads write nothing), and the app tests with the new dependency.
- **`pnpm check`:** passed, 2185 tests in 186 files and the 10 performance tests. `depcruise` found a cycle between the model and template routes at first; the Content-Disposition of downloads moved to `routes/attachment.ts`.
- **Smoke tests:** 98 of 98 steps passed on a rebuilt smoke stack with HealthyData `main` `a7c0f3a`, the new step "app-api saves the demo model as a template and makes a new model from it" included (the save of Archisurance with one thumbnail took 3.2 s). Its first run failed on the step's own DELETE, which sent a JSON media type without a body (Fastify answers 400); the step now sends none. The GUI suite is not affected: the web does not use the new routes yet.
- **Preview:** rolled out with `pnpm stack:preview:update`, which keeps its data; workset 10's shapes reached it before this commit.

## Known limitations and follow-up

- The GUI (New Model From Template with the gallery, the template manager, and Save As Template with the thumbnails) follows in workset 12.
