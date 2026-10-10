# Commit summary: iteration 6, close

## Scope

Workset 9 of iteration 6 (diagram engine spike and notation foundation, decision C). Documentation only:

- the result and acceptance in the development plan;
- the final run of the checks and the smoke suite;
- the state for the pull request.

## Main changes

- **`docs/development-plan.md`, the result of iteration 6:**
  - what was delivered;
  - the acceptance against the plan, with decision C still open;
  - the findings that the refinement did not foresee:
    - Java's single-precision colours;
    - Archi's hidden nested connections;
    - the test workers;
    - asynchronous rendering in a tab that is not painted;
  - the deviations:
    - the spike page started in workset 5;
    - figures for the views of the spike only;
    - no reference exports of Archi;
  - what iteration 7 inherits.
- **`docs/todo.md`:**
  - workset 9 is done up to the merge;
  - waiting for the user: decision C, the merge, the demo profile on the preview, and the reference exports.

## Acceptance of iteration 6

| Criterion | Proof |
| --- | --- |
| The ADR has been taken | **Open:** [ADR-0012](../adr/0012-diagram-engine.md) is proposed; decision C is the user's |
| The chosen engine renders the three views geometrically equal to the bounds and bendpoints in the model, within 1 px | The scene: `packages/notation/test/scene.test.ts`, "the three views of the spike, within 1 px of the model". Both engines draw the scene with a largest deviation of 0 px in headless Chromium ([measurements/iteration06-engines.md](../measurements/iteration06-engines.md)) and on the page's "Compare" |
| Two prototypes render three Archisurance views and implement the two interactions | the spike page (`/spike.html`); the DOM tests of `packages/diagram`; checked in the browser for both engines, also each following the other's changes (summaries of worksets 5 to 7) |
| `packages/notation` holds the geometry and the first figures | worksets 2 to 4: geometry and anchors, figures, and the scene, 84 tests |

## Validation

All stack tests use HealthyData `main` `a896b3c` (`pnpm healthydata:check`: OK).

- `pnpm check` passed with 778 tests (65 files): generate check, typecheck, lint, format, dependency rules (210 modules), unit and contract tests, and the performance budgets.
- **Smoke suite** on a newly rebuilt, clean smoke stack (`pnpm stack:test:down` and `up`): `pnpm smoke:integration` passes all 37 steps, the read smoke, the fingerprint, and the spike page included.
- **Preview:** current since workset 7; this workset changes no code.

## Limitations and follow-up

The development plan lists them under "Iteration 7 inherits":

- if ADR-0012 is accepted, the removal of JointJS and the use of the engine in the workbench;
- the comparison with Archi's pixels;
- the relationships of the concepts involved, for the junction rules.
