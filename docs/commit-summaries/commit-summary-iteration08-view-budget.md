# Commit summary: iteration 8, opening a view of 500 objects

## Scope

Workset 13 of iteration 8, on the branch `iteration08`. It measures how long the workbench takes to open a view of 500 objects, sets the budget for it, and records that the budget is not met yet.

## Main changes

- **`tests/gui/measure/view-open.spec.ts`** (new), with **`tests/gui/playwright.measure.config.ts`** and **`pnpm measure:view`:**
  - generates a model as Archi saves one: 20 groups of 24 business processes and 599 relationships, the synthetic view of iteration 6;
  - imports it into the smoke stack once;
  - opens the view by its link in five fresh pages, after the workbench has read what it shows first;
  - times the opening until every object is drawn and painted, the read, the scene, and the drawing;
  - writes the medians to `test-results/measurements/view-open.json`, and fails above the budget.
- **`apps/web/src/workbench/views/ViewEditor.tsx`:** building the scene and drawing it are timed in the browser's performance timeline (`webarchi:scene`, `webarchi:draw`, User Timing), for the measurement.
- **`docs/measurements/iteration08-view-open.md`** (new): three measurements of five runs, what the read costs, and an attempt with smaller chunks.
- **`docs/development-agreements.md` §9:** the budget, 2 s from the link until the view is drawn, recorded as not met yet, with the measurement.
- **`docs/testing.md`:** `pnpm measure:view`.
- **`docs/todo.md`:** the decision about the budget waits for the user.

## The measurement

- **The opening** took a median of 1.9 s in the first measurement, and 5.2 s in two later ones on the same stack.
- **The browser's own work:** the scene of 500 objects and 599 connections, with curves, jumps, and labels, takes 0.1 to 0.4 s, and the drawing 0.08 to 0.21 s.
- **The read takes the rest:** 29 HealthyData calls.
  - About twelve of them follow one another, because HealthyData pages a search one page at a time.
  - A single search of 24 objects took 0.22 to 0.25 s, sent straight to HealthyData with curl. Corrected on 2026-10-11: about 0.2 s of that was curl's connection to `localhost`, not HealthyData, so a page does not cost HealthyData about 0.2 s (`docs/measurements/iteration08-view-open.md`, "Correction").
  - Sent straight to the app-api, the read took 1.1 s in one session and 2.0 to 4.7 s in later ones, growing over consecutive requests.
- **Chunks of 100 instead of 200** made no clear difference: 34 calls in 1.5 to 2.6 s, within the spread between sessions. The chunks stay 200.

## Decision needed

**The budget of 2 s is not met.** What would meet it:

- **In HealthyData:** a larger page than 100 subjects, or a faster or more compact answer per page. That is a change to HealthyData, which needs the user's approval.
- **In the RDF mapping:** a link from every diagram component to its view, so that a view is read in fewer levels (ADR-0007, ADR-0008). That would save about four of the twelve pages.
- **Another budget,** for views of this size.

These are proposed at the close of iteration 8.

## Validation

- **`pnpm check`:** passed with 1006 tests:
  - the generate check;
  - typecheck, lint, and format;
  - dependency rules;
  - tests and performance.
- **`pnpm measure:view`:** three times on the smoke stack, rebuilt with this code, with HealthyData at `main` `a896b3c`; it fails above the budget, as it should.
- **GUI tests:** 22/22 passed on that stack.
- **Integration smoke:** not run. No contract, fixture, or smoke step changed; the app-api is unchanged, and the chunks are back at 200.
- **`pnpm compare:archi`:** not run. Nothing in the drawing changed.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a896b3c`.

## Known limitations and follow-up work

- **Variable results:** the measurement varies with the load of the development machine, which runs the stack, the browser, and HealthyData's work at once. Its medians of five runs vary less than single runs, but sessions differ by more than a factor of two.
- **The model stays in the smoke stack** after the measurement, as the models of the smoke suite do.
