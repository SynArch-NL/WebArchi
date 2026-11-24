# Commit summary: the views' logic shared by both shells (iteration 23, T6, workset 1)

## Scope

The first workset of #174 (T6), on the branch `feat/174-touch-shell-views` from `main` at `c1489b8` (the merge of #189). From T6 on, the touch shell creates and manages views and edits their properties and own objects (`docs/touch-shell-plan.md` §2.2 and §2.7). Part of that logic lived in the classic shell. As for T5's shared code (`commit-summary-iteration23-model-edits.md`), this workset moves it to shared modules without a change of behaviour. The touch shell follows in the next workset of the same pull request.

## Changes

- **`apps/web/src/views/exportView.ts`** (from `workbench/views/`): Export View As Image as SVG, or as PNG at 100% or 200%, and Copy As Image, unchanged; both shells export with it (ADR-0020). `ExportMenu.tsx` stays in the classic shell. `THIRD_PARTY_NOTICES.md` names the new path.
- **`apps/web/src/views/componentEdits.ts`** (new), moved unchanged from the classic properties panel:
  - from `formatSections.tsx`: the types `FormattedComponent` and `FormatSelection`, and the hooks `useFormatEdit` and `useFormatDraft`, which a legend's settings use too;
  - from `componentSections.tsx`: `findComponent`, `formatSelection`, and `componentTextEdit` (the rename, documentation, or content of a component without a concept), now exported.
- **`apps/web/src/model/propertyEdits.ts`**: the builders `viewpointEdit` (ViewpointSection) and `connectionRouterEdit` (DiagramModelConnectionSection), with `CONNECTION_ROUTERS`; the classic `ViewpointField` and `ConnectionRouterField` use them.
- The classic files and tests import from the new places: `PropertiesPanel.tsx`, `componentSections.tsx`, `formatSections.tsx`, `figureImageSections.tsx`, `legendSection.tsx`, `labelSection.tsx`, `ViewEditor.tsx`, `ExportMenu.tsx`, `templates/thumbnails.ts`, `views.test.tsx`, and `copyImage.test.ts`.

## Behaviour

The moved code is byte for byte the same, with its comments, but for `componentTextEdit`'s export; the two builders make the operations that the fields made. Nothing can be observed in the classic shell.

## Archi sources

Nothing is newly ported. The moved code keeps its references to Archi's property sections and its export: AbstractECorePropertySection, GroupSection, DiagramConnectionNameDocumentationSection, TextContentSection, DiagramModelImageSection, LegendSection, ViewpointSection, DiagramModelConnectionSection (`archi-master/com.archimatetool.editor/src/com/archimatetool/editor/propertysections/`), and DiagramUtils with the SVG export (`archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/util/DiagramUtils.java`, `archi-master/com.archimatetool.export.svg/`).

## Validation

- `pnpm check` on this workset alone: green (262 test files, 3,060 tests passed and 1 skipped; the 20 performance tests).
- The smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`): `pnpm smoke:integration` 151 of 151 steps, and `pnpm test:gui` 150 passed and 4 skipped (the switch between the shells and the mouse in the touch shell run on the PC only), the classic shell's properties, legends, export, and Copy As Image unchanged. They ran on this workset without the touch shell's work of the next.

## Limitations and follow-up

- The touch shell's views on this code: the next workset of #174.
- The classic view editor's Router menu makes its own operation; it can use `connectionRouterEdit` later.
