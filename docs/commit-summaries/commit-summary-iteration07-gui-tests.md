# Commit summary: iteration 7, the GUI tests

## Scope

Workset 10 of iteration 7, on the branch `iteration07`: GUI tests of the workbench with Playwright on desktop Chromium, against the web of the smoke stack. They cover the flows of iteration 7, the visual check of `docs/testing.md` as screenshots, a smoke step for the workbench's script, and the GUI tests in CI.

## Main changes

- **`tests/gui`** (new workspace package `@webarchi/gui-tests`, `@playwright/test` `~1.63.0`):
  - **`playwright.config.ts`:**
    - desktop Chromium at 1440×900, one worker, no retries;
    - the base URL of the smoke web (5274, or `WEBARCHI_SMOKE_WEB_URL`);
    - an optional `WEBARCHI_CHROMIUM` instead of Playwright's own browser;
    - the report in `test-results/gui-report/`, with traces and screenshots of failures in `test-results/gui/`.
  - **`global-setup.ts`:** the web answers and the demo model is stored, or the run stops with what to do.
  - **`support.ts`:** the workbench of the demo model, tree rows by text and level, folders opened by double click, the tabs of the properties panel, and the figures and drawing group of an open view.
  - **`specs/library.spec.ts`:**
    - the list;
    - the export, whose download is an `.archimate` file with `<archimate:model`;
    - opening and going back;
    - the import of the kitchen sink, which opens the new model.
  - **`specs/tree.spec.ts`:**
    - the top-level folders in Archi's order;
    - a loaded icon;
    - the arrow keys;
    - the hints of a viewpoint and a concept type.
  - **`specs/search.spec.ts`:**
    - the matches in bold under open folders, and only those;
    - a type filter from the Business menu;
    - a regular expression and the refusal of an invalid one;
    - the chosen item shown in the whole tree when the search closes.
  - **`specs/properties.spec.ts`:**
    - the model's purpose;
    - the tab kept from the model to a view;
    - the viewpoint;
    - the analysis of Client, and a relation shown in the tree on a double click.
  - **`specs/views.spec.ts`:**
    - opening from the tree;
    - a press that selects with eight handles while the tree stays unlinked;
    - "Link to Editor" both ways;
    - "Used in Views" opening the view with Client selected;
    - the outline moving the view;
    - the viewpoint grey of a process, not of an actor, with the Organisation Structure View active.
  - **`specs/visual.spec.ts`:**
    - the library, and the workbench with a view and a selection, in light and dark theme, as screenshots attached to the report;
    - the library on a phone (390 px), with no horizontal scrolling.
- **`package.json`:** `pnpm test:gui`.
- **`pnpm-workspace.yaml`:** the package `tests/gui`.
- **`tests/integration/smoke-suite.mjs`:** the new step "web serves the script of the workbench". It finds the workbench chunk named in the main script and fetches it.
- **`.github/workflows/ci.yml`:** the smoke job installs Playwright's Chromium (`playwright install --with-deps chromium`) and runs `pnpm test:gui` after the smoke suite. `test-results/` with the GUI report is kept as before.
- **`docs/testing.md`:**
  - the GUI layer in the test table, and a section on the GUI tests;
  - the visual check by screenshots;
  - the new smoke step;
  - the CI job;
  - `pnpm test:gui` for visible UI changes.
- **`docs/todo.md`:** workset 10 done, and the next step.

## Choices

- **A workspace package for the GUI tests:**
  - they are TypeScript with their own `tsconfig.json`, so `pnpm typecheck` and the type-aware lint cover them;
  - they stay out of vitest's projects.
- **No retries.** A flaky GUI test is a failure to fix, not to hide.
- **Screenshots are evidence, not golden images.** The rendering of views changes on purpose in iteration 8. Pixel comparison against Archi's own exports comes with the reference exports there.
- **The local browser:**
  - Playwright 1.63 is the newest release older than pnpm's minimum release age (1.64 is three days old);
  - locally, the tests ran with the Chromium already in Playwright's cache (`WEBARCHI_CHROMIUM`, build 1179), so no browser was downloaded;
  - CI installs Playwright's own.

## Validation

- **GUI tests:** 19/19 passed, twice in a row, against the smoke stack.
- **The visual check:** the screenshots of the library and the workbench in light and dark theme, and the library on a phone, looked right.
- **`pnpm check`:** passed with 857 tests:
  - the generate check;
  - typecheck (now with `tests/gui`), lint, and format;
  - dependency rules (270 modules);
  - tests and performance.
- **Integration smoke:** 42/42 steps passed on a fresh smoke stack, with HealthyData at `main` `a896b3c` (`pnpm healthydata:check`: preview and test OK). The new step fetched `/assets/Workbench-vT9u6HdC.js` (665 kB).
- **GUI tests on that fresh stack:** 19/19 passed (46 s).
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a896b3c`.

## Known limitations and follow-up work

- **Desktop Chromium only.** Firefox, WebKit, and touch devices are not tested.
- **The GUI tests in CI run for the first time** with this pull request.
- **The tests read only the demo model and import the kitchen sink.** Editing flows come with the editing iterations.
