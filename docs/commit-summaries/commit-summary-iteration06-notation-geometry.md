# Commit summary: iteration 6, notation geometry and anchors

## Scope

Workset 2 of iteration 6, on the branch `iteration06`: the new package `packages/notation`, with the geometry of views and the anchors of connections. These are pure functions without a DOM or Node, which the view scene (workset 4) and both prototypes (worksets 5 and 6) build on.

## Archi sources

**Ported (MIT):**

- `com.archimatetool.editor/…/model/DiagramModelUtils.java`: `getAbsoluteBounds`, `getRelativeBounds`, `getAbsoluteBendpointPositions`, `createBendPointFromAbsolutePosition`, `outerBoundsContainsInnerBounds`.
- `com.archimatetool.editor/…/diagram/editparts/OrthogonalAnchor.java` (Copyright (c) 2012 Jean-Baptiste Sarrodie): Archi's default anchor for diagram objects, since the preference `USE_ORTHOGONAL_ANCHOR` defaults to true.
- `com.archimatetool.editor/…/diagram/editparts/LineConnectionAnchor.java`: the anchor on a connection, for a relationship to a relationship.
- `com.archimatetool.editor.tests/…/model/DiagramModelUtilsTests.java`: the tests of the ported methods, translated.

**Rebuilt from their behaviour, without the code of Eclipse draw2d (EPL-2.0, archi-analysis.md §9):**

- the chopbox anchor;
- the ellipse anchor, which junctions use (`LeafEditPart` cannot use the orthogonal anchor);
- the middle of a point list (`PointList.getMidpoint`);
- the half-open containment of a rectangle;
- the routing of a connection along its bendpoints: the source end aims at the first bendpoint, or without bendpoints at the target's reference, and the target end the other way round.

`THIRD_PARTY_NOTICES.md` lists the ported and translated files.

## Main changes

- **`packages/notation`** (`@webarchi/notation`, isomorphic):
  - `src/geometry.ts`: `Bounds`, `Point`, `Bendpoint`, `toInt` (Java's `(int)` of a double), `centre`, `absoluteBounds`, `relativeBounds`, `bendpointPositions`, `bendpointAt`, `containsBounds`;
  - `src/anchors.ts`: `orthogonalAnchor` (with rounded corners and the overlap with the remote figure), `chopboxAnchor`, `ellipseAnchor`, `midpoint`, `lineAnchor`, `connectionPoints`.
- **Tests:**
  - `test/geometry.test.ts`: the translated `DiagramModelUtilsTests`, the centre with integer division, the bendpoint weights, truncation towards zero below zero, a round trip of a single bendpoint, and Archi's floating point error kept as it is;
  - `test/anchors.test.ts`: the orthogonal anchor on the sides and corners of a rectangle, on a rounded corner, at the overlap with the remote figure, and from inside the figure; the chopbox and ellipse anchors; the middle of a connection; and the points of a connection with and without bendpoints.
- `THIRD_PARTY_NOTICES.md`: rows for the ported geometry, the anchors, and the translated tests.
- `docs/todo.md`:
  - workset 1 set to done (the commit of workset 1 left it "in progress" by mistake);
  - workset 2 set to done;
  - the next step.

## Choices and deviations from Archi

- **Archi's arithmetic, including its errors.** The bendpoint formula keeps Java's order of operations and its truncation, so imported views get the same pixels as in Archi. That includes the floating point error where an exact 2 becomes 1.9999999999999964 and then 1. The tests document this rather than correct it.
- **Possible 1 px differences.**
  - `Math.sin`, `Math.acos`, and `Math.cos` in V8 may differ from Java's `StrictMath` in the last bit, so a value at a truncation boundary can differ by one pixel. The test of the rounded corner shows such a boundary (sin(acos(0.8)) × 10 = 5.999999999999999).
  - The rebuilt draw2d behaviour (chopbox, ellipse) rounds as described in its documentation, not as its code does.

  The reference exports of Archi, which the user may still provide, will tell where these differences occur.

## Validation

- `pnpm check` passed with 695 tests: generate check, typecheck, lint, format, dependency rules, tests, and performance.
  - The first run failed once: the `beforeAll` of `apps/app-api/test/read-routes.test.ts` hit its timeout of 10 s while the other suites ran in parallel.
  - Two reruns of the full test run passed (695/695), and the hook was not changed. If the timeout comes back, the heavy reader tests with simulated latency are the first suspect.
- `dependency-cruiser`: `notation` counts as isomorphic and uses no Node built-ins in `src`.
- **Smoke tests:** not affected. The app-api and the web app do not use `packages/notation` yet.
- **Preview:** no update needed.
- **HealthyData:** `main` `a896b3c`, not used by this workset.

## Known limitations and follow-up work

- No reference exports of Archi yet. Fidelity is checked against the model and `DiagramModelUtils` only (workset 4).
- The bendpoint router is the only connection router so far. The Manhattan router, also rebuilt from its behaviour (archi-analysis §4.13), is planned for iteration 8.
