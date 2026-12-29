# Commit summary: the comparison with Archi's images runs in CI, with a tolerance per view (#388)

Closes #388.

## Scope

`pnpm compare:archi` compared the views with Archi's images by hand, on the smoke stack, on a machine with Archi's font, and let 10% of a view differ. Nobody ran it. The owner decided on the issue that it runs in CI with the font of the images, and that a view that gets worse fails. Nothing in the drawing of a view changes here.

## Main changes

### The workflow

- **`.github/workflows/ci.yml`:** the job `checks` has two steps more after the build: it installs Playwright's Chromium, as `integration-smoke` does, and runs `pnpm compare:archi`. What may skip, the permissions, the secrets, the triggers, the runners, and the steps of the lock stay as they were.
- **`scripts/lib/ci-workflow.test.mjs`** has the two steps in its list of the job, each as a whole step.

### The comparison (`scripts/compare-archi.mjs`, `tests/gui/compare/`)

- **No stack.** `scripts/lib/reference-views.mjs` reads each view through the app-api's own reader, from the Trilibre in memory of the unit tests. `tests/gui/compare/page.ts` builds the scene with the notation and the web's text measure, and makes the PNG with the web's own export (`pngOf`, which `apps/web/src/views/exportView.ts` now exports for it). 38 views take about 4 seconds. The views are read in the scripts and not beside the page, as the lint has the types of the app-api's source there already: in the project of the GUI tests they took it over the memory that Node gives it.
- **The fonts of the images.** `fonts.conf` gives the browser the fonts of `tests/gui/fixtures/fonts/` and no other, and fixes how the letters are drawn. `compare-views.ts` asks the browser for the font of every text, and ends with an error for any other than the stand-in.
- **A tolerance per view.** `tolerances.json` has the number of differing pixels of every view, and one margin, 5 pixels. A view fails when it differs more, and also when it differs less, so that its tolerance goes down with a fix. A view without a tolerance and a tolerance without a view fail.
- **`pnpm measure:archi`** (`scripts/measure-archi.mjs`) measures again and writes that file. The comparison never does.
- **The measure** lost its shift of the whole image by up to 4 pixels. No view needed it, and it would hide a drawing that lies a few pixels off.
- **Removed:** the Playwright test and its configuration, `WEBARCHI_PIXEL_TOLERANCE`, the 10%, and the exception for the sketch view, which has a tolerance as every view has.

### Fonts

Three faces of Liberation (Sans regular and bold, Serif bold italic), which stand in for Arial and Times New Roman in the images, are added in `tests/gui/fixtures/fonts/liberation/`. They come from the package `fonts-liberation` 2.1.5 of Ubuntu 24.04, the one that drew the images, with their licence (SIL Open Font License 1.1) and a section in `THIRD_PARTY_NOTICES.md`. No product image contains them.

### Documents

- `docs/adr/README.md`: the row on the pixel tolerance, and the row on what CI compares.
- `docs/testing.md` ("Pixel comparison with Archi", and the places that said that it runs by hand), `docs/development-agreements.md` §9, `docs/technology-choices.md`, `docs/development-plan.md`, and `AGENTS.md`, where they had become false.
- `docs/measurements/iteration08-archi-images.md`: the run of this issue, how the margin was chosen, what fails, and what still passes.

## Tests

- `scripts/lib/archi-comparison.test.mjs`: what counts as a differing pixel, what a tolerance lets through on both sides, what a new measurement writes, and that the tolerances and Archi's images have the same names.
- `scripts/lib/ci-workflow.test.mjs`: the two steps, and their order.
- Fourteen faults in the drawing code or the way that letters are drawn each make `pnpm compare:archi` fail, and so does another font; the measurements list them. Changed one at a time in the scenes, every missing connection fails, and every missing element and label that a view shows. Of 1,264 missing or other arrow heads, 54 pass.

## Validation

- **`pnpm check`** passes: 461 test files with 9,065 tests passed and 2 skipped, and the 32 performance tests.
- **`pnpm compare:archi`:** 38 views, no failure, and the same bytes in every run.
- **Against the product:** before `main` was merged in, the workbench of a smoke stack exported all 38 views, in a browser with the same fonts, and every file has the same bytes as the comparison's. Trilibre `fd524bf5983434275c58092931b73210e478b8d7`.
- **Not run:** the smoke suite and the GUI suite, whose tests this does not change; both run in the pull request's CI. The comparison was not run on another processor, nor on a runner of GitHub's own.

## Known limitations and follow-up

- **How Windows draws Segoe UI** is not compared: the images have Selawik's letters, drawn on Linux.
- **It runs on Linux only**, as only there a browser takes its fonts from such a file. Elsewhere it ends with an error that says so.
- **Known differences** are within the tolerances until they are fixed, and the numbers then go down: #390, #391, #654, and the figures of the sketch view. #655 is about pictures that no view shows, so the comparison says nothing about it.
- **A newer Chromium** may draw a little otherwise and then asks for a new measurement in the pull request that takes it.
