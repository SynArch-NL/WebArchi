# Commit summary: iteration 16, the rules to check

## Scope

Workset 5 of iteration 16 (the validator): Archi's preferences of the Validator, "Rules to check", behind the panel's Preferences..., kept per browser, with only the rules that are on asked of the app-api.

## GUI slice (development agreements §11)

1. **Screen intent:** a modeller turns off the checks that do not matter for a model, as Archi's preference page does, and turns them on again. Reference: `preferences/ValidatorPreferencePage`, `PreferenceInitializer`, and `IPreferenceConstants` of `com.archimatetool.hammer`.
2. **Information architecture:** Preferences... in the panel's toolbar and context menu opens a modal dialog: the group "Rules to check" with eight checkboxes in Archi's order (Empty views, Invalid relations, Invalid nested elements, Unused elements, Unused relations, Invalid elements in viewpoints, Possible duplicate elements, Relations to Junctions), Restore Defaults, OK, and Cancel. The rules apply to the next validation, as in Archi. When every rule is off, the panel says that nothing is checked and Validate is off.
3. **Contract matrix:** the `checks` parameter of `GET /api/models/:modelId/validation` (workset 3); no new contract. The rules are kept in the browser (`localStorage` `webarchi.validator.rules`), as the grid is.
4. **App-api slice:** none.
5. **Mock/fixture slice:** the MSW handler answers only the asked checks (workset 4).
6. **GUI slice:** below.
7. **Validation and commit summary:** below.

## Main changes

- **`apps/web/src/workbench/validator/rules.ts`:** the rules that are on, every rule by default; the rules that are off are kept, so a rule that a later version adds is on; a store that the panel follows.
- **`apps/web/src/workbench/validator/ValidatorPreferences.tsx`:** the dialog, on `ConfirmDialog`.
- **`ValidatorPanel.tsx`:** Preferences... in the toolbar and the context menu; the validation asks for the rules that are on when it runs; no request and a message when every rule is off.
- **The i18n catalogue:** the labels of Archi's preference page.
- **Tests:** `apps/web/test/validator.test.tsx` (the defaults and what is kept, the dialog's rules in Archi's order, only the rules that are on asked at the next Validate, Restore Defaults, and every rule off); `tests/gui/specs/validator.spec.ts` (only Empty views on gives one advice, kept after a reload, and Restore Defaults; the export through Archi's checker).
- **`THIRD_PARTY_NOTICES.md`:** the rebuilt preference page.

## Archi source files

Archi's own code (MIT): `com.archimatetool.hammer/src/com/archimatetool/hammer/preferences/ValidatorPreferencePage.java`, `PreferenceInitializer.java`, `IPreferenceConstants.java`, and `messages.properties`. Rebuilt in React, nothing ported.

## Deviations from Archi

- The rules are kept per browser, as the grid is, until the preferences dialog of the backlog; Archi keeps them in Eclipse's preference store of the workspace.
- The dialog has the page's own buttons (Restore Defaults, OK, Cancel); Archi's page sits in its Preferences dialog with Apply.
- With every rule off the panel asks nothing and says so; Archi validates and shows OK.

## Validation

- **`pnpm check`:** passed: 2024 tests in 166 files and the 7 performance budgets.
- **GUI:** `tests/gui/specs/validator.spec.ts` passed (2 tests) on a rebuilt smoke stack.
- **Smoke tests:** not affected: no contract changes.
- **Preview:** rolled out after this workset.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- The preferences dialog of the backlog takes these rules in when it comes.
