# Commit summary: iteration 8, formatting and ghosting

## Scope

Workset 7 of iteration 8, on the branch `iteration08`:

- the gradients of fills;
- the ghosting of what the viewpoint of a view does not allow;
- Archi's line metrics for its default font.

The other formatting of the plan (colours, fill and line transparency, line width, fonts, text alignment and position, icon colour and visibility, derived line colours) was already drawn as Archi draws it. The comparison with Archi's images confirms it.

## Archi sources

- **`com.archimatetool.editor/…/diagram/figures/FigureUtils.java`, `createGradient`:** a linear gradient from the fill colour to white in one of four directions. It reaches past the far side by 15% of the size, so that it does not end in pure white. Its alpha is the fill's.
- **`AbstractDiagramModelObjectFigure`:** a disabled figure:
  - draws its fill at an alpha of at most 100 (`getAlpha`) and its line at 100 (`getLineAlpha`);
  - draws its icon light grey (`getIconColor`).
- **The ghosting:**
  - `diagram/editparts/AbstractArchimateElementEditPart.refreshFigure` and `diagram/figures/connections/AbstractArchimateConnectionFigure` disable what the viewpoint does not allow (`VIEWPOINTS_GHOST_DIAGRAM_ELEMENTS`, on by default);
  - `ViewpointManager.isAllowedDiagramModelComponent` decides it. A connection is allowed when its relationship type and both of its ends are, recursively.
- **Draw2d** (EPL-2.0), rebuilt from its behaviour without its code, and checked in Archi's images:
  - a disabled shape is drawn in the grey 160, 160, 160 (`ColorConstants.buttonDarker`);
  - disabled text is engraved: a white copy a pixel down and right, under the grey text.
- **The line metrics:**
  - in Archi's images, lines of Segoe UI at 9 points are 15 pixels apart, with the baseline 12 below the top of a line;
  - the browser gives the same font an ascent of 13 and a descent of 3, which drew every label a pixel lower and with lines a pixel further apart.

## Main changes

- **`packages/notation/src/figure-parts.ts`:**
  - the style has a `gradient` and `ghosted`;
  - `ghost` gives the style of a disabled figure;
  - `gradientOf` gives a gradient definition with an ID per colour and direction, in the box of the shape it fills;
  - `paint` and `fillOnly` fill with the gradient where they fill with the fill colour, so that darker parts (the side of a node, the tab of a group) keep their colour.
- **`packages/notation/src/figures.ts`:**
  - the style reads the `gradient` feature;
  - a figure with a gradient carries its definition as its first shape.
- **`packages/notation/src/scene.ts`:**
  - the view's class and viewpoint;
  - the objects and ArchiMate connections that the viewpoint does not allow are ghosted. Sketches and views without a viewpoint ghost nothing.
- **`packages/notation/src/text.ts`:**
  - the engraved text of a ghosted label;
  - Archi's line metrics for Segoe UI at 9 points. Other fonts keep the browser's metrics.
- **`packages/notation/src/svg.ts`:** the elements of a gradient.
- **`apps/web/test/tree.test.tsx`:** the first tree test waits up to five seconds for the Views folder. It failed once under the load of the whole check, after a second; alone it passes.
- **`THIRD_PARTY_NOTICES.md`:** the ported and rebuilt parts.
- **`docs/measurements/iteration08-archi-images.md`:** the measurement after this workset.

### Tests

- **`packages/notation/test/figures.test.ts`:**
  - gradients in four directions, from the fill colour to white, with their definition first;
  - the darker side of a node without the gradient;
  - the `gradient` feature.
- **`packages/notation/test/scene.test.ts`:**
  - the organization viewpoint ghosts a process and the connection to it, not the actor;
  - views without a viewpoint and sketches ghost nothing.
- **`packages/notation/test/text.test.ts`:**
  - the engraved disabled text;
  - Archi's line metrics for Segoe UI at 9 points, also bold, and the browser's for other fonts and sizes.

## Comparison with Archi

- **The viewpoint view** of the kitchen sink went from 59.5% of the drawing differing to 13.4%. What is left there is the images that workset 10 draws.
- **The gradient and the transparency** of the Appearance view look as Archi draws them.
- **Text** sits on Archi's lines in every view. Most views went down by 0.3 to 1 point.
- **The median** over all views is 3.84%; the largest is 21.35%, the view references of the Archimate View, workset 10 (`docs/measurements/iteration08-archi-images.md`).

## Deviations from Archi

- **The gradient spans the box of each shape it fills,** not the rectangle that each Archi figure passes to `applyGradientPattern`. For boxes they are the same; for a shape inside its bounds, such as a goal's circle, the gradient follows the shape.
- **Line metrics for fonts other than Segoe UI at 9 points** come from the browser. Archi gets them from Windows and its images show only the default font.

## Validation

- **`pnpm check`:** passed with 893 tests:
  - the generate check;
  - typecheck, lint, and format;
  - dependency rules;
  - tests and performance.
- **`pnpm compare:archi`:** 32 views against the smoke stack, rebuilt with this code, with HealthyData at `main` `a896b3c`.
- **GUI tests:** 21/21 passed on that stack.
- **Integration smoke:** not run. No contract, fixture, or smoke step changed.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a896b3c`.

## Known limitations and follow-up work

- **Archi draws a font other than its default smaller than the browser does,** for example Arial at 11 points bold in the Appearance view. The cause lies in how Windows sizes fonts for Archi, and is left open.
- **Connection labels, curves, and line jumps:** workset 8.
