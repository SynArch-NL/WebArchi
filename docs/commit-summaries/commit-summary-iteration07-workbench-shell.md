# Commit summary: iteration 7, the workbench shell

## Scope

Workset 4 of iteration 7, on the branch `iteration07`: the shell of the web app's workbench, following the GUI slice protocol (development agreements §11).

- **Screen intent.** Two screens:
  - the model library: the stored models, with import and export of `.archimate`;
  - the workbench of a model: Archi's familiar layout of dockable panels.
- **Information architecture.** The library is the start screen (`#/`). A model opens in its workbench (`#/models/{modelId}`), and "All models" leads back. The workbench has five panels:
  - Models (the model tree) with the outline below it, on the left;
  - Views (the editor area) with the properties below it, in the middle;
  - Hints, on the right.
- **Contract matrix and app-api slice.** These are the contracts of workset 3. This workset adds none.
- **Mock/fixture slice.** Recorded answers of the app-api with MSW handlers.
- **GUI slice.** The library, and the workbench with placeholder panels. Worksets 5 to 9 fill the panels.

## Archi sources

- **The panel layout** follows `createInitialLayout` of `archi-master/com.archimatetool.editor/src/com/archimatetool/editor/perspectives/MainPerspective.java`, rebuilt with dockview:
  - the tree on the left, at 23%;
  - the outline below the tree;
  - the properties below the editor area.
- **Deviations from Archi:**
  - The hints are visible on the right from the start; Archi opens them on request. The hints panel is part of what iteration 7 shows.
  - The navigator is not part of iteration 7, and has no panel yet.
- No code was ported.

## Main changes

- **`apps/web`, new dependencies:**
  - `dockview-react` 8.4.1, the React package of dockview 8;
  - `@tanstack/react-query` 5;
  - `i18next` 26 and `react-i18next` 17;
  - the workspace package `@webarchi/app-api-client`;
  - for the tests: `msw` 3, `@testing-library/react` 16 with `@testing-library/dom`, and `happy-dom` 20.
- **`src/i18n/`:**
  - `en.ts` is the English catalogue, the only source of the GUI's texts;
  - `index.ts` starts i18next synchronously and types the keys.
  - Decision G is proposed for ADR-0013 at the iteration close.
- **`src/api/queries.ts`:**
  - TanStack Query over the typed client: `useModels`, `useModel`, and the export URL;
  - `useImportModel` sends the file as `application/octet-stream` with `fileName` and refreshes the list afterwards;
  - an `ImportError` carries the problems of the file.
- **`src/routing.ts`:** the hash routes `#/` and `#/models/{modelId}`, with `useRoute` and `navigate`.
- **`src/library/ModelLibrary.tsx`** (with CSS module), the start screen:
  - the table of models: name, source, import time, and the actions Open and Export (a download link to `/api/models/{modelId}/export`);
  - the loading, empty, and error states;
  - the import button, which opens the new model, or shows why the import was refused, with the problems of the file;
  - the status panel of the app-api and HealthyData (`src/StatusPanel.tsx`), through TanStack Query.
  - On a screen narrower than 640 px every model becomes a block, so that nothing scrolls sideways.
- **`src/workbench/`:**
  - `Workbench.tsx` holds the header (all models, the model's name, and "Reset layout") and the dockview area, in light or dark theme after the browser's preference. The workbench and dockview load only when a model opens (a separate chunk);
  - `layout.ts` holds the default layout. The user's layout is kept per browser in `localStorage`, guarded against missing or blocked storage. A saved layout that no longer fits falls back to the default, and the titles always come from the catalogue;
  - `panels.tsx` holds the five panels, for now with the text of what follows;
  - `WorkbenchContext.tsx` holds the model and the selection that the panels of worksets 5 to 9 share.
- **`src/App.tsx`, `src/main.tsx`, `src/styles.css`:**
  - the two screens, with i18n and the query client;
  - the tokens (accent, selection) in light and dark theme;
  - the old landing page is gone.
- **`packages/app-api-client/src/index.ts`:** the named types of the import (`ImportResponse`, `ImportErrorResponse`).
- **`apps/web/Dockerfile`:** copies `packages/app-api-client` for the install and the build.
- **Fixtures and tests:**
  - **`scripts/record-web-fixtures.mjs`** (new) records real answers of the smoke stack's app-api for the demo model into `apps/web/test/fixtures/archisurance.ts`, typed by the client's types:
    - the list, the model, the tree, and all 26 folders;
    - three concepts and a relationship, with their relations and views;
    - the Layered View (`4056`);
    - five searches.
  - `apps/web/test/mocks/handlers.ts` answers the read routes from the fixtures, with the app-api's error shape for what they do not hold.
  - `apps/web/test/render.tsx` renders with i18n, a fresh query client, and the MSW server. A request without a handler fails the test.
  - `apps/web/test/library.test.tsx` covers:
    - the list with its open and export links;
    - the empty state, and the error state with the app-api's reason;
    - an import that sends the file and opens the new model;
    - a refused import, with the problems of the file.
  - `apps/web/test/workbench.test.tsx` covers:
    - the model's name and the five panels;
    - a closed panel that stays closed after a reload, and the reset that brings it back;
    - a saved layout that no longer fits;
    - a model that does not exist.
- **Documentation:**
  - `docs/testing.md`: the component tests, MSW, and the frozen fixtures.
  - `docs/todo.md`: workset 4 is done, and the next step is set. The backlog item on the search limit is removed, since workset 3 resolved it.

## Choices

- **Hash routes** instead of a router library. Two screens do not need one, nginx needs no fallback for deep links, and a later router can replace `routing.ts` without changing the screens.
- **The import uses `fetch` directly,** not the typed client. openapi-fetch serialises the body as JSON, while the import route takes the raw bytes of the file. The response types still come from the client.
- **Real answers as fixtures** instead of hand-written ones. They have the exact shape and content of the app-api for Archisurance, and the typecheck fails when the contract no longer fits them.
- **The dockview CSS** (128 kB, 11 kB gzipped) ships with the workbench chunk. The library loads without it.

## Validation

- **Component tests:** 16 tests in `apps/web` (12 before).
- **`pnpm check`:** passed with 796 tests. It covers the generate check, typecheck, lint, format, dependency rules, tests, and performance.
- **Build:**
  - the main chunk is 321 kB (101 kB gzipped);
  - the workbench chunk is 390 kB (90 kB gzipped).
- **Integration smoke:** 37/37 steps passed on a fresh smoke stack. HealthyData ran at `main` `a896b3c` (`pnpm healthydata:check`: preview and test OK). The web image builds with the client package.
- **Visual check,** in headless Chromium against the smoke stack's web image and the dev server:
  - the library and the workbench on desktop, light and dark;
  - the library on a mobile viewport (390 px), light and dark. Before the narrow layout it scrolled sideways; now it does not;
  - the error states are covered by the component tests.
- **Preview:** updated with `pnpm stack:preview:update`, twice, the second time with the narrow layout. The install profile `demo` and the data were kept.
- **HealthyData:** `main` `a896b3c`.

## Known limitations and follow-up work

- **The panels are placeholders,** filled in worksets 5 to 9:
  - the tree;
  - the filters;
  - the properties;
  - views in the editor area, with the outline;
  - the hints.
- **The workbench is built for desktop,** as the plan's acceptance asks: on a phone the panels are cramped.
- **The table of the library loses its table semantics** on a narrow screen in some browsers, because its rows become blocks there. The links keep their accessible names.
- **No Playwright tests yet;** they follow in workset 10.
