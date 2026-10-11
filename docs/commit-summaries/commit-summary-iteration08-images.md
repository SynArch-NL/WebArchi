# Commit summary: iteration 8, images and view references

## Scope

Workset 10 of iteration 8, on the branch `iteration08`. Views draw the images of their model, as Archi draws them:

- image objects;
- the images of objects and of the specializations of their elements, in each of their positions;
- view references, with the name and the icon of the view they refer to.

The images come from a new read route of the app-api. Legends are deferred; see the known limitations.

## Archi sources

- **`com.archimatetool.editor/…/diagram/figures/IconicDelegate.java`:**
  - `getImagePath`: an element's object shows the image of its primary specialization, unless its image source (`imageSource`) is its own image;
  - `drawIcon`: the nine positions in an area, the offsets of the sides, the cover fill of position 9 in Java's float arithmetic, the clip to the figure's bounds, and full opacity.
- **Where each figure calls `drawIconImage`,** with the area and offsets it passes:
  - in `RectangleFigureDelegate`, `RoundedRectangleFigureDelegate`, and `elements/AbstractMotivationFigure`;
  - in the own figures of `ProcessFigureDelegate`, `ServiceFigureDelegate`, `BoxFigureDelegate`, `DeviceFigure`, `ApplicationComponentFigure`, `FunctionFigure`, `ValueFigure`, `ValueStreamFigure`, `ObjectFigure`, and `ProductFigure`;
  - in `diagram/GroupFigure`, `elements/GroupingFigure`, and `diagram/NoteFigure`.

  The other figures draw an image in their whole bounds. Every figure draws it between its fill and its outline.
- **`AbstractDiagramModelObjectFigure.isIconVisible`:** by default the icon hides behind an image that the figure shows, not behind an image path that does not load.
- **`diagram/DiagramImageFigure.java`:**
  - the image scaled to the object, at its alpha;
  - white without an image;
  - the border in its border colour;
  - the default size: that of the image.
- **`diagram/DiagramModelReferenceFigure.java`:**
  - a rectangle (`RectangleFigureDelegate`);
  - the icon of the referenced view's class at 18 plus the line width from the right, 6 down;
  - an icon offset of 22.

  The icons are those of `diagram/ArchimateDiagramModelIconDelegate.java`, `sketch/figures/SketchModelIconDelegate.java`, and `com.archimatetool.canvas/…/figures/CanvasModelIconDelegate.java`.
- **`ui/factory/diagram/DiagramModelReferenceUIProvider.java`:** the default fill of a view reference, `#dcebeb`. It was white.
- **`com.archimatetool.model/…/impl/DiagramModelReference.java`:** `getName` is the name of the referenced view.

## Main changes

### App-api

- **`GET /api/models/{modelId}/image?path=`** (new):
  - reads the subject of the image (ADR-0007) in one HealthyData call;
  - answers its bytes, as stored in hexadecimal or as SVG source;
  - takes the media type from its bytes, so that a file with a misleading extension is not served as something else; an SVG file by its extension (`models/image-types.ts`, new);
  - may be cached by the browser for a year (`immutable`): a model ID is new for every import, and Archi gives every new image a path of its own;
  - sends a sandbox content security policy and `nosniff`, so that an SVG image opened on its own runs nothing;
  - answers `ImageNotFound` (404) for a path that the model lacks.
- **The view read model:** every concept gets `specializationImage`, the image of its primary specialization.
- **ADR-0011:** the route, its call, its query plan, and the new reason.
- **The OpenAPI contract and the client:** regenerated.

### Notation

- **`figure-parts.ts`:**
  - `FigureImage`, `ImagePlacement`, and `ImageOffsets`;
  - `imageRect`: the rectangle of `applyLineWidthOffset` that Archi draws images in;
  - `imageShapes`: the port of `drawIcon`;
  - `withImage`: puts the image after the shapes before it, and splits the last of them into its fill, below the image, and its outline, above it.
- **`figures.ts`:**
  - `resolveStyle` takes whether the object shows an image;
  - the placements of boxes, groups, groupings, and notes;
  - `referenceFigure` and `imageObjectFigure` (new);
  - `drawFigure` adds the image of every figure but a junction's.
- **`element-figures.ts`:** the placements of the own figures listed above.
- **`scene.ts`:**
  - `buildScene` takes the loaded images and the referenced views (`SceneResources`);
  - `imagePathOf` and `viewImagePaths`;
  - an image object takes the size of its image;
  - a view reference takes the name of its view.
- **`draw.ts`:** `sceneImageHrefs`, and `sceneSvgDocument` can put the images elsewhere (`hrefs`).
- **`svg.ts`:** the tag `image`.

### Web

- **`api/queries.ts`:** `imageUrl` and `viewImagesQuery`: the images of a view, loaded for their natural size. One that does not load is left out, as Archi leaves out an image it cannot read.
- **`ViewEditor.tsx`:** draws the view once its images are loaded, with its images and the views it refers to.
- **`exportView.ts`:** the SVG and PNG exports hold the images as data URLs. A PNG is drawn from the SVG, which can load nothing from elsewhere.
- **`ExportMenu.tsx`:** both exports are asynchronous and report a failure.

### Tests

- **`apps/app-api/test/reader.test.ts`:**
  - every image of the kitchen sink reads byte for byte;
  - an SVG image and a PNG image;
  - images stay in their model;
  - `ImageNotFound` and `ModelNotFound`;
  - the specialization image of every concept of every view of the kitchen sink, as its file has it.
- **`apps/app-api/test/read-routes.test.ts`:**
  - the media type from the bytes, also for a PNG named `.svg`;
  - one call;
  - the cache, sandbox, and `nosniff` headers;
  - 400 without a path;
  - 404 with the reason.
- **`apps/app-api/test/health.test.ts`:** the OpenAPI contract lists the image route.
- **`packages/notation/test/images.test.ts`** (new):
  - the nine positions;
  - the offsets;
  - the cover fill in both directions;
  - the clip;
  - the split between fill and outline;
  - the image in a box and in the own figures of a process, a component, and a node;
  - no image on a junction;
  - the image source of an object;
  - an image that did not load;
  - image objects;
  - view references with the icon of each view class;
  - the images inside an exported document.
- **`packages/notation/test/figures.test.ts`, `scene.test.ts`:**
  - icon visibility follows the image shown;
  - the placeholder examples are now sketch objects, as view references have their figure.
- **`apps/web/test/views.test.tsx`:**
  - images load for their natural size, and one that does not load is left out;
  - the SVG export waits for the images.
- **`apps/web/test/mocks/handlers.ts`:** the image route answers `ImageNotFound`, as Archisurance has no images.
- **The smoke suite:**
  - **`read-smoke.mjs`:**
    - every image of both models reads as in its file, in at most one call;
    - a missing image is `ImageNotFound`;
    - the specialization image of every concept of every view is its file's.
  - **`smoke-suite.mjs`:**
    - the web proxies an image with its type and sandbox;
    - the OpenAPI contract lists the image route.
  - **`docs/testing.md`:** describes the new steps.

## Comparison with Archi

- **The Archimate View of Archisurance,** with twelve view references, went from 21.35% of the drawing differing to 1.95%.
- **The Appearance view of the kitchen sink** went from 19.80% to 6.27%. Most of what still differs there is its label expressions (workset 11).
- **The Viewpoint view,** with the images of two specializations, went from 13.43% to 3.63%.
- **Enlarged beside Archi's,** these sit on the same pixels:
  - the image of a specialization in the middle of a business actor;
  - the cover fill of an application component;
  - the own image at the top left of a node;
  - the view reference's icon;
  - the image object with its border.
- **The median** over all views is 3.63%, the largest 12.63%: the sketch view, whose figures come with iteration 19 (`docs/measurements/iteration08-archi-images.md`).

## Deviations from Archi

- **An image without a loaded image:** Archi draws a landscape icon in the middle of an empty image object. WebArchi leaves it white, as that icon is one of Archi's image files.
- **TIFF images** are served, but browsers other than Safari do not draw them, so they are left out as an image that does not load.
- **Lines wider than 1:** the clip of an image follows the outline rectangle where Archi's graphics are translated by half the line width. That is a difference of half a pixel, and only for images in such figures.

## Validation

- **`pnpm check`:** passed with 926 tests:
  - the generate check;
  - typecheck, lint, and format;
  - dependency rules;
  - tests and performance.
- **`pnpm compare:archi`:** 32 views against the smoke stack, rebuilt with this code, with HealthyData at `main` `a896b3c`.
- **Integration smoke:** 45/45 steps on a clean smoke stack, including the new image steps.
  - **An earlier run on the smoke stack as it was** failed one step: the audit of the dataset after the imports took longer than its 10 seconds. That stack had collected 41 models from earlier runs. As `docs/testing.md` prescribes for a full run, the stack was rebuilt from clean (`pnpm stack:test:down`, `pnpm stack:test:up`); there the audit takes 3.2 seconds.
- **GUI tests:** 21/21 passed on that stack. `pnpm compare:archi` gives the same report there.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a896b3c`.

## Known limitations and follow-up work

- **Legends are deferred.** Archi 5.10 draws a note with a `legend` feature as a legend (`LegendFigure`, `LegendGraphics`): small figures of the element types and relationships of the view. Archi 5.5, which made the reference images, draws it as a note, and so does WebArchi. A legend needs filled variants of the icons and drawings of the relationships, without a reference image to check them against. It is proposed to the user at the close of the iteration.
- **The images of a view load before it is drawn.** A view with many large images opens after the slowest of them.
- **Sketch objects** are still placeholders; sketch and canvas views stay with iteration 19 (development plan). A view reference to a sketch or canvas view already shows its icon.
