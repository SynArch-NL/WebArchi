# Commit summary: the editing package, the client side of editing for any shell

## Scope

Branch `refactor/editing-package` from `main` at `e318651`. On 2026-10-26 the user asked whether every action of the web app can also be driven through the app-api, with a second shell on the same functionality in mind. It can: every edit is an operation of `POST /api/models/:modelId/operations` (ADR-0014), every read a read model, and the web app sends operations, never triples (AGENTS.md). What a second shell would have to build again was the client side of that protocol, which lived in `apps/web` as plain TypeScript without React: the operations transport with the versions an edit expects, the command stack, the own versions, and the plans of the editor's gestures. On 2026-10-28 the user decided to prepare for a second shell now and to build it after HealthyData's security worksets and end-user authentication (iteration 20), and asked for this extraction first.

This workset moves that logic into the new package `packages/editing` (`@webarchi/editing`), framework-independent, so that any shell builds on it. It is a refactor without a change of behaviour: no contract, fixture, flow, or text changes.

## Changes

- **`packages/editing`** (new): `package.json` (depends on `app-api-client`, `core`, `diagram`, and `notation`; dev `fast-check`, `vitest`), the TypeScript project references as `packages/diagram` has them (the DOM library, as `packages/app-api-client` has it, for the fetch types of the app-api client that the package's program includes; no Node types in `src`; corrected by the review fixes, which also take the only type of the DOM out of the package's own code), and `src/index.ts`, which exports every module:
  - `operations.ts` (from `apps/web/src/editing/operations.ts`): `OperationFailure`, `applyOperation`, `readVersions`, `readExpected`, and `readCurrent`. The app-api client (`AppApi` of `@webarchi/app-api-client`) is passed in, and the model's details come through `EditingReads.model`, a read that the shell makes through its own cache; before, the module imported the web's client and TanStack query client directly.
  - `command-stack.ts`, `own-versions.ts`, `targets.ts`, and `text.ts` (from `apps/web/src/editing/`), unchanged.
  - `arm.ts`, `tree-drop.ts`, `draw-connection.ts`, `connection-rules.ts`, `direct-edit.ts`, and `position.ts` (from `apps/web/src/workbench/views/`), unchanged.
  - `copy-paste.ts` (from `apps/web/src/workbench/views/copyPaste.ts`): `canCopySelection`, `canPasteInto`, `pasteOf`, and `cutTargets`, with the types `HeldCopy` and `Point` (the latter the notation's) that the web's clipboard defined; the answer that Paste Special keeps per browser stays in the web app.
  - `tree-filter.ts` (from `apps/web/src/workbench/tree/filter.ts`), `component-in.ts` (from `apps/web/src/workbench/componentIn.ts`), and `property-rows.ts` (from `apps/web/src/workbench/properties/propertyRows.ts`), unchanged.
- **`apps/web`:**
  - `src/editing/operations.ts` is now the web's adapter with the same exports and signatures as before: it binds the web's app-api client and reads the model's details through the query client with `uncancelled`, as the module did itself. Its twelve callers are unchanged.
  - `src/workbench/views/pasteSpecial.ts` (new) holds `lastPasteSpecial` and `rememberPasteSpecial` (the browser's storage).
  - `src/workbench/clipboard.ts` takes `HeldCopy` from the package and `Point` from the notation.
  - The imports of `EditingContext.tsx`, `ViewEditor.tsx`, `PropertiesTab.tsx`, `edits.ts`, `sections.tsx`, `inlineRename.ts`, `move.tsx`, `viewFind.ts`, `magicConnector.ts`, `ArmDialog.tsx`, `SearchBar.tsx`, and `TreePanel.tsx` come from `@webarchi/editing`; `package.json` depends on it; `Dockerfile` copies the package into the web image.
- **Tests:** the tests of the moved modules move with them to `packages/editing/test` (`command-stack`, `own-versions`, `draw-connection`, `property-rows`, unchanged but for their imports). `arm.test.tsx` is split: the plan and the operations (eight tests) go to `packages/editing/test/arm.test.ts`, the dialog (three tests) stays. `copyPaste.test.ts` is split: copying and pasting (seven tests) go to `packages/editing/test/copy-paste.test.ts`, the clipboard and Paste Special (six tests) stay as `apps/web/test/clipboard.test.ts`. The counts before and after are equal. The tests of the drop plan, direct editing, and order and position stay in `apps/web/test`, as they run on the recorded answers of the app-api (`test/fixtures/archisurance.ts`), which the web app records; they import the package.
- **Rules:** `.dependency-cruiser.cjs` adds the package to `web-no-node-builtins` and gets `editing-framework-free` (no `react`, `react-dom`, `react-i18next`, `i18next`, `@tanstack`, or `dockview-react` from the package); `eslint.config.mjs` forbids the browser globals (`window`, `document`, `navigator`, `localStorage`, `sessionStorage`, `location`, `history`) in `packages/editing/src`.
- **Documentation:** `docs/development-agreements.md` (§2 the shared packages, §5 the layout, which now names every package), `README.md` (the layout), `docs/testing.md` (where the editing tests are), `THIRD_PARTY_NOTICES.md` (the paths of `tree-filter.ts` and `property-rows.ts`), `docs/todo.md` (the workset, the decision of 2026-10-28, and the backlog of what the web app keeps that a second shell would need too).

No Archi source was ported; the moved modules keep their header comments, which name the Archi classes they follow.

## What stays in the web app, deliberately

- `magicConnector.ts`: it builds the entries of the web's context menu (`MenuEntry`) with their labels; the rules it applies come from `core`.
- `validation.ts`: it words the Validator's issues with the i18n catalogue of the web.
- `imageChoice.ts`, `exportView.ts`, `templates/thumbnails.ts`, the exchange dialogs and their URL builders: they use the browser (`File`, canvas, downloads, the remembered options).
- `viewFind.ts` and `treeFind.ts`: React hooks.
- `api/queries.ts`: the read models as TanStack queries, the shell's cache.

The backlog in `docs/todo.md` lists them for the second shell.

## Validation

HealthyData `main` `1c25f37` (the merge of its phase 2, #45) for the stack run.

- `pnpm check` (generate:check, typecheck, lint, format:check, depcruise, test, test:performance): green; 198 test files with 2,390 tests, and 4 performance files with 10 tests; no dependency violations over 606 modules
- `pnpm build`: green (the web bundle builds against the package)
- The GUI suite on the smoke stack rebuilt from this branch (`pnpm stack:test:up`, `pnpm healthydata:check`, `pnpm test:gui`): 104 passed in 17.4 minutes, on a smoke stack whose web image was rebuilt from this branch (`apps/web/Dockerfile` with the package) and whose HealthyData is `origin/main` `1c25f37` (`pnpm healthydata:check`)
- The integration smoke suite was not run: the app-api, the contracts, and the fixtures are untouched.
- The preview was not updated: the rollouts of W5d and W6 to the preview wait for the user's approval (`docs/todo.md`, "Waiting for the user"), and `pnpm stack:preview:update` would carry them along. The web's change is a refactor without a change of behaviour; the preview gets it with the next approved update.

## Known limitations and follow-up work

- The package's tests of the drop plan, direct editing, and order and position run from `apps/web/test`, on the web app's recorded fixtures. Recorded answers of the app-api for the package itself would let it stand alone.
- The texts of Archi that a shell shows (`apps/web/src/i18n/en.ts`) and the labels of the Magic Connector's menus stay with the web app; a second shell would share them through a package of their own.
- The export of a view as an image and the template thumbnails are drawn in the browser; a route of the app-api on the notation's `sceneSvgDocument` would serve every shell.
- The app-api has no CORS setting; a shell on another origin needs the same `/api` proxy or that setting.
