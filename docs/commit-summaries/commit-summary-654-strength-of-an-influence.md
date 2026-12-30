# Commit summary: the label of an influence shows its strength (#654)

The label of an influence in a view shows the strength behind the name, as in Archi: `helps ++`, or `++` alone for an influence without a name. A label whose name is hidden shows none, and a text that holds the strength already, such as one that an expression gives with `${strength}`, does not get it twice.

## Changes

- `packages/notation`: `labelWithStrength` (`connection-labels.ts`) is the rule, and `buildScene` applies it to the text of a connection whose name shows. Every drawing of a view goes through it: both shells, their exports and thumbnails, and the image that the app-api renders.
- A line of a connection's label that begins with spaces is drawn behind them. An SVG text drops them, and Archi draws them: the label of an influence without a name is a space and the strength there. This also holds for such a line of a label expression.
- The app-api's read of a view gives the strength of each influence that the view shows, beside the access type and the direction that it gave already (`NotationFields`). It comes from what the read has, so the number of its Trilibre calls stays (ADR-0011). The contract gains one optional field, and the generated client with it.
- The preview of a label expression shows the strength too, as it says what the view will show (`labelPreview`). Archi has no such preview.
- The editor over the label begins with the name and stores the name, as before; a test holds it now.

A change of the strength shows in the open view without more: an edit of it, its Undo and Redo, and the event of someone else's change have the view read again already.

## The comparable places

Of Archi's connection figures only the one of the influence changes the text of its label. The access type shows as the arrow heads, and a specialisation's name only through an expression with `${specialization}`; WebArchi does the same. The names in the model tree and the exports to files are not in the issue.

## Archi sources

- `com.archimatetool.editor/…/diagram/figures/connections/InfluenceConnectionFigure.java`: `setText`.
- Read beside it: `AbstractDiagramConnectionFigure.setText`, `AbstractArchimateConnectionFigure`, `AccessConnectionFigure`, and `ui/textrender/RelationshipRenderer`.

No deviation.

## What the drawing is compared with

- The frozen drawings: `connections/relationships.svg` has the influence with a name and a strength, in the place of the one with a label, and one with a strength alone, as its last row. No other file changed.
- Archi's images: `kitchen-sink/id-view-relationships`, the one view with an influence that has a strength, went from 2,081 differing pixels to 2,071, and no pixel of the label differs. The other 37 views did not change.

## Tests

- `packages/notation/test/scene.test.ts`: a case each for a name, no name, no strength, a hidden name, a name that holds the strength, and an expression with and without it; `curves.test.ts`: the spaces in front of a line.
- `apps/web/test/influenceStrength.test.tsx`, in both shells: the label follows an edit in the details, its Undo and Redo, and someone else's change; the editor of the label begins with the name and stores it.
- `apps/app-api/test/view-image.test.ts`: the strength in the image and in the preview, as it is set and undone; `reader.test.ts` and the read smoke: the strength of every influence in the read of a view.

## Validation

- `pnpm check` passes: 9,827 unit and component tests (4 skipped) and the 32 of the performance suite.
- `pnpm compare:archi`: 38 views within their tolerance, one of them measured again as above.
- The smoke suite on a fresh smoke stack, with Trilibre at `fd524bf`: 174 of 174 steps. In the read smoke, every view of the demo model and of the kitchen sink reads as in its file, now with the strengths, within the bounds of its Trilibre calls.
- The GUI flows of `formatting`, `connections`, `live-updates`, and `touch-shell-edits`: 33 passed. The rest of the GUI suite was not run here: it runs in the pull request's CI.
- No GUI flow sets a strength. The component test does so in both shells, with a stand-in for the event stream.

## Known limitations

None.
