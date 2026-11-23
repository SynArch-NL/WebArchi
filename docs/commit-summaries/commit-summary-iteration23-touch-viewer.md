# Commit summary: the touch shell views models beside the classic shell (iteration 23, T2)

## Scope

The second issue of iteration 23, #170, on the branch `feat/170-touch-shell-viewer` from `main` at `6807208` (the merge of #181). The touch shell gets its place in the web app beside the classic shell (ADR-0020, `docs/touch-shell-plan.md` §2.2 and §2.8): a live switch that keeps the open model, the library's list, the view picker, the view on the whole screen with the engine's touch gestures of T1, the selection by a tap, and the details sheet to read. The edits follow from T3 (#171) on. The classic shell stays the first choice of a browser until T11 (#179), and names the touch shell as a preview.

## Changes

- **The open model above both shells** (`apps/web/src/model/OpenModel.tsx`, new). It holds:
  - the model's read with the user's access, read again on focus;
  - the loss of access, with the move back to the library, both moved from `Workbench.tsx`. The loss is now reported once, as a model query that it dropped is read again by whoever still shows it;
  - the editing of the model through `EditingFor`, new in `EditingContext.tsx`, which provides the editing only where no provider above holds that model's.

  `App.tsx` renders it at the same place for both shells, so that a switch keeps the command stack, the reads, and the event stream. `Workbench.tsx` and `WorkbenchContext.tsx` add nothing where it exists, and still provide one where it does not, as in the tests of a panel. `library/lostAccess.ts` moved to `model/lostAccess.ts`.
- **The switch** (`apps/web/src/shells/shell.ts`, new):
  - The shell is remembered per browser (`webarchi.shell`), the classic shell first.
  - `switchShell` takes the handover from the shell on the screen (`provideHandover`): the open view and the components selected in it. It puts the view in the route, and shows the other shell, which takes the handover once (`takeHandover`).
  - The classic shell offers `Touch Interface (Preview)` in its user menu, but not on the administration, which stays classic until T10. Its workbench hands over its active view and the components selected there. It opens a handed-over view with that selection, which also becomes the workbench's selection: `OpenView.select` and the view panel's `select` take a list.
  - The touch shell offers `Classic Interface` in its `⋯`. It reads the handover while it renders (`peekHandover`), and takes it only in the effect that shows its view (`clearHandover`). A render that React throws away and runs again, as it may when the route's `hashchange` comes during the first render of the lazily loaded shell, therefore does not lose it. The first GUI run found exactly that, with a selection that never arrived.
  - The classic model tree's first selection, of the model as Archi selects it when it opens one, yields to a selection that the workbench has already (`useSelection`'s `yieldsAtStart` in `TreeRows.tsx`, set by `ModelTree.tsx`). The tree read its items after the handed-over components were selected in their view, and its model replaced them in the Properties panel. Without a handover, nothing is selected before the tree, and the model is selected as before.
- **The shared scene** (`apps/web/src/views/viewScene.ts`, new): `useViewScene` builds a view's scene from its reads, as `ViewEditor.tsx` did, and the classic view editor now uses it. `timed` came with it, and `workbench/views/textMeasure.ts` moved to `views/textMeasure.ts`.
- **The touch shell** (`apps/web/src/touch/`, new, loaded lazily):
  - `TouchShell.tsx`.
  - `TouchBar.tsx`: one bar, with `⋯` as a React Aria menu.
  - `TouchLibrary.tsx`: the models with the role as rows for a finger, a model without a role listed but not opened, and the message of a lost model.
  - `TouchModel.tsx`: the bar with `☰` back to the models and the view picker under the model's and the view's names. Also the handover both ways, the editing's notices, and the picker opening when no view is shown.
  - `TouchView.tsx`: the engine read-only with `pinch`, `largeTargets`, and `panOnDrag`, fitted as it opens, `⤢` to fit, and the selection shown and brought in view.
  - `ViewPicker.tsx`: the views from the search of the model with views only, a field that filters them by name, and the views opened last first (`recentViews.ts`). It covers a phone and is a panel from 600 px.
  - `DetailsSheet.tsx`: a concept's title, documentation, properties, relations, and views, from the reads of the classic Analysis tab; a figure's text; or the view's name, viewpoint, and documentation. It is folded to its title, a bottom sheet, and a panel at the right from 1024 px.
  - `Touch.module.css`, with `classes.ts`: targets of 44 px, the safe areas, and the three widths.
- **Texts** (`packages/texts/src/en.ts`): the sections `shell` and `touch`.
- **Dependency:** `react-aria-components` 1.22 in `apps/web`.
- **Rules** (`.dependency-cruiser.cjs`):
  - `touch-shell-not-to-classic-shell`: `touch/` imports nothing of `workbench/`, `library/`, or `admin/`;
  - `classic-shell-not-to-touch-shell`: nothing but `App.tsx` imports `touch/`.
- **Tests:**
  - `apps/web/test/touchShell.test.tsx` (new, 7 tests):
    - the shell remembered per browser, the handover taken once for its model and view, and read by a render as often as it runs and taken once;
    - the library opening a model with the picker, which filters by name;
    - a view chosen, drawn, and its details sheet with the viewpoint, and the recent views;
    - a handover's selection read as the concept's details, with its relations and views;
    - the switch back to the classic shell with the view and the selection in its Properties panel, without a second event stream.
  - `apps/web/test/session.test.tsx`: the user menu lists the new entry.
  - `tests/gui/playwright.config.ts`: the projects `desktop` (the classic flows, as before), `touch-phone`, `touch-tablet`, and `touch-pc`.
  - `tests/gui/specs/touch-shell.spec.ts` (new):
    - in the three touch projects, a model and a view opened from the picker, the view moved by a finger and pinched by two through Chromium's touch input, fitted, and Client tapped and read in the details sheet;
    - on `touch-pc`, Client moved in the classic shell, the switch to the touch shell with the view and the moved, selected Client, and the switch back with the same selection, the view's tab, and the move's Undo.
- **Documentation:**
  - `docs/development-agreements.md`: §2's web layer and §5's web app and layout;
  - `docs/testing.md`: the GUI projects, the pinch flow of T1, and the touch shell's flows;
  - `docs/technology-choices.md`: React Aria Components in use;
  - `README.md`: the layout;
  - `docs/touch-shell-plan.md`: T2's result.

No Archi source was ported: the touch shell presents the classic shell's functions anew (`docs/touch-shell-plan.md`, §2.12).

## Validation

- `pnpm check`: green; 3,000 tests (1 skipped) in 256 files, and 20 performance tests. The dependency rules fail on a cross import: a temporary import of the classic workbench from `touch/`, and of `touch/` from the classic library, gave both errors, and were taken out again.
- **On a clean smoke stack** with HealthyData `main` `b9b68fa` (`pnpm healthydata:check`: the stack runs `origin/main`), built from this branch's working tree before its commit (the app-api reported `6807208-dirty`), in one stack session, taken down afterwards:
  - the integration smoke suite: 151 of 151 steps passed;
  - the GUI suite: 131 tests passed in 11.4 minutes, two skipped. They are the 127 flows of the classic shell in `desktop`, the touch shell's flow in `touch-phone`, `touch-tablet`, and `touch-pc`, and the switch flow on `touch-pc`; the switch flow is skipped in the other two projects.
- **Two earlier runs** of the GUI suite on this branch found the lost handover and the model tree's first selection, fixed above, and a bar title without its separator in its accessible name, which now has a label.
- **Screenshots** of the library, the picker, the view, and the details sheet on a phone, a tablet, and a PC were looked at by the agent. They are not committed.
- **Not performed:** a WebKit run (T11, #179), and a check on real devices, which the user makes on the preview.

## Limitations and follow-up

- The touch shell does not edit yet: the view is read-only until T3 (#171), and the library, the account, and the administration follow in T9 and T10 (#177, #178). Until then the classic shell does them, one switch away.
- The details sheet shows documentation as plain text; the classic shell's Markdown view and every editable field come with T5 (#173).
- The undo history of the open model stays across a switch. The touch shell shows no `↶` until T3.
