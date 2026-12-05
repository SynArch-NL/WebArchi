# Commit summary: a check in CI sees what a figure, an icon, and a whole view draw (#293)

## Scope

Issue #293, a high finding of the quality review 2026-12 (#333): the documents named golden images as a test layer, and no gate compared anything that a view draws. The GUI suite's screenshots compare nothing, the comparison with Archi's images runs by hand, and most unit tests of figures and icons asserted only that something was drawn. With it, the gesture rules that no unit test noticed.

The branch is `test/293-figures-drawn-checked` from `main` at `71a7082`. Tests, fixtures, and documents only: no runtime code changed.

Not in this workset, as the issue leaves it to the owner: who runs the comparison with Archi, on which font, with which tolerance, and the two views that a run of 2026-11-25 measured above the tolerance. Nothing of `pnpm compare:archi` was run.

## Changes

### The frozen drawings

- **`packages/notation/test/drawn/drawings.ts`** makes 84 drawings, each a standalone SVG document:
  - `elements/<class>.svg` for each of the 61 element classes: figure 1 (the box with its icon) and figure 2 (its own shape) at Archi's preview size of 120 by 55 through `figurePreviewView`, and the icon as a legend draws it (`drawFilledIcon`); the junction as its two types;
  - `objects/`: a group, a note, a view reference, and a legend;
  - `connections/relationships.svg` and `connections/plain.svg`: one connection per kind through `buildScene` and `drawSceneConnection`, so that the mapping from a concept to its ends is in it: the eleven relationships, the access relationship in its four types, the association plain and directed, an influence with a label, and the plain connection in its line styles and arrows;
  - `views/archisurance/<view>.svg`: the 17 views of the demo model (`packages/semantic-install/assets/generated/Archisurance.archimate`) as `drawScene` draws them, in the area of `imageBounds`.
- **Their form** depends on nothing of the machine: text is measured with `ESTIMATED_MEASURE` (arithmetic, the measure of the server's image of a view), every number is rounded to three decimals also inside path data, points, and transforms, and the IDs come from the model's file. One element on a line, indented, so that a difference reads as text; a browser and a pull request show each file as an image.
- **`packages/notation/test/drawn.test.ts`** compares each drawing with its file (one test per file), and fails on a file that nothing draws any more, on a file without a row in the index, on a row without a finding, on an element class without two figures and an icon, on a number with more than three decimals, and when exchanging two parts of the Layered View (a container and its child, the last object and the first connection, two connections) would give the frozen file.
- **`packages/notation/test/drawn/freeze-drawings.ts`** writes the files, by `node packages/notation/test/drawn/freeze-drawings.ts`. No test run and no option of the test runner writes them.
- **`packages/notation/test/fixtures/drawn/`**: the 84 files, 355 KiB together (elements 116, objects 4, connections 7, views 228; the largest file 31 KiB), and `README.md`, their index.

### What was looked at before freezing

Each drawing was drawn by headless Chromium from the same scene and put beside Archi 5.5's image of the same thing (`tests/gui/fixtures/archi-5.5/`): the elements in the kitchen sink's element views (both figures of all 61 classes, enlarged three times, with the pixels marked that differ under the pixel comparison's rule), an icon's place measured as the box of its dark pixels and the shift that matches Archi's best; the connections in the kitchen sink's Relationships view and the formatting model's Connections view; the views of the demo model against Archi's images of them. The index records the finding per file: `as Archi`, `deviates:` with what, or `no reference:`. Nothing was fixed; a deviating drawing is frozen as it is and marked: 48 of the 61 element files (38 of them for the place of the icon, by 1 or 2 px) and 9 of the 17 views.

- **Elements, figure 2:** the cloud of Meaning is narrower than Archi's (87 px against 114 of 120); the left circle of the three collaborations, the straight edges of the three interactions, the right edge of Resource's body, and the left corner of Material lie about 2 px from Archi's; the gears of Equipment, the arrow of Outcome, and the lines of Gap differ in places; the dashes of Grouping's border start elsewhere.
- **Elements, the icon of figure 1:** 22 icons lie 1 px right of Archi 5.5's (those of Driver and Plateau among them), 11 lie 1 px above it, those of the three interfaces and of Path 2 px above it, that of Course of Action 1 px below it; their places are the icon origins of Archi's later source, which the port follows (`archi-master/`, for example `ObjectFigure.getIconOrigin`), so the difference is between Archi 5.5's images and that source. The icons of Path and Driver are heavier than Archi's, those of Plateau, Deliverable, and Representation grey where Archi's are black, and that of Distribution Network differs in weight and shape.
- **Views of the demo model:** 8 of 17 differ from Archi's only in the text; in 8, parts of slanted or dashed connections differ by more than a pixel; in 2 (one of them among those 8), the slanted edge at the lower right corner of a node.
- **Other objects and connections:** as Archi; the legend has no reference (Archi 5.5 draws none).

### The gesture rules

- **`packages/diagram/test/gestures.test.ts`**, tables with the expected numbers written out: `gridResize` for all eight directions and for the smallest size; `resizedBounds` for all eight directions and its smallest size; `withinContainer` for each side, the corner, and an object without a container; `guideMove` for each edge and the centre on both axes, the nearest edge, the threshold, and both axes at once; `objectAt` at each edge of an object and of a nested one; `connectionAt` up to its reach and for a hidden connection; `handleAt` and `handlePositions` for each of the eight handles.
- **`packages/notation/test/anchors.test.ts`**: the orthogonal anchor for a reference in each of the sixteen zones around a figure with rounded corners.

### The documents

- **`docs/development-agreements.md` §9:** the unit layer names the frozen drawings; the GUI layer says that its screenshots compare nothing; the comparison with Archi is a layer of its own, run by hand; a new point says what is compared where.
- **`AGENTS.md`**, "Bugs and regression control": the three places, with the command that freezes the drawings.
- **`docs/testing.md`:** a section "The frozen drawings"; the pixel comparison says that it is the only one with golden images and that no gate holds a change to it; a row in "Minimum checks per change".
- **`docs/development-plan.md`:** the row "Visual regression" of the test layers.

## Archi sources

Nothing was ported. Consulted as the functional reference for the review of the icon places: `com.archimatetool.editor/…/diagram/figures/elements/ObjectFigure.java`, `InterfaceFigure.java`, `ProcessFigure.java`, `FunctionFigure.java`, `ServiceFigure.java`, and `EventFigure.java` (`getIconOrigin`). No code of draw2d or GEF was read or used.

## Validation

- **Mutations**, each run against the unit tests of `packages/notation` and `packages/diagram` as they were, and against the new tests. All 28 fail a new test. Of those that every earlier test let pass:
  - the order of two layers (`drawScene` paints the connections before the objects);
  - `gridResize`: the width snapped instead of the right edge, the height instead of the bottom edge, no smallest size on a resize by w, the height kept on a resize by n, n handled as w;
  - `withinContainer`: no clamp on x, none on y, the width kept;
  - `guideMove`: the vertical guide snapped along x, no vertical guide, the centre taken as the bottom, the threshold exclusive, the first edge instead of the nearest;
  - `connectionAt` finds a hidden connection; `objectAt` with the right edge included, and with the top edge left out;
  - two entries of `RESIZE_DIRECTIONS` exchanged; n and w exchanged in `resizedBounds`;
  - the orthogonal anchor right of the top corner, and left of the bottom corner.
- Mutations that an earlier test noticed too, and now the new tests as well: one point of the process icon, the arms of the actor's figure, the height of the filled arrowhead, two handle positions exchanged, and three zones of the orthogonal anchor. Five of them failed one earlier test each; the anchor below the middle that lands on the top failed 39 earlier tests in five files, and the anchor above the right corner two (corrected by the review fixes, `commit-summary-293-review-fixes.md`: this line said one test each).
- **`pnpm check`:** see the pull request for the run on the final tree.
- **Not run:** the smoke suite and the GUI suite, as no runtime code, contract, or fixture of theirs changed; `pnpm compare:archi`. No stack was started, so no HealthyData commit applies.

## Known limitations and follow-up

- The frozen files say that a drawing is what it was, not that it equals Archi's; the index says the second, as of 2026-12-04. The deviations it lists are not fixed here.
- Not frozen: the formats of an object (gradients, opacity, line styles, fonts), the ghosting by a viewpoint, images, Manhattan routing, the kitchen sink's and the formatting model's views, and what the browser's engine adds (selection, handles, the grid).
- The text in the files is placed by the estimated measure; a browser measures with its own font and may break a label elsewhere. A change to that estimate changes most files.
- The comparison with Archi's images still runs by hand, and its measurements were last recorded on 2026-10-15; the decision on it is the owner's (#293's scope, not this workset).
