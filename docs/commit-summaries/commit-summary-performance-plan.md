# Commit summary: the performance analysis and plan

## Scope

Documentation only, on the new branch `docs/performance-plan` from `main` at `f132170` (the merge of #55), created at the user's request on 2026-11-06. The user asked for a thorough analysis of WebArchi's performance as it is now, after seeing on the preview that drags of objects in a view that follow each other quickly make the object jump back and forth, and for a plan that can be carried out later. Nothing is built: no code, test, configuration, or fixture changes.

## Changes

- New `docs/performance-plan.md`:
  - **how it was measured:** a clean smoke stack, a temporary Playwright measurement of one drag, of quick drags in a row, and of the cost of a pointer move, on three configurations (the base dataset, a larger one, and the larger one with 200 ms added to every request), with HealthyData's own audit durations for the dry run and the commit;
  - **the findings:**
    - the jumping is reproduced: a read of the view that does not hold the user's latest drag is shown between two gestures, so the object goes back and forward again; a drag that starts from the old place is lost without a message, and with a slower server a drag took hold of the group behind the object (derived from the places the object took);
    - every edit reads everything again: one move is followed by 7 reads in the smallest workbench, 61 HealthyData calls where 17 are needed;
    - the write is the dry run and the commit in HealthyData (114 of its 120 ms);
    - every read rebuilds the scene and replaces every node of the view;
    - the engine costs 0.2 ms per pointer move at 37 objects and 6.4 ms at 500 objects with 599 connections;
    - nothing is compressed on the way to the browser;
    - no measurement or budget covers an edit as the user meets it;
  - **the plan:** phases A (measure and guard), B (the screen keeps the user's own edits), C (read again only what an edit can have changed, when the edits handed over are done), D (a cheaper redraw), E (the engine during a drag), F (the app-api and the transport), and G (requests to HealthyData), with their worksets, acceptance, order, risks, and what is out of scope;
  - **the user's nine decisions of 2026-11-06** (section 6): a read of a view waits also while the user's own edit of that view is under way, which extends the decision of 2026-10-14 in ADR-0008 once phase B is built; scoped re-reads when the edits are done; the budgets of an edit as proposed, their times set after the measurements; a user's role on a model kept for 5 to 10 s; the operation's answer carrying what it changed decided after phase C; no merging of queued drags; requests to HealthyData after phases B to F are measured, each with the user's approval; the plan carried out once the agent can reach the preview, A to C first; the preview's baseline read by the agent from the preview's own answers and logs.
- `docs/todo.md`: the current workset and branch, the phases of the plan with their status, the next step, the decisions, and #55 as merged.

A separate file, as the two authentication plans were. The ADRs and the development agreements change with the worksets that build what the plan describes (its section 9), not with this commit.

## Archi sources

None. Nothing is ported or rebuilt. Archi's command stack with one undo per move is the reference for decision 6 (no merging of queued drags).

## Validation

- **Measured** on the `webarchi-smoke` stack, rebuilt from clean and taken down afterwards, with HealthyData `main` `67ffd6f` (`pnpm healthydata:check`: the stack runs `origin/main`) and the app-api and web of `907f408`, whose content is that of `main` at `f132170`:
  - `pnpm measure:view`: its view-open test passed, with a median of 0.52 s for the view of 500 objects. The command exited with a failure all the same, as it also ran the temporary measurement in the same folder, whose scenario of four objects looked a figure up by a label of several lines and timed out;
  - the temporary measurement, after that lookup went by the object's ID: three runs of seven scenarios, all completed; its numbers are in sections 2 and 3 of the plan.
- **The code references** of the plan were read at `907f408`; what is read from the code and not measured is marked so in the plan.
- `pnpm format:check` passes.
- **Not performed:** typecheck, lint, the unit and performance tests, the smoke suite, and the GUI suite, as no code, configuration, test, or fixture changed. No preview rollout: nothing that the preview runs changed.

## Limitations and follow-up

- The measurements are those of the development server, not of the preview's host, which could not be reached; the run with 200 ms added to every request is an emulation. Workset A3 measures the preview.
- The temporary measurement is not in the repository; workset A1 builds it as `pnpm measure:drag`.
- One consequence (a drag that moved the group behind the object) is derived from the sampled places of one object, and one effect (a view opened for a concept selects it again at every read) is read from the code and not reproduced; worksets A2 and B3 settle both.
- The first edit after an import took about 0.75 s against 0.12 s after it; its cause is not established (workset F10).
- The worksets start once the agent can reach the preview's status and logs (decision 8).
