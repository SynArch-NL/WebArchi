# Commit summary: fixes of the review of the strength of an influence (#654)

Refs #654. The review of pull request #682, of [the label of an influence](commit-summary-654-strength-of-an-influence.md), had four findings, all at P3. None could be refuted.

- **Only the spaces in front of a line were drawn as Archi draws them.** An SVG text also draws a run of spaces as one, so `Effect:  ++` was drawn narrower than its label was measured, and the strength stood left of its place. The first commit began such a text further to the right. Now the text itself keeps its spaces: the one that a line begins with and each of a run but the last are no-break spaces, which are as wide (`layoutConnectionLabel`). `svgMarkup` writes a no-break space as `&#160;`, so that it can be seen in an export and in the frozen drawings.
- **The notices did not name the source of the rule**, `InfluenceConnectionFigure.setText`. The row of `connection-labels.ts` does now.
- **No test held a line with more than one space in front.** `curves.test.ts` has one now, for each alignment, and one with a run within the line.
- **No test held the preview of an expression that gives nothing**, where the strength stands alone. `view-image.test.ts` has one now.

## What the drawing is compared with

- The frozen drawings: `connections/relationships.svg` changed in one text, the strength alone, which holds its space now and begins at the place of its label. No other file changed.
- Archi's images: no number of the 38 views changed; `kitchen-sink/id-view-relationships` stays at 2,071 differing pixels.

## Archi

Nothing more ported. No deviation.

## Validation

- `pnpm check`: 9,827 tests passed (4 skipped), and the 32 of the performance suite.
- `pnpm compare:archi`: 38 views, 0 failures.
- The smoke suite and the GUI suite run in the pull request's CI. The first commit had the smoke suite on a smoke stack with Trilibre `main` at `fd524bf`: 174 of 174 steps.

## Known limitations

A run of spaces within the text of a figure, not of a connection, is still drawn as one, as before.
