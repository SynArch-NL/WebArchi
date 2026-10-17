# Commit summary: iteration 16, the checks

## Scope

Workset 2 of iteration 16 (the validator): the eight checks of Archi's Validator as `validateModel` in `packages/core`, with Archi's hammer tests translated, and the budget of the checks on the large model. No route, no GUI, and no stored data change.

## Main changes

- **`packages/core/src/validator.ts`:**
  - `validateModel(model, { checks?, matrix? })`: runs the asked checks (all unless given) in Archi's order (Invalid Relations, Unused Elements, Unused Relations, Empty Views, Viewpoint, Nested Elements, Duplicate Elements, Junctions) and answers the issues as Archi's Validator collects them: the errors, then the warnings, then the advice, each in the order of the checks and of the model. The relationship matrix is an argument, so the app-api can pass the rules installed in OneDB (ADR-0003).
  - an issue holds its check, its level, and its object (a concept, a view, or an ArchiMate object in a view, with its class, its name, Archi's label, and, for a component, its element), and the facts of its texts: the ends of an illegal relation, the view and the viewpoint of a component, and the component that an object is nested in. The interface words them (ADR-0013).
  - `issueCategories` groups the issues as Errors, Warnings, and Advice, each only when it has issues, and none when everything is OK, which Archi shows as "OK".
  - `validationTargets`: the elements (Junctions included), the relationships, and the ArchiMate views of a model, as Archi's Validator collects them; sketch views are left out.
  - `VALIDATION_CHECKS`, `CHECK_LEVELS`, `ISSUE_LEVELS`, and `isValidationCheck`.
- **The checks, each as Archi has it:**
  - **Illegal relation** (Error): `isValidRelationship` of the ends and the type, with the Junction rules and the direct relationship to an end;
  - **Unused Element** and **Unused Relation** (Warning): no diagram component of any view references the concept;
  - **Empty View** (Advice): a view without children; a note or a group counts as content;
  - **Concept in Viewpoint** (Warning): an ArchiMate object whose element class the view's viewpoint does not allow, at any depth; connections are not checked, as Archi's loop never reaches them;
  - **Visual Nesting** (Advice): an ArchiMate object directly inside another without a nesting relationship (Composition, Specialization, Aggregation, Assignment, Realization, Access), a drawn non-nesting or reversed one (a specialization from the child), Junctions skipped, groups and notes neither parent nor child;
  - **Possible duplicate** (Warning): elements of one class with exactly the same name, Junctions excepted, each once;
  - **Junction relationships** (Error): a Junction whose relationships are not all of one type, once per Junction, without the Grouping and Location exception of the relationship rules.
- **Tests:**
  - `packages/core/test/validator.test.ts`: the eight checker tests of `com.archimatetool.hammer.tests`, the adapter cases of `AbstractIssueTypeTests` (a component's issue answers its element), the order of the categories and of the checks, the asked checks, and the edge cases: the order of interleaved duplicates, unnamed duplicates, exact names, the Junction rules of an illegal relation, a relationship to its own end, the given matrix, a Grouping's aggregation of a Junction, objects nested at any depth, connections and Junctions in a viewpoint, drawn and reversed nesting, specializations, and visual groups;
  - `packages/archimate-io/test/validator.test.ts`: `ValidatorTests` on Archisurance (120 elements, 176 relationships, 17 views, categories), with the frozen counts per check: 64 Visual Nesting and 8 Possible duplicate, nothing else;
  - `packages/core/test/validator.performance.ts`: all eight checks on the generated large model within 2 s; measured 0.3 s.
- **Documentation:** `docs/testing.md` and `docs/development-agreements.md` §9 (the budget), `THIRD_PARTY_NOTICES.md` (the ported files).

## Archi source files ported

Archi's own code (MIT), `com.archimatetool.hammer/src/com/archimatetool/hammer/`:

- `validation/Validator.java`;
- `validation/checkers/InvalidRelationsChecker.java`, `UnusedElementsChecker.java`, `UnusedRelationsChecker.java`, `EmptyViewsChecker.java`, `ViewpointChecker.java`, `NestedElementsChecker.java`, `DuplicateElementChecker.java`, `JunctionsChecker.java`;
- the levels of `validation/issues/ErrorType.java`, `WarningType.java`, `AdviceType.java`, `OKType.java`, and the categories `ErrorsCategory.java`, `WarningsCategory.java`, `AdviceCategory.java`;
- with `isArchimateConceptReferencedInDiagrams` of `com.archimatetool.editor/…/model/DiagramModelUtils.java` and `getLabel` and `getAdaptableObject` of `com.archimatetool.editor/…/ui/ArchiLabelProvider.java`.

Tests translated: `ValidatorTests`, `InvalidRelationsCheckerTests`, `JunctionsCheckerTests`, `UnusedElementsCheckerTests`, `UnusedRelationsCheckerTests`, `EmptyViewsCheckerTests`, `NestedElementsCheckerTests`, `DuplicateElementCheckerTests`, `ViewpointCheckerTests`, and the adapter cases of `AbstractIssueTypeTests`. The rest of the type tests (name, description, explanation, and the hint's title and content) and the category tests test texts and images, which the GUI of workset 4 holds; they are translated there.

## Deviations from Archi

- An issue holds facts, not texts; the texts are the interface's (ADR-0013), in workset 4.
- The checks to run are an argument instead of Archi's preferences, and the relationship matrix is an argument (ADR-0003).
- The duplicate check groups the elements by class and name instead of comparing every pair; it gives Archi's issues in Archi's order (every group at the place of its first element), in linear time. On the large model Archi's loop would make 50 million comparisons.
- An object whose reference is missing (a relationship without an end, a diagram object without its element) is skipped where Archi would fail; Archi's model checker refuses such a model, and the import keeps refusing it.

## Validation

- **`pnpm check`:** passed: 2000 tests in 164 files and 7 performance budgets in 3 files. New: 32 tests in `packages/core/test/validator.test.ts`, 3 in `packages/archimate-io/test/validator.test.ts`, and the budget in `packages/core/test/validator.performance.ts` (0.3 s of 2 s).
- **Smoke tests:** not affected; nothing in the app-api, the web, the stored data, or the semantic assets changes.
- **Preview:** no update needed for this workset.
- **HealthyData:** `main` `a7c0f3a`; no stack test in this workset.

## Known limitations and follow-up

- The validation read of the app-api (workset 3) and the panel (workset 4) follow.
- The counts of Archisurance are WebArchi's; the comparison with Archi 5.5's Validator waits for the user (workset 7).
