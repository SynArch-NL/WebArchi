# Commit summary: iteration 8, Manhattan routing

## Scope

Workset 9 of iteration 8, on the branch `iteration08`: Manhattan routing for views whose router is Manhattan (`connectionRouterType` 2). Also the check of the two connections of the Relationships view that attach differently from Archi's image (workset 8).

## Sources

- **Archi:** `ArchimateDiagramModel.connectionRouterType` and the router of `ArchimateDiagramPart`. 2 is Manhattan. 0 routes along the bendpoints, and so does 1, the shortest path router that Archi no longer offers.
- **Draw2d's `ManhattanConnectionRouter`** (EPL-2.0) routes Archi's Manhattan views. It is rebuilt from its behaviour without its code (archi-analysis §4.13), and checked against Archi's image of the Manhattan view of the kitchen sink:
  - a route leaves its source on the side that its start lies on, and enters its target on the side its end lies on; at a corner, that is the top or the bottom;
  - it turns as few times as it can:
    - once when the sides are at right angles and the end lies ahead;
    - through the middle when the sides face each other;
    - around, with a clearance of 10, when a side faces away or both face the same way;
  - the segments between the ends lie on even rows and columns: the middle of the serving in that view, 337, lies on 336.
- **The ends** are the points of Archi's orthogonal anchors (iteration 6), aimed at each other. The bendpoints are left out, as Archi leaves them out.

## Main changes

- **`packages/notation/src/manhattan.ts`** (new):
  - `sideOf`: the side of a box a point lies on;
  - `manhattanPoints`: the route between two figures.
- **`packages/notation/src/scene.ts`:**
  - the view's `connectionRouterType`;
  - a scene has its `router` (`routerOf`);
  - `routeConnections` routes connections between objects Manhattan in such a view, also after a move or an addition. A connection on a connection keeps the bendpoint router.
- **`THIRD_PARTY_NOTICES.md`:** the rebuilt router.
- **`docs/measurements/iteration08-archi-images.md`:** the measurement after this workset.

### Tests

**`packages/notation/test/manhattan.test.ts`** (new):

- the side of a point on a box, at corners too;
- both routes of the kitchen sink's Manhattan view, with the odd middle on the even row below it;
- a single turn at right angles;
- the way around for sides that face the same way or away;
- the router of a scene, with bendpoints only for the bendpoint router.

## Comparison with Archi

- **The Manhattan view** of the kitchen sink went from 9.1% of the drawing differing to 5.7%.
- **Its routes take the same turns as Archi's,** with Archi's curves at the turns. The middle row of the composition lies at 132, where Archi's lies at 130; the serving's lies on Archi's row, 336.
- **The two connections of the Relationships view:**
  - the realization from the artifact has its bendpoint inside the artifact. Archi 5.10's `OrthogonalAnchor`, which WebArchi ports, puts the start of the connection on the artifact's corner nearest the bendpoint. Archi 5.5, which drew the reference image, starts it at the artifact's centre;
  - the association from the business object to the flow is a connection to a connection, whose end follows that difference.

  Both stay as Archi 5.10's source draws them, and are recorded below.

## Deviations from Archi

- **The router is rebuilt, not ported.** Where draw2d spreads routes that would share a row or column, this router does not. The rows of the reference view are 2 pixels apart from Archi's at most.

## Validation

- **`pnpm check`:** passed with 905 tests:
  - the generate check;
  - typecheck, lint, and format;
  - dependency rules;
  - tests and performance.
- **`pnpm compare:archi`:** 32 views against the smoke stack, rebuilt with this code, with HealthyData at `main` `a896b3c`.
- **GUI tests:** 21/21 passed on that stack.
- **Integration smoke:** not run. No contract, fixture, or smoke step changed.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a896b3c`.

## Known limitations and follow-up work

- **Routes that share a row or column** are drawn over each other, where draw2d moves them 2 pixels apart.
- **A connection to a connection** in a Manhattan view is routed along its bendpoints.
- **The start of a connection whose bendpoint lies inside its source** differs between Archi 5.5 and the source of Archi 5.10. An image made with Archi 5.10 would settle which one WebArchi should follow.
