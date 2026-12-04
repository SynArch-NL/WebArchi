# 0012. The diagram engine: an own SVG engine on the notation package

- Status: Accepted
- Date: 2026-10-10 (proposed and accepted by the user)
- Decides: decision C, the diagram engine ([development-plan.md](../development-plan.md), iteration 6; [technology-choices.md](../technology-choices.md) §3)
- Builds on: [ADR-0008](0008-diagram-storage.md) (diagrams as triples), [ADR-0011](0011-read-models-over-healthydata.md) (the view read model)

## Context

WebArchi draws and edits ArchiMate views in the browser as Archi does. The decision is which engine draws them and takes the gestures.

What applies:

- **The model leads.** A view is Archi's model: bounds relative to the parent, and bendpoints relative to the centres of source and target. It is stored as triples (ADR-0008) and read whole through `GET /api/models/:modelId/views/:viewId` (ADR-0011).
- **The geometry is Archi's.**
  - Ported from Archi (MIT): `DiagramModelUtils`, `OrthogonalAnchor`, `LineConnectionAnchor`, and the figures.
  - Rebuilt from its behaviour, without its code: what draw2d (EPL-2.0) adds.

  The acceptance of iteration 6: the chosen engine draws the three views of the spike within 1 px of the model.
- **The notation needs relationships to relationships, junctions, nesting, and bendpoints.** Technology choices §3 ruled out React Flow (no relationships to relationships), GLSP (architecture), and yFiles and GoJS (paid). That left two candidates for a spike: an own SVG engine and JointJS core.
- **The spike of iteration 6** built both on the same engine-neutral base, `packages/notation`:
  - the geometry and anchors of Archi;
  - the figures;
  - the scene of a view: absolute bounds, figures, and routes, checked against the model within 1 px.

  Each prototype renders the three views of Archisurance and implements the two interactions on a local copy: moving a nested element with its connections, and drawing a relationship to a relationship within the relationship rules. The measurements are in [measurements/iteration06-engines.md](../measurements/iteration06-engines.md).

## Options

**A. An own SVG engine** (`packages/diagram`, 561 lines) on the notation package. It draws the scene into SVG and changes the DOM as little as possible when the scene changes. Its gestures are pure transitions over the scene, its pan and zoom come from `d3-zoom`, and it keeps no model of its own.

**B. JointJS core** (`@joint/core` 4.3.3, MPL-2.0; 439 lines of prototype). JointJS provides:

- rendering;
- element dragging with embedding;
- links bound to elements and to links;
- the connection gesture.

It keeps its own graph, which the prototype synchronises with the scene in both directions. Archi's geometry enters through anchor functions that answer the routes of the scene.

## Comparison

| Criterion | A: own engine | B: JointJS core |
| --- | --- | --- |
| Fidelity (largest deviation from the model) | 0 px on all three views and on 500 objects after dragging | 0 px, the same, because it draws the scene's routes |
| First render, 500 objects | 25 ms | 117 ms |
| Dragging a group with 24 nested elements (work per step, median) | 5.5 ms, 60 frames per second | 8.8 ms, 60 frames per second |
| Who owns the model | the WebArchi scene, one model | JointJS's graph and the scene, kept in step |
| What is missing for an editor | everything beyond the spike: selection, snapping, undo, keyboard, and accessibility | the same in JointJS core; pan, zoom, selection, snap lines, and undo are in the commercial JointJS+; no relationship from a relationship |
| Size in the production build | 196 kB with the notation and the core (37 kB gzip) | 428 kB more (129 kB gzip) |
| Licence | own code, with Archi's MIT notice for the ports; `d3` helpers under ISC and BSD-3-Clause | MPL-2.0: changes to JointJS files must be published under the MPL; the editor features are commercial |
| Tests | gestures, viewport, and DOM tested without a browser (happy-dom) | the integration is tested only in a browser |

## Decision

**Option A: WebArchi draws its views with its own SVG engine, `packages/diagram`, on the notation package.**

- **The notation package** is the single source of Archi's geometry and drawing. The engine only places the notation's drawings, updates them, and turns gestures into changes of the scene. It stays framework-independent: plain TypeScript, without React.
- **The editing features** follow in the editing iterations, each with its own tests in the engine: selection, marquee, snapping, keyboard, accessibility, and undo through the command stack of technology choices §4. When hit testing over large views needs it, `rbush` (MIT) is the spatial index that technology choices §3 already names.
- **JointJS is not used.** The JointJS prototype and the dependency on `@joint/core` leave the web app at the start of iteration 7. The spike page stays as a tool for comparing the drawing with the scene until the workbench of iteration 7 shows views.

The reasons, from the spike:

- **Equal fidelity, by construction.** Both engines draw the geometry of the notation exactly. JointJS adds nothing to fidelity, since its own anchors and routers cannot be Archi's and are bypassed.
- **One model instead of two.** In B, most of the code and every subtle behaviour came from keeping JointJS's graph and the scene in step. That is the risk that technology choices §3 foresaw.
- **Somewhat faster.** With 500 objects the own engine renders about 4.6 times faster and does less work per step when dragging a group; both keep the display rate. Speed alone would not rule out JointJS for views of this size. The first measurements suggested more, but they included a slow lookup in the JointJS prototype that the review of the pull request found.
- **No dependency on a commercial edition.** The editor features that JointJS core lacks are in JointJS+, and WebArchi would build them for either engine.
- **Testable without a browser,** with regression tests for the bugs the spike found.

## Consequences

- WebArchi builds and maintains the engine itself. Its effort was estimated high in technology choices §3. The spike puts it at a few hundred lines for drawing, updating, gestures, and viewport, on top of the notation package that both options need.
- Every later feature of view editing is built in `packages/diagram` against the scene of the notation, with pure transitions where possible and DOM tests for the binding.
- `@joint/core` and the spike's `2f0fbfa:apps/web/src/spike/jointjs.ts` are removed at the start of iteration 7, with a commit summary.
- **Open, and not part of this decision:** the comparison with Archi's own pixels. Archi's SVG exports of the three views, which the user may still provide, show where draw2d rounds differently from `DiagramModelUtils` (archi-analysis §4.3). The figures, the label metrics, and the Manhattan router are completed in iteration 8.
