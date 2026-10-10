# Commit summary: iteration 6, notation figures

## Scope

Workset 3 of iteration 6, on the branch `iteration06`: the figures of `packages/notation`. Diagram objects and connections become drawing primitives in an engine-neutral description of SVG, with Archi's default colours, sizes, fonts, and label places. Both prototypes of the spike render these primitives.

The figures cover what the three views of the spike use, plus the figures that the workset names (group, note, junction). All 61 element types follow in iteration 8; until then the others are drawn as a rectangle and marked `placeholder`.

## Archi sources

**Ported (MIT),** in `com.archimatetool.editor/…/diagram/figures/` unless said otherwise:

- `AbstractDiagramModelObjectFigure`: `applyLineWidthOffset`, `getFillColor`, `getLineColor` (derived from the fill colour by default);
- `AbstractTextControlContainerFigure`: `calculateTextControlBounds` and the text margins;
- `RectangleFigureDelegate`, `RoundedRectangleFigureDelegate` (arc 20 by 20);
- `elements/ProcessFigureDelegate`, `elements/ServiceFigureDelegate`, and `elements/BoxFigureDelegate` (node);
- `elements/DeviceFigure`, `elements/ApplicationComponentFigure` (figure type 1), and `elements/JunctionFigure`;
- `diagram/GroupFigure` (tab and border) and `diagram/NoteFigure` (dog-ear, rectangle, none);
- `elements/*Figure`: which delegate figure type 0 uses, per element type;
- the icons of figure type 0 (`drawIcon`, `getIconOrigin`, `getIconOffset`) of `ProcessFigure`, `ServiceFigure`, `FunctionFigure`, `BusinessActorFigure`, `BusinessRoleFigure`, `CollaborationFigure`, `InterfaceFigure`, `SystemSoftwareFigure`, `NodeFigure`, `DeviceFigure`, and `ApplicationComponentFigure`;
- `connections/*ConnectionFigure`: the decoration at each end per relationship type, the templates and scales, the dashes and fills, the access types, the directed association, and `AbstractArchimateConnectionFigure.usePlainJunctionDecoration`;
- `TextPositionDelegate`: text position and alignment;
- `ui/ColorFactory`: `getDarkerColor`, `getDerivedLineColor`, `convertRGBToString`;
- `ui/FontFactory.getDefaultViewOSFontData`: Segoe UI 9 on Windows;
- `ui/factory/**/*UIProvider`: the default colours and sizes.

**Rebuilt from their behaviour, without the code of Eclipse draw2d (EPL-2.0):**

- the polyline and polygon decorations (a triangle at scale 7 by 3, turned along the last segment);
- the word wrapping of a text flow.

`THIRD_PARTY_NOTICES.md` lists the ported files.

## Main changes

- **`packages/notation`:**
  - `src/svg.ts`: `SvgElement`, an engine-neutral description of SVG elements, with `svgMarkup` for tests and exports;
  - `src/colours.ts`:
    - the default fill colour per element type and diagram object, and the default line colours;
    - the darker and the derived line colour, computed in single precision as Java does;
  - `src/text.ts`:
    - Archi's font strings and the default font;
    - `TextMeasure`, which the engine provides;
    - word wrapping, the place of label lines (`layoutLabel`), and their SVG (`drawLabel`);
  - `src/icons.ts`: the icons of figure type 0 for eleven element types (all three layers where the figure class is shared);
  - `src/figures.ts`:
    - `resolveStyle`: Archi's defaults and features (`deriveElementLineColor`, `lineAlpha`, `lineStyle`, `iconVisible`, `iconColor`);
    - `defaultSize`;
    - `drawFigure`: figure types 0 and 1, groups, notes, and junctions, each with its shapes, its anchor (the orthogonal anchor with its corner, or the ellipse), its label box, and its fidelity;
  - `src/connections.ts`:
    - `connectionStyle`: the dashes and decorations per relationship type;
    - `decorationPoints` and `drawConnection`.
- **Tests:** `test/colours.test.ts`, `test/text.test.ts`, `test/figures.test.ts`, `test/connections.test.ts`; 57 tests in the package.
- `THIRD_PARTY_NOTICES.md`: rows for the five new source files.
- `docs/todo.md`: workset 3 done, and the next step.

## Choices and deviations from Archi

- **SVG instead of SWT.**
  - SWT draws a line of one pixel on the pixel at its coordinate; SVG draws it on the edge between two pixels. Outlines therefore lie half the line width inside the bounds, and icons and connections are moved half a pixel. That covers the same pixels as Archi.
  - The integer arithmetic of each figure is kept, for example the fifth of the height of a process.
- **Single precision where Java uses it.** Java multiplies an `int` by a `float` in single precision; the colours use `Math.fround` for this. 210 × 0.9f is 189 in single precision but 188.99999 in double precision, so the darker colour of a group is `#bdc1c1`, as in Archi. The test documents it.
- **Text is measured by the engine.** The notation holds no font metrics. The browser measures with its own fonts, so labels may wrap differently from Archi, and the group tab, which is as wide as its name, may differ by a few pixels.
  - Archi's font leading, at least 3, is taken as 3.
  - The baseline is at the ascent the engine gives, otherwise at 0.8 of the line.
- **Arcs of icons:** drawn without the line that SWT may add from the current point to the start of an arc.
- **Not yet:**
  - gradients;
  - images and the icon position;
  - the figure type 1 shapes of the other element types;
  - the label of a connection;
  - the line style of figures other than through `lineStyle`, such as the dashed grouping.

  These belong to iteration 8, complete view rendering.

## Validation

- `pnpm check` passed with 735 tests: generate check, typecheck, lint, format, dependency rules (194 modules), tests, and performance. The first run failed on lint (an `endsWith`, a redundant union, and non-null assertions in tests), fixed before the commit.
- **Visual check:** a gallery of all figures and relationship types, rendered by headless Chromium from the SVG of the notation (a scratch script, not committed). It showed one error, now fixed: the open arrow drew a bar instead of a V, because a polyline decoration runs from barb to tip to barb.
- **Smoke tests:** not affected. The app-api and the web app do not use `packages/notation` yet.
- **Preview:** no update needed.
- **HealthyData:** `main` `a896b3c`, not used by this workset.

## Known limitations and follow-up work

- Only the figures of the three views and of groups, notes, and junctions are drawn as Archi draws them. The view scene (workset 4) counts the placeholders, so the spike shows how far the notation reaches.
- Icons are checked by eye, not against Archi's pixels; the reference exports, if the user provides them, will show the differences.
