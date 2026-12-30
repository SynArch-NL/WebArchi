# Commit summary: the pictures of the figures can be read in the dark theme

Closes #655.

## Scope

In the touch shell, the pictures of the figures to choose from lay on the theme's background, and their names are black: in the dark theme a name that is not on the figure's own fill had a contrast of 1.2 to 1. Seen in a browser in the model's settings and in the `Style` of an element, and so were two comparable places: the image of an object in the touch shell's `Style`, and the icon of a specialization in the menus, the palette, and the add picker of both shells.

## Changes

- `apps/web/src/views/figurePreview.ts`: the picture of a figure holds its own white background. It is the one maker of these pictures, so the rule holds for both places of the touch shell and both of the classic shell.
- `apps/web/src/touch/Touch.module.css`: the image of an object lies on white, as on the canvas and in the classic shell. "No image" stays on the theme's background, in the theme's colour.
- `apps/web/src/styles.css`: the icon of a specialization gets the light backing that the icons of the classes have in the dark theme.
- `apps/web/test/pictureBackgrounds.test.tsx`: new; the contrast of each of these with what is behind it is at least 4.5 to 1, in both themes, with the application's own stylesheets in the document.
- `docs/testing.md` and the theme's row of `docs/touch-shell-plan.md`.

## Archi

`FigureImagePreviewFactory` gives its previews an opaque background too (`PreviewFigure`, since its commit `9826e95b7`). Deviation: in its dark theme Archi draws them on dark grey (`#2f2f2f`) with the names in `#666666`, a contrast of 2.3 to 1; here they are black on white in every theme, which the issue's 4.5 to 1 asks and which is how the canvas shows them.

## Looked at, and left as they are

The image gallery, the templates, the Specializations Manager's preview, the classic shell's figures and image preview, the Outline, the font's sample, and the editor of a label on the canvas have a light background of their own. The preview of a label expression and the drawn symbols of the tools take the theme's text colour.

## Validation

- Looked at in Chromium, on a page with the application's own components, before and after: light, dark, and dark with forced colours; the chosen and the other figure, and read only. With forced colours the browser replaces the backgrounds of a stylesheet, so the pictures of the figures can be read there in both shells only since they hold their own.
- Without the background in the picture, the dark cases of both touch places fail; without the rule of the image or of the icon, its own dark case fails.
- `pnpm check`: green (9,825 and 32 tests passed, 4 skipped).
- On a clean smoke stack with Trilibre `main` at `fd524bf`: the smoke suite, 174 of 174 steps, and the GUI specs `touch-shell-style`, `formatting`, `specializations`, and `images`, 25 tests passed. The rest of the GUI suite was not run; CI runs it.

## Known limitations

- With forced colours, the image of an object and the icons lie on the background that the browser forces. The repository has no rules for forced colours.
- The touch shell does not mark the chosen figure on the screen, only for assistive technology: its style looks for `aria-pressed`, and the choice has `aria-checked`. It did so before this change, and is not in the issue: #681.
