# Commit summary: iteration 15, images in the GUI

## Scope

Workset 6 of iteration 15 (specializations, the Properties Manager, and images), on the branch `iteration15`. A modeller adds images to a model in the workbench, as Archi's image gallery and Image tab do. It follows the GUI slice protocol (development agreements §11):

- **Screen intent:** a modeller gives an object an image from a file, from another model, or from the model's own images, and deletes an image that nothing shows any more. Archi's reference: `ImageManagerDialog`, `ImageChooserSection`, `IconSection` (the preview that takes a dropped file and opens the gallery with a double click), and `ArchiveManager.addImageFromFile` and `copyImageBytes`.
- **Information architecture:** the gallery "My Images" with "Select" on the left (the open model, the library's other models by name, and "Open from File..." last) and the images of the chosen model on the right, the smallest first, the unused ones of the open model named "(not used)"; Delete for an unused image of the open model, OK, and Cancel. The preview of the Image tab takes a dropped file and opens the gallery with a double click, when the image can be chosen.
- **Contract matrix:** the images read with `used` (workset 3), the models list for the other models, the image route for an image of another model, `addImage` as a dry run for the path and in the compound that shows it, `setFormat`, and `deleteImage`.

## Archi sources

Archi's own code, MIT; only behaviour is rebuilt.

- **`propertysections/ImageManagerDialog`:** "My Images", "Choose an Image", "Select", the models and "Open from File..." (sorted last), the file types of its file dialog, the thumbnails and their slider, and its result: a file, or an image of a model.
- **`propertysections/ImageChooserSection`:** a file through `addImageFromFile`, an image of another model through `copyImageBytes`, one of the model by its path, set on every selected object as "Set Image".
- **`propertysections/IconSection`:** the preview with "Drag an image onto here or double-click to select".

## Main changes

- **`apps/web/src/editing/imageChoice.ts` (new):** what the gallery chose (an image of the model, a file, or an image of another model) and `imageEdit`, which checks a file as the app-api would (2 MiB, the formats of `imageFormat`), names it with `createImagePath` of `core`, and asks a dry run of `addImage` for the path: the path of the same bytes when the model holds them, so that nothing is added, or the new one with its `addImage`.
- **`apps/web/src/dialog/ImageGalleryDialog.tsx`:** the models on the left with "Open from File...", the images of the chosen model, "(not used)" in the names of the open model's unused images, and Delete, which takes the chosen unused image as one "Delete Image".
- **`apps/web/src/workbench/properties/figureImageSections.tsx`:** `ImageChooser` with the preview of the Image tab, which takes a dropped file and opens the gallery with a double click; `useImageEdit`, which sets the image of the selected objects, with the `addImage` of a new image first in the same edit, and reports a file that is no image as a refused edit is reported.
- **`formatSections.tsx`:** `useFormatEdit` takes operations that come first in the same edit. **`componentSections.tsx`:** the Main tab of an image object takes images the same way.
- **The texts** of the gallery and the preview, and "Delete Image".

## Deviations from Archi

- **The gallery offers the library's other models,** where Archi offers the models that are open, and the open model even when it holds no images.
- **The open model shows every image it holds,** used or not, and Delete takes one that no object shows; Archi shows the images in use and drops the others when it saves.
- **Set Image with a new file is one edit:** its undo takes the image away again, where Archi keeps the image unsaved.
- **A file is checked before it is sent** (2 MiB, the formats by their first bytes or SVG by its text); Archi reads it with its image library.
- **"Open from File..." keeps the gallery open** while the browser's file chooser shows; Archi hides its dialog.

## Tests

- **`apps/web/test/figureImage.test.tsx`:** the gallery's images in their own list; a file from "Open from File..." as a dry run and one compound of `addImage` and `setFormat` with a path of Archi's form; a dropped file whose bytes the model holds, shown by that path without an `addImage`; an image of another model of the library; Delete enabled only for an unused image, and its `deleteImage`; a dropped file that is no image, reported with nothing sent.
- **`tests/gui/specs/images.spec.ts` (new):** on a copy of Archisurance, a PNG from "Open from File..." on a group of the Goal and Principle View, shown in the figure and the preview, one undo that takes the image away and a redo, the same file again keeping one image, Remove Image, and Delete in the gallery, with the export checked by Archi's checker twice.
- **`tests/gui/specs/formatting.spec.ts`:** the image flow of iteration 13 counts the thumbnails in the gallery's list of images, beside the new list of models.

## Validation

- **`pnpm check`:** passed in full: the generators, typecheck, lint, format, dependency rules, `pnpm test` (1931 tests in 159 files), and `pnpm test:performance` (6 tests).
- **GUI:** on the smoke stack rebuilt with this workset, `images.spec.ts` and `formatting.spec.ts` passed, 10 of 10 flows in 3.0 minutes. Playwright's own Chromium of its installed version is not on this machine; the runs use the Chromium in Playwright's cache through `WEBARCHI_CHROMIUM`, as `docs/testing.md` describes.
- **Smoke tests:** `pnpm smoke:integration` passed 89 of 89 steps; this workset changes the web app only.
- **Visual check:** on the preview, the gallery of a group's Image tab in the demo model, viewed only and cancelled: "Select" with the demo model, the library's other models, and "Open from File...", and the note that the model holds no images.
- **Preview:** rolled out with `pnpm stack:preview:update`, its data and install profile `demo` kept.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- **Next:** workset 7, the Specializations Manager, whose image chooser takes the gallery of this workset.
