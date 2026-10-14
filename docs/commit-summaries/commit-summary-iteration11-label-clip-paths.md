# Commit summary: iteration 11, the clip paths of connection labels

## Scope

A defect that the user found on the preview, fixed on the branch `iteration11` at the user's request: while a figure was dragged, some connections were drawn in part or not at all. Only connections with a label were affected, such as "money" from Financial Handling to Asset Management in the Business Function View of Archisurance.

## Cause

A connection label cuts a hole in its line with an SVG clip path whose geometry follows the route of the connection (`drawSceneConnection` in `packages/notation/src/draw.ts`). Its ID was the connection's ID with a fixed prefix, `webarchi-label-<id>`. The Outline panel draws the same scene in the same document with the same IDs, and comes first in it, so the `url(#...)` of every labelled line in the view resolved to the outline's clip path. As long as both show the same scene the clip paths are equal and nothing shows. During a drag, a resize, or a move by the arrow keys the view draws the line along its new route while the outline keeps the old scene until the edit is saved and the view read again, so the part of the line outside the old route's box was clipped away. In the Business Function View, the 12 labelled connections of 19 all resolved to the outline's copy.

Other paths checked: the gradients of figures have IDs too (`gradientOf`), but they are named by their direction and colour and fill the box of the shape they are used on, so two definitions with one ID are equal and can be shared; exported images are standalone documents.

## Fix

- **`packages/notation/src/draw.ts`:** `drawSceneConnection` and `drawScene` take a prefix for the IDs of their clip paths; `DEFAULT_ID_PREFIX` (`webarchi-`) keeps the IDs of exported images as they were, so the exports and the golden images do not change.
- **`packages/diagram/src/dom.ts`:** every mounted diagram draws with a prefix of its own (`webarchi-d<n>-`).
- **`apps/web/src/workbench/views/OutlinePanel.tsx`:** the outline draws with a prefix of its own (`webarchi-outline-<id>-`).

## Tests

- `packages/notation/test/curves.test.ts`: a connection and a scene drawn with a prefix name their clip paths with it; without one, an exported scene keeps `webarchi-label-<id>`.
- `packages/diagram/test/dom.test.ts`: two diagrams of a scene with a labelled connection in one document have clip paths with different IDs, and every reference of each resolves within its own SVG. Without the fix it fails on the shared `webarchi-label-c1`.
- `apps/web/test/views.test.tsx`: with a named relationship in the Layered View, the view and the outline share no clip path ID, and every line of the view refers to a clip path of the view. Without the fix it fails on the shared `webarchi-label-4140`.
- `tests/gui/specs/diagram-editing.spec.ts`: on an imported copy of Archisurance, every clip path reference of the Business Function View resolves within the view before and halfway through a drag of Financial Handling, with the outline shown; the move is undone.

## Validation

- **`pnpm check`:** passed: generation, typecheck, lint, formatting, architecture, 1373 unit tests in 116 files, and the 6 performance budgets. The regressions of the engine and the web app fail without the fix (checked by running them on the code before it).
- **GUI tests:** `diagram-editing.spec.ts` (9 of 9, the new flow included) and `views.spec.ts` (9 of 9) on the smoke stack rebuilt with the fix (`pnpm stack:test:up`), with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`).
- **Visual check:** on the preview, the Business Function View before and halfway through a drag of Financial Handling (the save intercepted, the data unchanged): before the fix the "money" connection shrank to a stub by Asset Management, after it the line runs whole. The 24 clip paths of the view and the outline have 24 distinct IDs, and none of the view's lines refers to the outline.
- **Integration smoke:** not run again: no app-api, contract, fixture, or semantic change.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- None.
