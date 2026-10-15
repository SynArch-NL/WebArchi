# Commit summary: iteration 12, acceptance flows

## Scope

Workset 11 of iteration 12 proves the connection work of the iteration as a whole:

- one Playwright flow through all of it, with the export checked by Archi's checker;
- the conflict of two browser sessions on one connection;
- the mutation measurements of the new operations against the budget;
- the visual check, with the golden images unchanged.

The workset changes tests and documentation only.

## Main changes

- **`tests/gui/specs/acceptance.spec.ts`:**
  - **One flow on Archisurance's Layered View:**
    1. an association drawn from Client to Archisurance, selected once made;
    2. a bendpoint dragged out of its middle;
    3. its target moved to Insurer, without a warning since no other view shows it;
    4. the association turned round from its bendpoint's menu;
    5. a connection from Client to Insurer with the Magic Connector ("Assigned to");
    6. the router switched to Manhattan;
    7. Customer Information Service moved into Handle Claim with ARM's realization.

    The export then passes Archi's checker, and the seven edits are undone in turn back to the view as imported. The flow waits for quiet between steps, so that a read of the view does not land in the next gesture, as the flow of iteration 11 does.
  - **Two sessions on one connection:** both select Customer Information Service's serving of Insurant.
    - The first bends it.
    - The second, which still shows it straight, meets the conflict: the notice "Create Bendpoint was not done: …", and the view read again with the first session's bendpoint.
    - On the version read again, the second session moves that bendpoint.
  - Helpers `quietOf` and `middleOf`; the header names the acceptance of iteration 12.
- **`docs/measurements/iteration12-mutations.md`:** two runs of `pnpm measure:mutations` on a clean smoke stack, with the connection operations of this iteration.
- **`docs/testing.md`:** the acceptance spec with the flows of iterations 11 and 12.

## Validation

- **GUI:** the acceptance spec passed (six flows) together with the visual spec (five checks, the golden images unchanged in both themes) on a clean smoke stack, on HealthyData `main` `a7c0f3a`. The full suite of workset 10 (62 flows) ran on the same build.
- **Measurements:** every operation of this iteration is within the budget in both runs: 0.23 to 0.65 s at the median, and at most 0.74 s at the 95th percentile.
  - Above it, as accepted on 2026-10-12, are the restore of a delete with 17 relationships and the duplicate of a view. Both are slower than in iteration 11.
  - One rename of ten in each run, and one delete in the second run, were above the budget.
  - Between the two runs a median differs by up to 50%, with another project's stacks on the machine. The document gives both runs.
- **Visual check:** the preview (`b8bcecc`) shows Archisurance's Layered View and the ARM tab of the model in the dark theme as intended. The view was opened only, not edited.
- **Checks:** `pnpm check` passed in full: `pnpm test` (1519 tests in 126 files), `pnpm test:performance` (6 tests), and the generators, typecheck, lint, format, and dependency rules.
- **Smoke tests:** not affected; no contract changed.
- **Preview:** not rolled out; only tests and documentation changed.

## Known limitations and follow-up

- **The restore of a large delete got slower** than in iteration 11 (1.24 to 1.67 s against 0.89 and 1.11 s). The restore reads the connections at the targets since workset 3, in parallel with its other reads. The load of the machine may also explain it, and these runs do not tell the two apart. A measurement of the restore alone, on a quiet machine, would.
