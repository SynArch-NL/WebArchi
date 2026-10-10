# Commit summary: iteration 6, refinement

## Scope

Workset 1 of iteration 6 (diagram engine spike and notation foundation, decision C), on the branch `iteration06` from `main` at `28338b2`, which the user asked for on 2026-10-10. The iteration is refined into nine worksets. Documentation only.

## Sources studied

- `docs/development-plan.md` (iterations 6 and 7), `docs/technology-choices.md` §3 (diagram engine) and §4 (frontend), `docs/archi-analysis.md` §4.3 (geometry), §4.13 (figures and routing), and §9 (licences), and the development agreements §11 (GUI slices) and §12-C.
- **Archi sources:**
  - `editor/model/DiagramModelUtils` (`getAbsoluteBounds`, `getAbsoluteBendpointPositions`, `createBendPointFromAbsolutePosition`) and its tests in `DiagramModelUtilsTests`;
  - `diagram/editparts/OrthogonalAnchor` and `LineConnectionAnchor`;
  - the figure delegates in `diagram/figures/` (rectangle, rounded rectangle, process, service, and others), `diagram/figures/diagram/GroupFigure` and `NoteFigure`, and `diagram/figures/elements/JunctionFigure`;
  - `diagram/actions/ExportAsImageAction` and the plug-in `com.archimatetool.export.svg`, for the reference exports.
- The views of Archisurance, profiled for objects, nesting, connections, bendpoints, and figures.
- The web app (`apps/web`), which is still a shell with a health check.

## Findings

- **What may be ported and what must be rebuilt:**
  - Archi's geometry is MIT: the bendpoint formula with Java's integer arithmetic, both anchors, and the figure delegates.
  - draw2d is EPL-2.0: the chopbox anchor, `RelativeBendpoint`, and the routers are rebuilt from their behaviour, without copying code.
- **Reference exports:** Archi exports an opened view as SVG (*File > Export > View As Image…*, format *SVG Image*). Three such exports would show whether draw2d draws exactly as `DiagramModelUtils` computes. Archi's own tests hold no such exports, so the user is asked for them. They do not block the spike, which checks against the model.
- **The three views of the spike:**
  - Layered View (37 objects nested 3 deep, groups, processes, services);
  - Business Function View (18 bendpoints);
  - Actor Cooperation view (nesting and 13 bendpoints).

  Archisurance has no junctions, notes, or relationships to relationships; the kitchen sink and the second interaction cover those.
- **The source of a view:** `GET /api/models/:modelId/views/:viewId` of iteration 5 gives a whole view in one response. An engine-neutral scene between that response and the prototypes lets both engines render the same geometry and be checked by the same 1 px criterion.
- **Where the prototypes live:**
  - the own engine in a package of its own, which stays if it is chosen;
  - JointJS core in a spike page of the web app, which goes if it is not.

  The interactions change a local copy only; storing them belongs to the editing iterations.

## Worksets

1. this refinement;
2. the geometry of `packages/notation`;
3. the figures of `packages/notation`;
4. the view scene with the 1 px check;
5. prototype A, the own SVG engine;
6. prototype B, JointJS core;
7. the spike page on the preview;
8. the measurements and ADR-0012 for decision C;
9. the close.

## Main changes

- `docs/todo.md`:
  - iteration 6 with its worksets and its three views;
  - the request for reference exports, and decision C, under "Waiting for the user";
  - the next step;
  - iteration 5 condensed to its pull request.
- `docs/development-plan.md`: the refinement of iteration 6.

## Validation

- `pnpm format:check` and `git diff --check`: passed. Documentation only, so no tests were run.
- **Smoke tests:** not affected. **Preview:** no update needed.
