# Commit summary: fixes of the review of the pictures in the dark theme (#655)

Refs #655. The review of pull request #680, of [the pictures of the figures](commit-summary-655-figure-pictures-in-dark.md), had two findings, one at P2 and one at P3. Neither could be refuted.

- **The name of an image that cannot be shown was light text on white in the dark theme** (P3). The browser writes that name in the place of the image, in the colour of the theme's text, and the first commit had put white behind it in the touch shell's `Style`. The contrast was 1.2 to 1. The preview in the classic shell's Properties had the same on `main`. Both give the text black now (`Touch.module.css`, `PropertiesPanel.module.css`).
- **The touch shell does not show which of two figures is chosen** (P2). It is so on `main` and is another defect than that of #655, so it is an issue of its own: #681. The first commit summary, which names it as a known limitation, links it now.

The code scan of the pull request named a line of the test as well: the picture of a figure was read back from the page as a document. That is harmless in a test, but the scan fails on it. The test reads the tags of the picture as text now, and fails for the same changes as before.

## Archi

Nothing ported.

## Tests

`pictureBackgrounds.test.tsx` holds the name of an image too, and the preview of the classic shell beside that of the touch shell. Without the two colours, both fail in the dark theme.

## Validation

- `pnpm check`: 9,827 tests passed (4 skipped), and the 32 of the performance suite.
- After the last change, of the test only: its 14 tests, lint, format, and typecheck.
- The smoke suite and the GUI suite run in the pull request's CI. The first commit had them on a smoke stack with Trilibre `main` at `fd524bf`: 174 of 174 steps, and 25 tests of the GUI specs that it touches.

## Known limitations

Those of the first commit summary.
