# Commit summary: iteration 16, refinement

## Scope

Workset 1 of iteration 16 (the validator; phase D, milestone M3). The user merged pull request #19 of iteration 15 (`2046ef1`) and asked on 2026-10-17 to go on with iteration 16. This workset is on the branch `iteration16`, made from `main` at `2046ef1`. It refines the iteration into eight worksets and changes documentation only.

## Sources studied

- **The agreements:**
  - `AGENTS.md` and `docs/development-agreements.md`: GET routes without side effects or heavy computation, the read budgets (§9: the hard limit of 10 s, the export of a model at the capacity budget in 4.4 s), and the GUI slice protocol (§11);
  - ADR-0003 (the relationship matrix installed in OneDB), ADR-0011 (the read routes and their call bounds; the whole-model read rejected for navigation, kept for the export), and ADR-0013 (the interface in English);
  - `docs/archi-analysis.md` §4.11 (the validator: port, as an app-api route over the whole model) and §6, and the iteration 16 entry of the development plan.
- **WebArchi today:**
  - **`packages/core`:** `isValidRelationship` with the Junction rules and the installed matrix (`relationship-rules.ts`, `ArchimateModelUtils`), `getViewpoint` and `isAllowedConcept` (`viewpoints.ts`), the nesting relationship types (`nested-relations.ts`), `indexModel` and `relationshipGraphOf` (`model.ts`), the labels of the tree (`tree.ts`), and `checkModel`, the port of Archi's `ModelChecker` (iteration 3). No check of the validator exists.
  - **`apps/app-api`:** the targeted reads of ADR-0011 and the export, the only read of a whole model (`store.read`, one search of all the model's subjects in pages of 1000, 0.2 s for Archisurance and 4.4 s at the capacity budget); the import runs `checkModel` and refuses a file with problems (`ModelCheckFailed`, 400, the problems in the body), and answers the file's warnings and the compatibility handlers that ran in the 201.
  - **`apps/web`:** the dockview workbench (tree, outline, properties, hints, views; the layout per browser), the Hints panel keyed on the selection, the model tree's menu (Generate View For..., the managers, Find/Replace), the view's selection by concept ID, the per-browser settings in `localStorage`, and the library's import, which lists the problems of a refused import as codes and messages and opens an accepted model without showing its warnings.
- **Archi sources** (Archi's own code, MIT; `com.archimatetool.hammer` unless named otherwise):
  - `validation/Validator`, `validation/checkers/{IChecker,InvalidRelationsChecker,JunctionsChecker,UnusedElementsChecker,UnusedRelationsChecker,EmptyViewsChecker,NestedElementsChecker,DuplicateElementChecker,ViewpointChecker}` and their messages;
  - `validation/issues/{IIssue,AbstractIssueType,ErrorType,WarningType,AdviceType,OKType,IIssueCategory,AbstractIssueCategory,ErrorsCategory,WarningsCategory,AdviceCategory}` and their messages;
  - `view/{ValidatorView,ValidatorViewer,IValidatorView}` and their messages, `preferences/{ValidatorPreferencePage,PreferenceInitializer,IPreferenceConstants}`, `ValidateHandler`, `ShowValidatorViewHandler`, `plugin.xml`, and `plugin.properties`;
  - `com.archimatetool.model`: `util/ArchimateModelUtils`, `viewpoints/Viewpoint`; `com.archimatetool.editor`: `model/DiagramModelUtils`, `model/ModelChecker`, `model/compatibility/ModelCompatibility`; `com.archimatetool.help`: `hints/HintsView` and the pages `validator.html`, `prefs_validator.html`, and `view_junction.html`.
- **The reference tests:** the 19 classes of `com.archimatetool.hammer.tests`: `AllTests`, `ValidatorTests`, the eight checker tests, the two abstract bases `AbstractIssueTypeTests` and `AbstractIssueCategoryTests`, the four type tests, and the three category tests. Archi has no tests of the view, the handlers, or the preference page.

## Findings

- **The validator is one pass over the model with eight checks in a fixed order,** each on when its preference is on (all on by default), grouped as Errors, Warnings, and Advice, or "OK" when nothing is found. The checks work on classes only: specializations play no part, the Junction check lacks the Grouping and Location exception of the relationship rules, the nesting check ignores the matrix, duplicates are exact by name and class (unnamed elements included), and connections are not checked against the viewpoint.
- **Archi's view** is stacked with Properties: a tree of categories with counts and their issues (Type, Description, Object), sortable, expanded after every validation; a double click reveals the object (concepts in the tree, a view opened, a component selected in its view); the selected issue's concept is shown in Properties and its explanation in the Hints view. Nothing validates again on an edit.
- **Archi's model checker runs before a save and after a model import,** with an error dialog, and its compatibility warnings are shown when a model opens. WebArchi already refuses an import that the checker rejects, but lists the problems as codes, and shows the warnings of an accepted import nowhere.
- **The duplicate check compares every pair of elements:** 10,000 elements of the large model are 50 million comparisons; grouping by class and name gives Archi's result in linear time.
- **The budgets:** the validation needs the whole model, which only the export reads today; that read fits the hard limit of 10 s at the capacity budget (4.4 s). The checks have to stay well within it.

## Choices, with a default until the user decides otherwise

- **The validation is one read on demand** (`GET .../validation?checks=`), without side effects, within 1 s for Archisurance and the hard limit of 10 s at the capacity budget; the checks within 2 s on the large model.
- **The results stay until the next Validate,** with the time they were made and a mark when the model changed since.
- **The Validator is a panel next to Properties;** "Validate Model" in the model tree's menu, after the managers, and Ctrl+Shift+8.
- **The texts are Archi's,** in the web's i18n, with Archi's two typing errors corrected; the app-api answers the facts.
- **The explanation goes to the Hints panel,** the object to the Properties panel; a double click or Reveal Object reveals it, a component by its own ID.
- **An issue whose object was deleted meanwhile** reveals nothing and says so.
- **The rules to check are kept per browser,** and only the rules that are on are asked of the app-api.
- **The checks follow Archi's exactly,** including what Archi leaves unchecked.
- **A refused import shows Archi's dialog; an accepted import shows its warnings once, before the model opens.**

## Worksets

1. this refinement;
2. the checks in `core`, with Archi's tests;
3. the validation read of the app-api;
4. the Validator panel;
5. the rules to check;
6. the results of the import's checks;
7. the acceptance;
8. the close.

## Main changes

- **`docs/todo.md`:**
  - iteration 16, with its worksets and the choices of the refinement;
  - the merge of iteration 15;
  - the comparison with Archi 5.5's Validator added to what waits for the user; the merged pull request removed;
  - the next step.
- **`docs/development-plan.md`:** the goal, the acceptance, the dependency, the size, and the refinement of iteration 16.

## Validation

- **`pnpm check`:** passed on the new branch before this workset, as a baseline: 1965 tests in 162 files and the 6 performance budgets.
- **`pnpm format:check` and `git diff --check`:** passed. This workset changes documentation only, so no tests were run after it.
- **Smoke tests:** not affected.
- **Preview:** no update needed for this workset.
- **HealthyData:** `main` `a7c0f3a`, the revision that the preview stack reported on 2026-10-17 (`pnpm stack:preview:up`). `pnpm healthydata:check` was not run for this documentation-only workset.

## Known limitations and follow-up

- The user can revise the choices above at the iteration's check-in; until then the worksets follow them.
- Archi has no command line for its Validator, so the validation of Archisurance cannot be compared with Archi's automatically; workset 7 offers the counts to the user to compare with Archi 5.5's Validator by hand.
- The size stays M: eight worksets, since the checks are pure and the read reuses the export's read of a whole model.
