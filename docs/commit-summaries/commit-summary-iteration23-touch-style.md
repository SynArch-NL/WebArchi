# Commit summary: style, arrangement, and the clipboard in the touch shell (iteration 23, T7, workset 2)

## Scope

This is the second workset of #175 (T7). It builds on the shared logic of the first (`commit-summary-iteration23-style-logic.md`).

With it, the touch shell does the following, as the classic shell does (`docs/touch-shell-plan.md` §2.5 and §2.7):

- styles the selected components;
- copies a style to other components;
- arranges and orders objects;
- copies, cuts, and pastes them within a view and between views.

## Changes

- **Style** (`touch/StyleFields.tsx`, new). The details sheet gets two tabs for an editor, `Details` and `Style` (`DetailsSheet.tsx`). `Style` in the action bar and in the menus opens the sheet at its Style tab. The tab shows the shared controls (`views/styleControls.ts`), drawn for a finger, and applies each edit to every selected component:
  - Appearance:
    - the colours, each a swatch with "Default" and a section's own choices, such as "Derive from fill colour";
    - the gradient, the opacities, the line's width and style, and the borders;
    - the text's alignment and position, as buttons side by side;
    - the font, with the font dialog;
    - a connection's label and arrows.
  - Label: the label expression, with its preview. The folder's field of T5 now serves components too (`LabelExpression`).
  - Figure: the element's two figures, as their previews.
  - Image:
    - Show Icon, the image's source, and its position;
    - the image chosen from the gallery, with its preview;
    - an image object's own image.

  The same rule as the classic tabs decides which sections show (`styleSections`, which the classic `componentSections.tsx` now uses too).

  A legend's settings in the details sheet are drawn from the shared controls too (`ViewDetails.tsx`).
- **Copy Style and Paste Style** replace the Format Painter. They are in the menus of an object and of a connection:
  - Copy Style takes the selected component's style; the page's Format Painter keeps it.
  - Paste Style paints every selected component that takes part, as one "Paste Style".
- **Arrangement** (`views/arrangeEdits.ts`):
  - `Align…` is in the action bar and the menu of two or more objects, and opens the six alignments;
  - Match Width, Match Height, and Match Size are in that menu;
  - `Order…`, Default Size, and Reset Image Aspect Ratio (where it changes something) are in the menu of objects.
- **The empty canvas's menu**:
  - Paste and Paste Special… at its point;
  - `Connection Router…`, with Manual and Manhattan as radio items;
  - `Grid and Snapping…`, with Snap to Grid, Grid Visible, and Snap to Alignment Guides as check items, kept for the browser as the classic shell keeps them;
  - Copy As Image.

  A menu that an entry opens comes at the same point. `PointMenu` checks the chosen items of a menu of choices.
- **The clipboard** (`views/clipboardEdits.ts`):
  - Cut and Copy are in the menus of the selection;
  - Paste goes where the menu was asked, or where the view was pressed last;
  - Paste Special asks reference or duplicate, with the classic shell's question;
  - a failed copy says so in a notice;
  - one clipboard serves both shells and every tab, so a copy pastes into another view.
- **Select Objects of Same Type** is in the menu of the selection.
- **Readers** get these entries: Copy, Copy As Image, Select Objects of Same Type, and the grid's settings. A reader's selection of several objects now has a menu, with Copy.
- **Keys**, as in the classic shell:
  - Ctrl+C, Ctrl+X, Ctrl+V, and Ctrl+Shift+V;
  - Ctrl+Shift+C (Copy As Image);
  - Ctrl+/ (Default Size).
- **Texts:**
  - `touch.edit`: style, Paste Special, Copy As Image, Order, Align, grid, router, Copy Style, Paste Style;
  - `touch.style`;
  - `touch.details.several`.

  The other entries use the classic menu's texts (`views.menu`).
- **Tests:**
  - `apps/web/test/touchStyle.test.tsx` (new) covers:
    - the menus of an editor and of a reader;
    - the Style tab, with the opacity's step;
    - Copy Style and Paste Style;
    - Order and Align;
    - Copy and Paste;
    - the keys, with Ctrl+Shift+X and Ctrl+Alt+X cutting nothing;
    - the grid's settings.
  - `touchEdits.test.tsx` expects the menus' new entries. A reader's selection of several objects now has a bar and a menu with the reads.
  - `tests/gui/specs/touch-shell-style.spec.ts` (new) runs in the three touch projects.
  - `touch-shell-connect.spec.ts`: the flow takes the selection away before its double tap beside Customer File. The selected connection's action bar, wider with `Style`, now floats over that spot on a tablet and a PC.
- **Documents:**
  - `docs/touch-shell-plan.md` §2.5;
  - `docs/testing.md`, for the new flows.

## Deviations from Archi and the classic shell

- Copy Style and Paste Style replace the Format Painter's tool, as the plan has it. Paste Style paints every selected component in one command; the tool paints one per click.
- The Style tab shows the classic Appearance, Label, Figure, and Image tabs one below the other.
- A colour applies when the device's colour picker closes. "Default" is a button.

## Archi sources

Nothing is newly ported. The touch shell uses the shared code of the first workset, whose headers name Archi's sources.

## The agent's review before the pull request

The agent's own review ran at high effort on both worksets before they were committed. Each finding was first refuted where possible. These were fixed in this workset:

1. **Every render built the selection's menu three times.** It also looked at the siblings of every selected object, so a pan or a pinch with 500 objects selected did about a million steps per frame. The menu is now built only when it opens, and `⋯` shows for every selection, as its menu always holds Copy and Select Objects of Same Type.
2. **The Style tab read the selection again on every render** of the view, as during a pan. Its list of components is now kept while the selection and the scene stay.
3. **Ctrl+Shift+X and Ctrl+Alt+X (AltGr) cut the selection.** The classic shell takes neither. The keys now follow the classic shell's.
4. **A paste after its copy decided on the view as read when it was asked for.** A read that came in between was not seen. It now reads the latest, as the classic shell does.
5. **The opacity's field stepped by 1,** where the shared control steps by 5. `NumberInput` now takes the step.
6. **A colour's swatch kept a colour whose edit was refused.** It now shows the stored colour again after such an edit.

Refuted or kept:

- *Paste Style's history label differs from the Format Painter's.* Kept: the label names the action that the touch shell offers, and that shell has no Format Painter.
- *The commit summaries were missing.* This is one of them.

Found and left for the classic shell: its colour control keeps a refused colour too (`formatControls.tsx`). The first workset changes nothing in the classic shell, so that control stays as it was.

## Validation

- **`pnpm check`** passed: 3093 unit tests, with 1 skipped, in 266 files, and the performance tests.
- **The smoke stack**, built from this tree with HealthyData at `origin/main` `5e879b0`:
  - **The new touch flows** passed, 9 of 9, in the three touch projects. The first run found a race in the flow itself: it chose a colour again before the view showed the colour that Default left. The flow now waits for it.
  - **The integration smoke suite** passed 151 of 151 steps.
  - **The full GUI suite** had 166 passed, 4 skipped, and 2 failed. The two failures were the connect flow's double tap on a tablet and a PC, which landed on the wider action bar (see the tests above).
  - **After the connect flow's change**, the connect and style flows ran again: 15 of 15 passed in the three touch projects.

## Limitations and follow-up

- The plan's canvas menu names Zoom, which the touch shell does not have yet; zooming is by pinch, the wheel, and `⤢`.
- Dragging an element from the folder view onto the view, or generating a view for it, is #194.
