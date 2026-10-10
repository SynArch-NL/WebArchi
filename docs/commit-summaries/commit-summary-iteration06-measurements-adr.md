# Commit summary: iteration 6, measurements and ADR-0012

## Scope

Workset 8 of iteration 6, on the branch `iteration06`:

- the measurement report of the two diagram engine prototypes;
- ADR-0012 for decision C, proposed to the user: the own SVG engine on the notation package.

Documentation only.

## Main changes

- **`docs/measurements/iteration06-engines.md`** (new): three runs of `pnpm measure:engines` on the production build (smoke stack, headless Chromium 138), as medians:
  - **Fidelity:** both engines draw every object and route of the three views, and of a view of 500 objects after dragging, with a largest deviation of 0 px.
  - **First render:**
    - the three views: own engine 1.4–6.5 ms, JointJS 17–44 ms;
    - 500 objects: 51 ms against 252 ms.
  - **Dragging a group** with 24 nested elements in the view of 500 objects:
    - own engine: 3.6 ms of work per step, at the display rate;
    - JointJS: 15.2 ms, with dropped frames (median frame 19.6 ms).
  - **Dragging a nested element:** both keep up.
  - **Size, code, and tests:**
    - own engine 561 lines with 15 tests, JointJS prototype 439 lines without tests;
    - JointJS adds 129 kB gzip to the build.
  - **Observations:**
    - the two-model synchronisation of JointJS;
    - what JointJS core lacks and JointJS+ sells;
    - the quirks and bugs found.
- **`docs/adr/0012-diagram-engine.md`** (new, Proposed):
  - context, the two options, and a comparison by fidelity, speed, ownership of the model, missing editor features, size, licence, and tests;
  - the proposal: the own SVG engine (`packages/diagram`) on `packages/notation`, framework-independent;
  - consequences: JointJS and its prototype leave at the start of iteration 7; editing features follow in `packages/diagram`; the comparison with Archi's own pixels stays open.
- `docs/adr/README.md`: ADR-0012, Proposed.
- `docs/development-agreements.md` §12: decision C points at the proposal.
- `docs/todo.md`: workset 8 done; decision C, the demo profile on the preview, and the reference exports under "Waiting for the user"; the next step, the close.

## Validation

- `pnpm format:check` and `git diff --check`: passed. Documentation only, so no tests were run. The measurements themselves ran in workset 7, with HealthyData `main` `a896b3c`.
- **Smoke tests:** not affected. **Preview:** no update needed.
