# Commit summary: iteration 13, the Figure and Image tabs

## Scope

Workset 7 of iteration 13 (formatting and presentation). The Figure and Image tabs become editable, the Main tab of an image object chooses its image, and Position ▸ gets Reset Image Aspect Ratio (deferred from iteration 11 to this iteration with the Image tab). It follows the GUI slice protocol (development agreements §11):

- **Screen intent:** a modeller chooses an element's figure from the previews of its two figures; and chooses whether an object shows its icon, whether an element takes its image from its specialization or has one of its own, which of the model's images it shows, and where; and gives an object that its image fills the image's proportions. Archi's reference: `DiagramFigureTypeSection` with `FigureImagePreviewFactory`, `IconVisibleSection`, `ImageSourceSection`, `IconSection` and `ImageChooserSection` with `ImageManagerDialog`, `DiagramModelImageSection`, and `ResetAspectRatioAction`. Uploading an image waits for iteration 15.
- **Information architecture:** the Figure tab: two previews, the chosen one outlined in blue, none for a selection of different element classes. The Image tab, in the order of Archi's help: Show Icon, Image (the source), Preview, Custom Image (or Image) with "Choose..." and "Remove Image", and Position. The gallery: "My Images", "Choose an Image", a slider for the thumbnails, the model's images smallest first, the current one chosen; a note when the model holds none.
- **Contract matrix:** `setFormat` (workset 3) for the figure, Show Icon, the source, the image, and its position; `setBounds` for the aspect ratio; the model's images (workset 3) for the gallery, and the image route for its thumbnails.

## Main changes

- **`packages/notation/src/figure-preview.ts`:** `figurePreviewView`, ported from `FigureImagePreviewFactory.getPreviewImage`: one object of 120 × 55 with the class's default name, the inbuilt fill and line colours, the line colour not derived, the text of figure 1 at the bottom for the elements whose shape is an icon and on the left for a grouping. The web app draws it with the scene, as an SVG image.
- **The web app:**
  - `figureImageSections.tsx`: `FigureTab` (the previews as radio buttons, "Figure Type"), `ImageTab` (Show Icon, Image Source, the preview of the image that the object shows, from its specialization or its own, the chooser, disabled for an element whose image comes from its specialization, and Icon Position), and `ImageChooser` ("Choose..." and "Remove Image": Set Image, Clear Image);
  - `dialog/ImageGalleryDialog.tsx`: the gallery of `ImageManagerDialog`, with a click to choose, a double click or Enter to confirm;
  - `componentSections.tsx`: the Figure tab for objects with two figures, the Image tab when every selected object has one of its sections, the Main tab of an image object with its image and documentation;
  - `viewMenu.ts` and `ViewEditor.tsx`: Position ▸ Reset Image Aspect Ratio after Default Size, enabled when it changes a selected object: an image object, or an object whose image fills it, keeps its larger side and takes the image's ratio for the other (`aspectRatioSize` of `core`), as one `setBounds`;
  - `views/textMeasure.ts`: the measure of text, shared by the views and the previews;
  - `queries.ts`: the query of the model's images; `@webarchi/app-api-client` exports `ImagesResponse`.
- **`THIRD_PARTY_NOTICES.md`:** `figure-preview.ts` with its Archi source.
- **Tests:**
  - `packages/notation/test/figure-preview.test.ts`: the size, colours, and text of the previews;
  - `apps/web/test/figureImage.test.tsx`: 5 cases: the figures and Figure Type, none for different classes, Show Icon, source, and position with the chooser disabled, an image chosen from the gallery and removed, and the image of an image object;
  - `viewMenu.test.ts`: Reset Image Aspect Ratio after Default Size, enabled only when it changes an object;
  - `views.test.tsx` and the GUI spec `views.spec.ts` read the figure and the image's choices from the new controls;
  - `tests/gui/specs/formatting.spec.ts`: a flow that switches Client's figure and undoes it, and a flow on a copy of the kitchen sink that gives a business role an image of its own from the gallery, makes the web server's image fill it, and resets its aspect ratio to the square of its image, with the export through Archi's checker.

## Deviations from Archi

- **The gallery offers the images of the open model;** Archi's lists every open model and "Open from File...", which wait for the upload of iteration 15.
- **The preview of an image is not a drop target** and opens no file chooser; Archi's takes a dropped file.
- **Reset Image Aspect Ratio acts on an object of the default size too:** WebArchi takes the drawn size, where Archi skips an object whose stored size is -1. Its undo label is "Reset Image Aspect Ratio", where Archi's compound takes "Move/Resize" from its commands.

## Validation

- **`pnpm check`:** passed in full: the generators, typecheck, lint, format, dependency rules, `pnpm test` (1636 tests in 136 files), and `pnpm test:performance` (6 tests). A first run stopped on a lint finding in the new test.
- **GUI:** on the smoke stack rebuilt with this workset: `formatting.spec.ts` (6 flows), `views.spec.ts`, and `diagram-editing.spec.ts` passed, 26 flows. The first runs of the image flow clicked an object outside the visible part of the view, matched an image by a name that Archi's paths do not have, and opened the Position submenu by an ambiguous name; the flow takes visible objects, the gallery's last image, and the submenu as the editing spec opens it. The copies of the kitchen sink that the failed runs left on the smoke stack are deleted.
- **Smoke tests:** not affected: this workset changes the web app and a pure function of the notation package, and no API.
- **Visual check:** on the preview, Client's Figure tab, viewed only: the box with an icon outlined in blue beside the actor with its text at the bottom, as Archi's Figure tab shows them. The page needed a reload after the rollout to take the new web app.
- **Preview:** rolled out with `pnpm stack:preview:update`, its data kept.
- **HealthyData:** `main` `a7c0f3a`, which `pnpm stack:test:up` confirmed as `origin/main`.

## Known limitations and follow-up

- Uploading an image, and choosing one from another model, follow in iteration 15.
