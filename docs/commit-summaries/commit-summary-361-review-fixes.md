# Commit summary: the review fixes of a restore without targets (#361)

## Scope

The fixes of the agent's own review of pull request #409 (issue #361) at `39b5aa7`. Four candidate findings; after the refutation two hold (one P1, one P3), and two were refuted: one as a duplicate of the P1 (the paste entry of the table named the wrong inverse list), and one as a suggestion rather than a defect (a guard of the table names no test that proves it; the P1's fix names one for the paste).

## Findings and what changed

- **P1, a paste that `canPaste` took could add nothing and answered 500 `StoredModelInvalid`** (also on `main`). Two view references to a view W with a connection between them, copied and pasted into W itself or into a view of another model: `canPaste` asked whether *any* component could be pasted, and a connection always could, but `pastePlan` leaves out both references (a reference to the view pasted into, or to a view outside its model) and the connection with them, since a connection comes only with its ends. The paste then ran its `addComponents` step without components, whose inverse, a `delete` without targets, does not fit the contract. The first commit's table marked the paste as guarded, and named `compound.operations` as the list at risk where it is the `delete.targets` that the inverse of that step fills.
  - **`packages/core/src/copy-snapshot.ts`:** `canPaste` asks whether a *top-level object* of the snapshot can be pasted, as `pastePlan` pastes nested children and connections only with it. So the app-api's paste refuses such a snapshot with 400 `NotApplicable` before any step runs, as it refused one of which the view could take nothing. A deviation from Archi (`CopySnapshot.canPasteToDiagram`), which asks it of any component and then pastes nothing: here a paste that adds nothing would be an edit with nothing to undo. Recorded in `docs/archi-analysis.md` §4.6.
  - **`packages/editing/src/copy-paste.ts`:** `canPasteInto`, which the classic workbench and the touch shell use for Paste and Paste Special, asks the same `canPaste`, and now also leaves out a view reference to the view pasted into, as the app-api does; so the shells no longer offer such a paste. Before, the workbench offered Paste for references to the view itself within the same model.
  - **`apps/app-api/test/inverse-minimums.test.ts`:** the paste's `snapshot.objects` and `snapshot.connections` fill `delete.targets` and `compound.operations`, guarded by `canPaste`, with the test that proves it; `snapshot.concepts` fills `delete.targets` through the restore of the copied concepts, which runs only when the paste copies some; `snapshot.profiles` fills no list of the inverse (a copied specialization is written with the paste, not by a step whose inverse the answer carries).
  - **`docs/adr/0014-operations-api.md`:** the sentence on the minimums names the paste's refusal, and says that a builder keeps the inverse's lists from being short by refusing the request or by answering another inverse (`changePropertyKeys`).
  - **`docs/commit-summaries/commit-summary-361-restore-without-targets.md`:** its claims that `canPaste` kept the paste's inverse from being short and that no other list was short are corrected, with a pointer here.
- **P3, the reason given for the restores that the app-api builds was wrong for the inverse of a delete.** It names the delete's own targets, not one target for each restored object (what was deleted with them is restored too). The first commit summary now says that every restore that the app-api builds names one target at least: the inverse of a delete the delete's targets, which take one at least, and `addComponents`, `paste`, and `generateView` what they add.

Comparable places: the web's `canPasteInto` (workbench and touch shell) asks the same `canPaste` and is fixed with it; the tree's Paste moves tree items and uses no snapshot.

## Tests

- `apps/app-api/test/paste.test.ts`, "refuses a paste that would add nothing, into another model and into the view referred to (#361)": the reproduction of the finding; both pastes answer 400 `NotApplicable` and change neither view, and the same snapshot pasted into a third view of the same model pastes both references and their connection.
- `packages/core/test/copy-snapshot.test.ts`: `canPaste` refuses the snapshot of two references and a connection where the references' view is missing, and takes a group that holds such a reference, which is pasted without it.
- `packages/editing/test/copy-paste.test.ts`: `canPasteInto` does not offer the references in the view they refer to, nor in another model, and offers them in another view of their model.
- Mutations: with the old `canPaste`, the app-api case fails (500 `StoredModelInvalid`), and so do the core and editing cases; without the exclusion of the target view in `canPasteInto`, the editing case fails.

## Validation

- `pnpm exec vitest run` of `paste`, `inverse-minimums`, and `copy-snapshot` in `apps/app-api`, `copy-snapshot` in `packages/core`, and `copy-paste` in `packages/editing`: pass.
- `pnpm check` (with `pnpm generate:check`): passes; 349 test files, 5115 tests passed and 2 skipped, and the 20 performance tests.
- Smoke: on a fresh smoke stack with HealthyData at `main` `f6071c6`, `pnpm smoke:integration` passes 163 of 163 steps, and the GUI specs that paste in both shells, `clipboard.spec.ts` and `touch-shell-style.spec.ts`, pass 14 of 14. The rest of the GUI suite was not run here; CI runs it.

## Known limitations and follow-up

- None beyond those of the first commit summary.
