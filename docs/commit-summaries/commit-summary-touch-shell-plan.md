# Commit summary: the plan of the touch shell, iteration 23

## Scope

Documentation only, on the branch `docs/83-touch-shell-plan` from `main` at `479a452` (the merge of #166), for issue #83 ("Decide the purpose, framework, origin, and place of a second shell"). The user set the shell's purpose on 2026-11-22: the view on as much of the screen as possible, actions from context menus, one popup that searches the model's objects and creates new ones, touch on a phone, a tablet, and a PC. The same day the user answered the agent's questions, chose the next iteration for the shell, left the framework to the agent, approved the agent's advice on the origin and the framework, and asked to pick the issue up. Nothing is built: no code, test, configuration, or fixture changes.

## Changes

- **New `docs/touch-shell-plan.md`:**
  - the user's requirements (section 0);
  - what exists on `main`, verified in the code (section 1);
  - the design (section 2):
    - the principles and the screen (one bar, the canvas, the action bar, the details sheet, three widths);
    - the gestures, with the user's rule that only a selected object moves on touch;
    - the picker for existing and new objects, and the magic connector with the target first;
    - the context menus;
    - the model without a view;
    - the list of every function of the classic shell with its place in the touch shell and its workset (section 2.7, from an inventory of `apps/web/src`);
    - the two shells in one web app on the web's origin, with the switch and what it keeps;
    - the gestures in the diagram engine;
    - the framework, accessibility, the deviations from Archi, and the tests and measurements;
  - eleven issues (T1 to T11, #169 to #179) of the new milestone "Iteration 23", one pull request each (section 3);
  - their order and what stays green;
  - thirteen decisions: six of the user, two of the agent approved by the user, and five of the agent;
  - the risks, the documents that change with the iteration, and what is out of scope.
- **New `docs/adr/0020-touch-shell.md`:** the origin (the web's own, both shells in the one web app), the framework (React with React Aria Components, the gestures in `packages/diagram`), and the place in the plan (the next iteration, numbered 23), with the options weighed and the consequences.
- **`docs/adr/README.md`:** ADR-0020 in the first table; the row "A second shell" points to it; a row for the plan's decisions 1 to 13.
- **`docs/development-plan.md`:** iteration 23 in the overview's diagram and as phase F in section 4, with its goal, contents, acceptance, tests, dependencies, size, and refinement.
- **`README.md`:** iteration 23 as the next in the roadmap's list.

## Archi sources

None ported. The plan's section 2.12 records the touch shell's deviations from Archi's presentation:

- no palette and no dockable panels;
- a picker that finds existing elements too, where Archi's `NewElementHandler` creates new ones only;
- the magic connector's order fixed with the elements first, which in Archi's `MagicConnectionCreationTool` depends on the preference `MAGIC_CONNECTOR_POLARITY` and Ctrl;
- the double tap or double click on an empty spot.

## Validation

- **The code references** of the plan were read on `main` at `479a452`: `apps/web/src/App.tsx`, `routing.ts`, `editing/EditingContext.tsx`, `workbench/WorkbenchContext.tsx`, `workbench/views/QuickAdd.tsx` and `magicConnector.ts`, `packages/diagram/src/dom.ts`, `apps/app-api/src/routes/read-models.ts`, and the text catalogue. Archi's `MagicConnectionCreationTool` was read for the order of its menus.
- `pnpm format:check` passes.
- **Not performed:** typecheck, lint, the unit and performance tests, the smoke suite, and the GUI suite, as no code, configuration, test, or fixture changed. The smoke tests are not affected. No preview rollout: nothing that the preview runs changed. No HealthyData commit applies, as no stack ran.

## Limitations and follow-up

- The iteration's issues are #169 to #179. #73 and #74 of the performance plan run beside the iteration; T11's measurement needs both.
- The gestures' thresholds and the widths are the agent's first choices; the slices of T1 and T2 may tune them.
- The list of section 2.7 follows the classic shell on `main` at `479a452`. A function that the classic shell gains during the iteration is added to the list by its pull request.
