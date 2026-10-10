# Commit summary: iteration 6, prototype B, JointJS core

## Scope

Workset 6 of iteration 6, on the branch `iteration06`: prototype B of the spike, JointJS core (`@joint/core` 4.3.3, MPL-2.0), in a second pane of the spike page beside prototype A. It renders the same scene and offers the same two interactions, on the same local copy of the view:

- moving a nested element with its connections;
- drawing a relationship to a relationship within the relationship rules.

A change in one pane appears in the other.

The prototype lives in the web app, `apps/web/src/spike/jointjs.ts`, so that it goes if decision C does not choose it (development plan, refinement of iteration 6).

## Archi sources

None are ported. The prototype uses the notation's ports (orthogonal anchor, line anchor, bendpoint formula, figures) through the scene.

## How JointJS is used

- **JointJS does:**
  - rendering, asynchronously;
  - element dragging, with embedding, so nested elements move with their parent;
  - links bound to elements and to links (link-to-link);
  - the connection gesture from a magnet, with `validateConnection` on the core's relationship rules;
  - the paper transform.
- **The notation keeps Archi's geometry.** JointJS's anchors are anchor functions that answer the route of the scene, so links lie on Archi's orthogonal anchor and bendpoint formula. While a link is being drawn, before the scene knows it, they apply the same anchors towards the pointer.
- **Two models, kept in step:**
  - JointJS keeps its own graph. A drag in JointJS moves the scene (`moveObject`), and the scene gives the links their vertices.
  - A connection drawn in JointJS joins the scene (`addConnection`).
  - A change from the other pane moves elements and adds links.

  This two-way synchronisation is what technology choices §3 names as the largest risk of a library with its own graph model. The spike shows its cost in code and in the points below.
- **What had to be built around JointJS core:**
  - pan and zoom: JointJS core has no gesture for either; JointJS+ has;
  - the markers of the relationship types, from the notation's decorations;
  - the drawing of each element as its markup (`drawObject`), inside a group that is the magnet.

## Found while testing in the browser

- **Magnets inside a cell only.** JointJS finds magnets only *inside* a cell, through event delegation on `[magnet]`; a magnet on the root of the cell does nothing. The drawing therefore sits in a `body` group that is the magnet.
- **`validateConnection` and link-to-link.** The default `validateConnection` accepts only elements as targets; link-to-link needs one's own.
- **The types of `getCell` and `findView`** say that they always find a cell or view; at runtime they return `undefined`. The prototype widens both.
- **Asynchronous rendering waits for animation frames.** A browser that does not paint the page (a hidden or background tab) shows JointJS's old drawing until frames resume, while the own engine draws synchronously. The first render time of JointJS in such a tab is therefore meaningless; workset 8 measures in headless Chromium, where frames run.

## Main changes

- `apps/web/src/spike/jointjs.ts` (new): prototype B.
- `apps/web/src/spike/main.ts`:
  - the second pane;
  - prototype B is loaded as a chunk of its own, so that the build shows the size of each engine.
- `apps/web/package.json`: `@joint/core` ^4.3.3 (MPL-2.0, no dependencies), only in the web app.
- `docs/todo.md`: workset 6 done, and the next step.

## Validation

- **In a real browser** (the built-in browser on `pnpm dev`, against the smoke stack's HealthyData), on the three views of the spike:
  - **Same geometry:** every link of prototype B lies on exactly the points of prototype A, and every element at the same position. That held for the Layered View (28 connections), the Business Function View (19, with bendpoints), and the Actor Cooperation View (26).
  - **Drag in B:** dragging the nested "Accept" in prototype B moved it in A to the same place, and all routes stayed equal.
  - **Draw in B:** drawing from "Premium Payment Service" to the triggering relationship between "Valuate" and "Pay" in prototype B gave a link-to-link in JointJS and the same connection in A.
  - **Draw and drag in A:** drawing in A and then moving "Valuate" in A appeared in B. Thirty connections, all equal.
  - No errors in the console.
- **Sizes of the production build:**
  - the spike page with the own engine, the notation, and the core: 196 kB (37 kB gzip);
  - the JointJS prototype: 428 kB (129 kB gzip).
- **Lines of code:**
  - prototype B: 439;
  - prototype A: 561 (`packages/diagram/src`), with pan and zoom and its own DOM update;
  - both on the 2,600 lines of the shared notation.
- `pnpm check` passed with 778 tests: generate check, typecheck, lint, format, dependency rules (206 modules), tests, and performance.
- **Integration smoke:** 37/37 steps passed on a fresh smoke stack, with HealthyData at `main` `a896b3c` (`pnpm healthydata:check`: preview and test OK). The spike page there loads both prototypes; in a tab that the browser does not paint, JointJS draws once frames resume, as described above.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `empty` as before, data kept.
- **HealthyData:** `main` `a896b3c`.

## Known limitations and follow-up work

- The comparison of fidelity, performance with 500 objects, complexity, and licence follows in workset 8, with ADR-0012.
- In prototype B, a link can only start at an element. A relationship from a relationship would need a magnet on links, which JointJS core does not offer for links.
