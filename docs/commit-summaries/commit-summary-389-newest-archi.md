# Commit summary: the newest release of Archi is the reference (#389)

Closes #389.

## Scope

The notation was ported from a commit of Archi between two releases (`5.10.0-SNAPSHOT`), and its drawings were compared with images that Archi 5.5 made. Archi changed several figures between the two, so a difference could be a defect or only a difference in version. The owner chose the newest release for both (2026-12-29): Archi 5.12.1.

This moves the pinned source and the reference images to that release in one change, takes over what the 37 commits in between change, and goes through the index of the frozen drawings again. The comparison in CI, its font, and its tolerance are #388.

## Main changes

### The pinned source

- **`archi-master/`** is at `2e3c4235acce74aeeedba8026b7c721d16b0cf84`, the tag `release_5.12.1`. ADR-0001 has the new pin and says that source and images are of one release; the index of decisions has the rule as a row. The development agreements, the analysis, and the notices name the new version.
- **The generators** (`generate:metamodel`, `generate:icons`, `generate:hints`, `generate:exchange-xsd`): only the first writes something else. Beside the commit in the headers, two abstract classes are gone, `TechnologyObject` and `StrategyBehaviorElement` (Archi 5.11).
  - Artifact, Capability, and Value Stream keep the supertypes that they had through them.
  - **Material** is no technology element any more, as in Archi: it is a physical one and a passive structure element. In WebArchi it shows in one place: a legend sorted by category lists a material with the physical elements, after all of the technology layer.
  - An existing installation gets the new vocabulary, shapes, rules, and viewpoints at its next stack update, as for any change of the semantic assets. No stored model holds an abstract class, so no data moves.

### What the figures take over

- **The tab of a group and of a grouping** (`figures.ts`; `GroupFigure`, `GroupingFigure`): Archi 5.12 draws the outline of the tab as a rectangle as wide as its fill. Before, it was three lines whose right one lay a pixel to the left. Both figures now have their three shapes from one function.
- **An image in a figure with a line of width 3** (`imageRect` in `figure-parts.ts`; `AbstractDiagramModelObjectFigure.applyLineWidthOffset`) lies 1 pixel inside the bounds and not 1.5, as Archi now rounds the offset down. The outline itself does not move. The fill of such a figure does move in Archi, and is not taken over: the notation draws fill and outline on one rectangle, so the fill lies half a pixel off, which shows where the line is translucent or dashed (#390).

### The reference images

- **`pnpm make:archi-images`** (`scripts/make-archi-images.mjs`, `scripts/archi-images/`) draws the image of every view of the four reference models with Archi's Linux build, in a Docker build without a display. It checks the download against the SHA-256 that Archi publishes, sets the font of a view to Segoe UI 9, and replaces the images only when every view has exactly one.
- **The folder** is `tests/gui/fixtures/archi-images/`, without a version in its name: the version is in its README. All 38 images are new. Before, they were made by hand on Windows.
- **Selawik** (OFL-1.1, release 1.01, regular and bold) stands in for Segoe UI. Its files and its licence are in `tests/gui/fixtures/fonts/selawik/`, with a notice.
- **`scripts/lib/archi-images.test.mjs`** fails when a view has no image, when an image has no view, or when the recipe, the README, and the pinned source do not name the same release.

### The index of the frozen drawings

Every drawing was put beside the new image, and every row was gone through:

- **Elements:** 56 of the 61 are as Archi. Of the 48 that differed from Archi 5.5's images, 43 no longer do. Five deviate, by half a pixel, and stay with #391:
  - the icons of Path and Plateau, the arrow in the icon of Course Of Action, and the filled arrow head of Work Package, in its icon and in its figure 2. Archi's image has a line of 1 or 1.2 pixels on the middle of a pixel, and a line of 1.5 or 2 pixels or a fill on the edge between two; the notation moves all of them to the middle;
  - the lower line of Contract's figure 2, which ends half a pixel past the right side of the figure, where Archi clips it.
- **Views of the demo model:** 16 of the 17 are as Archi, the nine that #392 names included. The Business Product View has a contract with the line above (#391).
- **Legends:** Archi 5.12.1 draws the one of the kitchen sink's Appearance view, with the same entries at the same places.

Frozen again are the seven drawings that hold a tab, and no other: `elements/Grouping.svg`, `objects/group.svg`, and the views `16fe3cf9`, `3893`, `3999`, `4056`, and `4279`.

## What the commits of Archi change here

The 37 commits from `fbfa4474` to `release_5.12.1`, by what they mean for the ported parts:

| Commits | What | Here |
| --- | --- | --- |
| `141f02530` | the outline of the tab of `GroupFigure` and `GroupingFigure` | taken over |
| `dd878b123` | `DiagramUtils` becomes `DiagramImageFactory`, `DiagramImageInfo`, and `DPIUtils`; the offset of a figure's bounds is rounded down | the offset is taken over for an image in a figure, and not for the fill of a figure (#390); the size and the extent of an exported image are the same |
| `0d5c3ea7c`, `06292efad` | the two abstract classes, and the order of the interfaces | generated |
| `fd63b151a` | `FigureUtils.getLineDashScale`: dashes are scaled when the zoom is below 100%, on Windows | nothing: the dashes of an SVG scale with the zoom, and at 100% Archi's stay as they were |
| `9826e95b7` | `FigureImagePreviewFactory`: the previews in a dark theme, and the colour of the chosen one | not taken over: the sizes are the same. WebArchi has a dark theme too: the classic shell gives the previews a white background in it, and the touch shell gives them none, which is #655 |
| `4205321e6` | `ConverterExtendedMetadata` and `UnsupportedModelException`: a file with an unknown class is refused with its own message, at the first such class | nothing: `packages/archimate-io` refuses such a file already and names every unknown class, which stays |
| `aa39878ec` | `ArchimateResource` and `ArchimateResourceFactory`: where the options for loading and saving are set | nothing: the files are the same |
| `6c6a5ad24` | Rename always shows in the menu of a view, disabled when it does not apply | nothing: WebArchi's does so already |
| `f06c7e98d`, `2e3c4235a` | the export of an image on Windows, and freeing its resources | nothing: platform code |
| `9477a9716`, `68e0dec4d`, `a8ea4e585`, `b0cf6ea59`, `cc43023a5`, `ada46ba71`, `ef9a6a381`, `901f4649e`, `5e4d07023` with its revert `a41545493` | preference pages, property sections, and other parts of Archi's own interface | not taken over: the platform's widgets |
| `3eda3859f`, `d605afada`, `314dd07e2`, `384b4d7b3`, `8b712063b`, `9e6a014f9`, `92e83b253`, `e47e7dca0`, `368870021`, `9ec17ca84`, `824b9c06e`, `0e335d151`, `05f52195d`, `56f6b3916`, `09d4b1565`, `4b0aa3f0d` | help, comments, build, and versions | nothing; the generated hints are the same |

## Tests

- `packages/notation/test/figures.test.ts`: the outline of the tab of a group and of a grouping, and of a tab as wide as its group.
- `packages/notation/test/images.test.ts`: where an image goes for each of the three line widths, and without an outline.
- `packages/notation/test/legend.test.ts` and `packages/core/test/metamodel.test.ts`: the place of Material and of Artifact.
- `scripts/lib/archi-images.test.mjs` (new): the images, the models, and the release, as above.

With each of these changes, at least one of them fails: the tab's outline a pixel shorter, the offset not rounded down, the grouping's tab darkened like a group's, Material a technology element again, another release in the recipe or in the README, an image taken away, and an image added.

## Validation

- **`pnpm check`** passes: 454 test files with 8,846 tests passed and 2 skipped, and the 32 performance tests.
- **The smoke suite** passes on a clean smoke stack with Trilibre at `main`, `fd524bf`: 174 checks. Of the GUI suite, `views`, `formatting`, `images`, and `image-fit` pass: 29 tests. A first start of the stack failed on a network error while its image was built, before any test ran.
- **`pnpm make:archi-images`** gave the same bytes in every run: all 38 images were new in the first, and none changed in a second that drew them again.
- **Every view beside Archi's image:** outside the workbench, by headless Chromium from the notation's scene, with Selawik as the font and the comparison's own function. All but the sketch view (12.35%) are below the tolerance of 10%, the median is 3.47%, and no image is shifted (`docs/measurements/iteration08-archi-images.md`).
- **Not run:** `pnpm compare:archi`, as the browser of the smoke run has no font of the images (#388). Its 38 tests load and find their images' folder. The rest of the GUI suite is left to CI.

## Known limitations and follow-up

- **#391** has the five elements that lie half a pixel off, as above. Nothing of **#392** is left in the views of the demo model.
- **#390:** the images show four causes beside the text. The arrow head of a wide connection is outlined at the width of the connection here, and at one pixel by Archi; a line of two pixels lies half a pixel lower here; the fill of a figure lies half a pixel off, as above; and the image of the Connections view of the formatting model is one pixel less high than Archi's. Only the fill at a line width of 3 came with the new release.
- **#654:** Archi adds the strength of an influence to the label of its connection (`InfluenceConnectionFigure.setText`), and WebArchi does not. The images of Archi 5.5 show it too.
- **#655:** the previews of the figures have no background in the touch shell's dark theme.
- **#388:** the comparison still runs by hand. The images' letters are Selawik's, drawn on Linux, so text on Windows is as wide as in the images and not the same to the pixel.
- The packages of Ubuntu that draw the images are not pinned. The README of the images names the versions that drew these.
