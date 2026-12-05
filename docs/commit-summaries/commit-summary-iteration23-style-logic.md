# Commit summary: the style, arrangement, and clipboard of views shared by both shells (iteration 23, T7, workset 1)

## Scope

This is the first workset of #175 (T7), on the branch `feat/175-touch-shell-style` from `main` at `04ce437`, the merge of #193.

From T7 on, the touch shell does the following, as the classic shell does (`docs/touch-shell-plan.md` §2.5 and §2.7):

- styles the selected components;
- copies and pastes a style;
- arranges and orders objects;
- copies, cuts, and pastes them.

That logic lived in the classic shell's view editor and properties panel. As in T5 and T6, this workset moves it to shared modules without a change of behaviour. The touch shell follows in the next workset of the same pull request.

## Changes

- **`apps/web/src/views/arrangeEdits.ts`** (new). It holds the following, from `ViewEditor.tsx`:
  - Order ▸;
  - Align, Match Width, Match Height, and Match Size;
  - Default Size and Reset Image Aspect Ratio;
  - the view's Connection Router;
  - `storedBoundsOf`.

  Each acts on the engine's selection and runs in turn with the view's edits.
- **`apps/web/src/views/clipboardEdits.ts`** (new). It holds Copy, Cut, Paste, and Paste Special from `ViewEditor.tsx`. Each shell brings the point pressed and the place where a failed copy is told.
- **Moved unchanged into `apps/web/src/views/`:**
  - `clipboard.ts`, the browser's one clipboard of copied components, from `workbench/`;
  - `pasteSpecial.ts` and `formatPainter.ts`, from `workbench/views/`.

  The Format Painter's module gets what the editor's paint did: `paintableComponent` (a component that takes part) and `paintOperation` (its `setFormat`).
- **`apps/web/src/views/styleControls.ts`** (new). It holds the controls of the classic properties panel's formatting sections, as descriptions that each shell draws with its own controls:
  - which control shows for the selection, in which order;
  - its value and choices;
  - the edit it makes.

  It covers the following:
  - Appearance (`useAppearanceStyle`, with the font dialog's state);
  - Figure (`useFigureStyle`);
  - Image and an image object's image (`useImageStyle`, `useImageObjectStyle`, `useImageEdit`, which now takes the model);
  - Legend (`useLegendStyle`);
  - the label expression's edit (`labelExpressionEdit`);
  - `everyHas` and `fontText`.

  The code is the sections' own, moved.
- **`apps/web/src/views/figurePreview.ts`** (new): the figures' previews, from `figureImageSections.tsx`.
- **The classic shell draws the shared controls:**
  - `formatSections.tsx` (Appearance), `figureImageSections.tsx` (Figure, Image), `legendSection.tsx`, `labelSection.tsx`, and `componentSections.tsx` (an image object's Main tab) use the shared hooks;
  - `formatControls.tsx` gets `FormatControlView`, which draws a description with the panel's colour, choice, toggle, spinner, check, and font controls.

  `ViewEditor.tsx` calls the shared edits, and `Palette.tsx`, `tree/move.tsx`, and `AppearanceDefaultsTabs.tsx` import from the new places. So do the tests (`clipboard.test.ts`, `formatPainter.test.tsx`, `views.test.tsx`).
- **`THIRD_PARTY_NOTICES.md`** names `views/styleControls.ts` beside the properties panel.

## Behaviour

Nothing can be observed in the classic shell.

The moved functions are the editor's and the sections' code, with these changes:

- They read the engine, the view, and the edits through their inputs.
- Each Appearance control is a description that the same classic control draws, with the same label, value, choices, and edit.
- A plain connection's line style is three descriptions, as it was three controls.

## Archi sources

Nothing is newly ported. The moved code keeps its references to Archi's sources:

- in `archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/actions/`: ObjectPositionAction, DefaultEditPartSizeAction, ResetAspectRatioAction, ConnectionRouterAction, CopyAction, CutAction, PasteAction, PasteSpecialAction, and CopySnapshot;
- GEF's AlignmentAction and MatchSizeAction, whose behaviour only is rebuilt;
- `diagram/tools/FormatPainterInfo.java` and `FormatPainterTool.java`;
- `ui/FigureImagePreviewFactory.java`;
- the property sections of `propertysections/`: FillColorSection to JunctionConnectionArrowsSection, DiagramFigureTypeSection, IconSection, IconVisibleSection, ImageSourceSection, DiagramModelImageSection, LegendSection, and LabelRendererSection.

## Validation

The workset was validated alone, before the touch shell's workset was in the tree:

- **`pnpm check`** passed:
  - the generated files, the types, lint, formatting, and the dependency rules;
  - 3085 unit tests, with 1 skipped, in 265 files;
  - the performance tests.

  The moved code's tests pass from their new places (`clipboard.test.ts`, `formatPainter.test.tsx`, `views.test.tsx`). So do the tests of the Appearance, Figure, Image, Legend, and Label tabs (`appearance.test.tsx`, `figureImage.test.tsx`, `legend.test.tsx`, `label.test.tsx`).
- **The smoke stack** was built from this tree, with HealthyData at `origin/main` `5e879b0`:
  - the integration smoke suite: 151 of 151 steps;
  - the full GUI suite: 159 passed and 4 skipped, in the classic shell's project and the three touch projects.

## Limitations and follow-up

- The touch shell on this code is the next workset of #175.
