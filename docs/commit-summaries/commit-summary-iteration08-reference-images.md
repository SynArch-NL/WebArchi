# Commit summary: iteration 8, Archi's reference images

## Scope

Workset 3 of iteration 8, on the branch `iteration08`:

- Archi's own images of every view of the two reference models, as a frozen fixture;
- the pixel comparison of the workbench's PNG export with them, with its report and a baseline measurement;
- a link to a view, which the comparison uses to open each view.

The tolerance of the acceptance is agreed with the user at the close, on the last measurement.

## Archi sources and tools

- **Archi 5.5.0** (build 202501291110), installed on the development machine. Its command line made the fixtures of iteration 3, and here makes the images: `--html.createReport` writes an HTML report with an image of every view.
- **`com.archimatetool.reports/…/html/HTMLReportExporter.java`:** the images are `DiagramUtils.createModelReferencedImage(view, 1, 10)`, at scale 1 with a margin of 10, as the export of workset 2.
- **Archi's preferences:** its workspace sets none that change the drawing, so the images show Archi's defaults. Only that one key was read from the preferences file; nothing else of it is kept.

## Main changes

- **`tests/gui/fixtures/archi-5.5/`** (new):
  - `archisurance/`: the 17 views of the demo model;
  - `kitchen-sink/`: the 15 views of the kitchen sink;
  - a README on how they were made and what they do not show (legends, which Archi 5.5 lacks, and fonts on other systems).
  - 592 kB of PNG images in all.
- **`tests/gui/compare/archi-images.spec.ts`** (new), with `playwright.compare.config.ts` and `pnpm compare:archi`:
  - each view opens by its link, and the workbench exports it as PNG at 100%;
  - the kitchen sink is imported into the smoke stack when it is missing;
  - the comparison runs in a blank page, so it needs no image library:
    - our image may be shifted by up to 4 pixels as a whole;
    - a pixel differs when a pixel of either image has no pixel of the other at or next to it within 24 per colour channel;
    - the share is of the drawn pixels, those that are not white in either image;
  - it writes `test-results/archi-images/report.md`, and per view the image of the differences and our export;
  - it fails a view only above `WEBARCHI_PIXEL_TOLERANCE`, which is unset until the tolerance is agreed.
- **A link to a view:**
  - **`apps/web/src/routing.ts`:** `#/models/<model>/views/<view>`;
  - **`App.tsx` and `Workbench.tsx`:** such a link opens the view in the editor area once the layout is ready, also when the link changes;
  - the tab shows "Reading the view…" until the view's name is read.
- **`docs/measurements/iteration08-archi-images.md`** (new): the setup, the measure, the tolerance to agree, and the baseline.
- **`docs/testing.md`:** the pixel comparison, which runs on the development machine and not in CI.
- **`THIRD_PARTY_NOTICES.md`:** the images, drawn by Archi.
- **`package.json`, `tests/gui/package.json`, `tsconfig.json`:** `pnpm compare:archi`, and the compare folder in the typecheck.

### Tests

- **`apps/web/test/workbench.test.tsx`:**
  - the routes: library, model, and view, with escaped IDs, an empty view ID, and a round trip;
  - the link of a view opens its tab and draws it.
- **The comparison itself:** 32 views, against the smoke stack.

## The baseline

The drawing of iteration 7 against Archi's (`docs/measurements/iteration08-archi-images.md`):

- **The image sizes** equal Archi's for 30 of the 32 views. So the area of workset 2 (the extent with its margin, a connection's points with its decorations) matches Archi's. The two exceptions are Appearance and Relationships of the kitchen sink; their causes are left to the worksets on formatting and connections.
- **The shares of the drawing that differ** run from 0.3% to 59.5%. The largest differences, and the worksets that address them:
  - the viewpoint view: the ghosting, workset 7;
  - the Appearance view: workset 7;
  - the Archimate View: view references, workset 10;
  - the Relationships and Connection appearance views: connections, workset 8;
  - the element views: figures, worksets 4 to 6.
- **The position and line height of text** differ in every view.

## Deviations from the plan

- **The images are PNG files of the HTML report,** not SVG exports made by hand. The plan names the command line for the reference images; it makes every view at once and can be repeated.
- **Legends** are compared with the source of Archi 5.10, not with images.

## Validation

- **`pnpm check`:** passed with 874 tests:
  - the generate check;
  - typecheck (now with `tests/gui/compare`), lint, and format;
  - dependency rules;
  - tests and performance.
- **`pnpm compare:archi`:** 32 of 32 views compared against the smoke stack, rebuilt with this code (`pnpm stack:test:up`), with HealthyData at `main` `a896b3c`.
- **GUI tests:** 21/21 passed.
- **The images of the differences** were looked at for the Actor Cooperation view, the business elements, and the Archimate View. They show what the measure says: connection labels, curves, placeholder figures, and the fills of view references.
- **Integration smoke:** not run. No contract, fixture, or smoke step changed.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a896b3c`.

## Known limitations and follow-up work

- **Text will always differ somewhat:** Archi draws it with GDI and the browser with its own anti-aliasing, and the line height and the wrapping of long words differ. The tolerance has to allow for that.
- **The shift is searched within 4 pixels.** The Relationships view hits that limit, because its size differs from Archi's.
