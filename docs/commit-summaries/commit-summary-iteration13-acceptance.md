# Commit summary: iteration 13, the acceptance

## Scope

Workset 11 of iteration 13 (formatting and presentation): the acceptance of the iteration. A reference model formatted through WebArchi's own operations, exported, and drawn by Archi 5.5, joins the pixel comparison beside the kitchen sink; the conflict of two browser sessions on one format; the mutation measurements at the end of the iteration. The comparison found one difference in the drawing of connection labels, which is fixed here.

## Main changes

- **The formatting model:**
  - `packages/notation/test/fixtures/formatting/formatting-base.archimate` (new, written by hand): four views without formats: Objects (sixteen element classes, three notes, two groups), Connections (relationships with labels, a junction, plain connections between notes), Labels, and Figures;
  - `tests/integration/make-formatting-model.mjs` (new, `pnpm make:formatting-model`): imports the base into the smoke stack, formats every view with one compound of the `setFormat` and `setLabelExpression` operations that the properties panel sends (fill colours, the four gradients, fill and line opacity, line colours, widths, and the four line styles, icon colour and visibility, fonts with their style and colour, text alignment and position, the three note borders and the group's rectangle, figures, label positions at the source and target, hidden names, the lines and arrows of plain connections, a junction's hidden arrowheads, and four label expressions), exports the model, and deletes it again;
  - `formatting.archimate` (new): the exported model, which Archi 5.5's command line drew into `tests/gui/fixtures/archi-5.5/formatting/` (four images); the README of the images says how;
  - `tests/gui/compare/archi-images.spec.ts`: the formatting model is the fourth reference model.
- **The label of a connection at its source or target** (`packages/notation/src/connection-labels.ts`, `placeConnectionLabel`) sits where Archi puts it, rebuilt from the behaviour of draw2d's `ConnectionEndpointLocator` (EPL-2.0) without its code: the side of the figure at that end where the line leaves it decides; from a left or right side the label sits 14 along the line, past the point of the line there, and 4 below it; from a top or bottom side the same with the axes swapped, 14 along and 4 to the right. It sat on the right-hand side of the line's direction before, which put it above a line that leaves to the left and left of a line that goes down. The scene keeps the bounds of a connection's end figures as it routes it (`SceneConnection.ends`), where the label finds its side; without them, the first segment's direction decides.
- **`tests/gui/specs/acceptance.spec.ts`:** two sessions format the same object: the second session's line width meets the first session's fill colour as a conflict, the view is read again with that colour, and the line width then goes through on the version read again.
- **`docs/testing.md`:** the formatting model in the comparison, and how to make it again.
- **Measurements:** `docs/measurements/iteration08-archi-images.md` (the comparison of 38 views) and `docs/measurements/iteration13-mutations.md` (the operations at the end of the iteration).
- **Tests:** `packages/notation/test/curves.test.ts`: a label at the target of a line from above, and the two labels of the formatting model as Archi 5.5 drew them, with a steep line from the side of a wide figure.

## Archi source files

`com.archimatetool.editor/src/com/archimatetool/editor/diagram/figures/connections/AbstractDiagramConnectionFigure.java` (`setLabelLocator`: `ConnectionEndpointLocator` at the source or target), with draw2d's locator rebuilt from its behaviour, checked against Archi 5.5's image of the Connections view of the formatting model. Archi 5.5's command line (`com.archimatetool.commandline.app`, `--html.createReport`) drew the reference images.

## Deviations from Archi

- **The formatting model has no label offset and no legend:** Archi 5.5, which draws the reference images, has neither; the unit tests check both against the source of Archi 5.10 (`archi-master/`). A first version of the model had a label offset, which Archi 5.5 drew in the middle.

## Validation

- **Pixel comparison** (`pnpm compare:archi`, on the smoke stack rebuilt with this workset): all 38 views within the tolerance, median 3.80%, largest 12.63% (the sketch view, outside it). The formatting model: Objects 4.36%, Labels 5.20%, Figures 6.09%, Connections 7.97% (8.62% before the fix of the end labels). The Appearance view of the kitchen sink went from 6.20% to 8.66% with workset 9: its legend, an empty note in Archi 5.5's image, is drawn with its entries. The other 33 views of the earlier models are unchanged to the hundredth.
- **GUI:** on that stack, `formatting.spec.ts`, `connections.spec.ts`, and `acceptance.spec.ts` passed (25 flows), the new conflict included.
- **Mutations:** every operation of the iteration within the budget on Archisurance and on the large model; the duplicate of a view and the restore of the large delete above it, as before (accepted by the user on 2026-10-12).
- **`pnpm check`:** passed in full: the generators, typecheck, lint, format, dependency rules, `pnpm test` (1680 tests in 140 files), and `pnpm test:performance` (6 tests).
- **Smoke tests:** not affected: no contract changes; the app-api is unchanged since workset 9.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- An image of legends from Archi 5.10 is still welcome, to compare the drawing of legends and label offsets (`docs/todo.md`, "Waiting for the user").
