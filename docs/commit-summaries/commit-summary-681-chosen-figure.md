# Commit summary: the touch shell shows which figure is chosen (#681)

Closes #681.

## Scope

In the touch shell, both figures of an element class looked the same, whichever was chosen: in the model's settings ("Default figures") and in the style of an element. The style of a chosen segment in `Touch.module.css` looked for `aria-pressed`, and the figures are radio buttons with `aria-checked`. Only assistive technology was told.

## Changes

- `apps/web/src/touch/Touch.module.css`: a chosen segment has its border and its background also by `aria-checked`. The chosen figure has a border of 3 pixels where the other has one of 1, in the same space, so that it shows by more than its colour and nothing moves at a tap. It shows for a reader too, whose buttons are disabled.
- `apps/web/src/touch/StyleFields.tsx`: a comment said that the chosen figure is pressed.

## The other controls

Every control of both shells with `aria-checked`, `aria-pressed`, `aria-selected`, or `aria-current` was compared with its style. No other one looks for another attribute than it has. These have no style by the attribute, as something else shows it:

- the Preview button of a text in the classic Properties, whose own text changes;
- the checked item of a menu, which shows a mark;
- the chosen person of the access dialog and the marked row of the touch shell's Browse, which have a class of their own;
- the selected rows of the Properties tab and of the model tree, which have `data-selected`.

The classic shell's two places of the figures have a blue border around the chosen one, as in Archi, and none around the other. They are as they were.

## Archi

Nothing ported. Archi outlines the chosen figure in blue; the touch shell takes the accent colour of its theme, as its other segments do.

## Tests

`apps/web/test/pictureBackgrounds.test.tsx`, with the application's stylesheets and in both themes: the border of the chosen figure is at least 2 pixels thicker than that of the other, in the same space, and has a contrast of at least 3 to 1 with what is in it, in the touch shell's two places, also for a reader, and in the classic Figures tab. The cases of the touch shell fail without the change of the stylesheet. `docs/testing.md` names it.

## Validation

- `pnpm check`: 10,038 tests passed (4 skipped), and the 32 of the performance suite.
- Looked at in Chromium, with the two stylesheets and two pictures on a page of their own: in the light and the dark theme, with forced colours, and with disabled buttons.
- Not run here: the smoke suite and the GUI flows, which run in the pull request's CI. None of them looks at this style. So no Trilibre commit was used.

## Known limitations

None.
