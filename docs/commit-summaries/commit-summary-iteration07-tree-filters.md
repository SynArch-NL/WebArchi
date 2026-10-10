# Commit summary: iteration 7, the tree filters

## Scope

Workset 6 of iteration 7, on the branch `iteration07`: Archi's search filter and viewpoint filter in the model tree, following the GUI slice protocol (development agreements §11).

- **Screen intent:**
  - find and filter in the model tree as with Archi's search bar;
  - see which concepts the viewpoint of the active view does not allow.
- **Contract matrix.** The search of iteration 5, with its limit and count from workset 3, did most of Archi's `SearchFilter`. This workset adds what the search bar still needed:
  - regular expressions;
  - "Show All Folders";
  - an answer in the order of the tree, with the path of every folder, so that the filtered tree can be built from it;
  - the property keys of the model, for "Properties...".
- **Mock/fixture slice.** The fixtures are recorded again with five searches of the filter and the property keys. The typed fixtures had failed the typecheck on the changed search contract, as they are meant to.
- **GUI slice:**
  - the search toggle and search bar of the Models panel, with the filter options, and the filtered tree;
  - the grey of the viewpoint filter.

## Archi sources

All rebuilt, no code ported:

- **`archi-master/com.archimatetool.editor/src/com/archimatetool/editor/views/tree/search/SearchFilter.java`:**
  - the criteria, already in the app-api's search;
  - its regular expressions (`matchesRegexString`, `find`);
  - `isFiltering`;
  - `isElementVisible`: a folder shows with matches below it, or always with "Show All Folders".
- **`…/views/tree/search/SearchWidget.java`:**
  - **the menu:** the filter options in the order of its drop-down menu, the concept submenus per layer with their separators, and the specializations sorted elements first;
  - **Properties:** the property keys of `getAllUniquePropertyKeys` (each once, not blank after Java's `trim`, sorted by `compareToIgnoreCase`);
  - **Reset Filters;**
  - **typing:** the search waits 600 ms after typing (`TIMER_DELAY`, `TREE_SEARCH_AUTO` on by default);
  - **while filtering:** every folder is open (`refreshTree`);
  - **closing:** the selection is shown in the whole tree (`close`);
  - the texts of its `messages.properties`.
- **`…/views/tree/TreeModelViewer.java`:**
  - while searching, a match is bold (`getFont`);
  - the order of the tree, which the search now answers.
- **`…/views/tree/TreeViewpointFilterProvider.java`:**
  - an element whose type the viewpoint of the active ArchiMate view does not allow is grey (128, 128, 128);
  - so is a relationship whose source or target type it does not allow; the type of the relationship itself does not count;
  - on by default (`VIEWPOINTS_FILTER_MODEL_TREE`).

### Deviations from Archi

- **Regular expressions use RE2 syntax** (`re2js` 2.8, MIT, pure JavaScript), not Java's:
  - RE2 matches in linear time, so no expression from a request can hold the app-api up. That was why iteration 5 left them out;
  - it has no backreferences and lookaround; the app-api refuses such an expression as invalid, with RE2's reason;
  - case is ignored for all Unicode letters, where Java's `CASE_INSENSITIVE` without `UNICODE_CASE` ignores it for ASCII only.
- **An invalid expression is refused (400 `InvalidSearch`),** and the filtered tree shows the reason. Archi shows no matches and colours the field red.
- **The submenus of Archi's drop-down are groups that open in place.** That includes the dialog of "Properties...", whose keys are read when the group opens.
- **The property keys are those of the open model.** Archi lists those of every open model; the workbench holds one.
- **The active view** is set by the editor tabs of workset 8. Until then nothing sets it, and the component tests set it themselves.

## Main changes

- **`apps/app-api/src/models/reader.ts`:**
  - **ordering:** the search builds the filtered tree, sorts each folder's contents with core's `compareTreeNodes` (then by ID), and answers the matches and folders depth first. That is the order the tree shows them in; the limit keeps the first;
  - **folders:** `folders` holds every folder of the filtered tree, each with its `path`: those above the matches answered and those among them, or every folder with `allFolders`;
  - **regular expressions:** `regex` matches the text with RE2. The expression is checked without flags first, so that a refusal quotes it as typed;
  - **property keys:** the new `propertyKeys`, one search of the model's `Property` objects. It answers the keys each once, not blank after Java's `trim`, and sorted as Java's `compareToIgnoreCase`.
- **`apps/app-api/src/models/read-contract.ts`:**
  - `SearchQuery.regex` and `allFolders`;
  - `SearchResponse` with `SearchNode` (a tree node with its `path`) for matches and folders;
  - `PropertyKeysResponse`.
- **`apps/app-api/src/routes/read-models.ts`:** the criteria, and `GET /api/models/{modelId}/property-keys`.
- **`packages/app-api-client`:** regenerated, with `SearchNode` and `PropertyKeysResponse`.
- **`apps/web/src/workbench/tree/`:**
  - `filter.ts`: the choices of the filter, `isFiltering` as in Archi, the query of the search in a fixed order, and the submenus of concept types from core's categories;
  - `SearchBar.tsx`: the field and the filter options;
  - `FilteredTree.tsx`: the filtered tree from the search's answer, with headless-tree's synchronous loader, every folder open, the matches bold, and the messages for searching, no matches, a cut-off answer, and a refusal;
  - `TreePanel.tsx`: the search toggle, the delay after typing, Enter to search at once, and closing, which shows the item selected while filtering in the whole tree. The whole tree stays mounted and keeps its open folders;
  - `TreeRows.tsx` (from `ModelTree.tsx`): the rows, mouse, and keys that both trees share, with the bold and the grey;
  - `ModelTree.tsx`: reveals an item. Its folders open, it is selected, and once its row exists, it is scrolled to;
  - `items.ts`: `isOutsideViewpoint`.
- **`apps/web/src/workbench/WorkbenchContext.tsx`:**
  - the active view, which the viewpoint filter follows;
  - `reveal`, which the analysis and the views of worksets 7 and 8 will use too.
- **`apps/web/src/api/queries.ts`:** `searchQuery` (the query passes as the filter built it) and `propertyKeysQuery`.
- **`apps/web/src/i18n/en.ts`, `styles.css`:** the texts of the search, and a token for Archi's grey.
- **Tests:**
  - **`apps/app-api/test/reader.test.ts`:**
    - the matches and folders in the order of the whole tree, depth first, with the reads of the folders as the oracle;
    - regular expressions with and without match case, an invalid one, and lookaround;
    - every folder, and a folder that matches;
    - the property keys.
  - **`apps/app-api/test/read-routes.test.ts`:** the new parameters, an invalid expression, and the property keys with their calls.
  - **`apps/web/test/search.test.tsx`:**
    - `isFiltering` and the queries;
    - the filtered tree against the recorded answers, with the selection kept;
    - Enter and "Show All Folders";
    - the type menus and Reset Filters;
    - the property keys, read only when their group opens;
    - a refused search, and a cut-off answer;
    - the chosen item shown in the whole tree after closing;
    - the viewpoint grey of a process, an actor, and two relationships, and none without an active view or viewpoint.
  - **`tests/integration/read-smoke.mjs`,** on the demo model and the kitchen sink:
    - the order of the matches and of the folders against the tree of the file;
    - a regular expression with every folder;
    - the property keys against every property in the file.
- **`scripts/record-web-fixtures.mjs`:** the searches of the filter and the property keys; `apps/web/test/fixtures/archisurance.ts` is recorded again.
- **Documentation:**
  - `docs/adr/0011-read-models-over-healthydata.md`: the new route and its calls;
  - `docs/testing.md`: the read smoke;
  - `THIRD_PARTY_NOTICES.md`: the rebuilt search and viewpoint filter;
  - `docs/todo.md`: workset 6 done.

## Validation

- **App-api:** 135 tests.
- **Web:** 30 component tests. The web tests passed three times in a row, with no flaky failures.
- **`pnpm check`:** passed with 822 tests:
  - the generate check, including the app-api client and the icons;
  - typecheck, lint, and format;
  - dependency rules (247 modules);
  - tests and performance.
- **Build:**
  - the workbench chunk is 452 kB (108 kB gzipped; 442 kB before);
  - the main chunk is 323 kB.
- **In the browser,** against the smoke stack through the dev server, driven through the DevTools protocol, light and dark:
  - the search "customer" in the order of the tree;
  - the option menu with Archi's icons;
  - the type filter, and a regular expression with its refusal;
  - closing the search, which showed Business > Information > Customer File selected in the whole tree.
- **Integration smoke:** 40/40 steps passed on a fresh smoke stack, with HealthyData at `main` `a896b3c` (`pnpm healthydata:check`: preview and test OK).
  - **The demo model:**
    - the search in tree order found 143 matches in 26 calls;
    - the regular expression found 80;
    - it has no property keys (2 calls).
  - **The kitchen sink:**
    - 59 matches;
    - 31 by the regular expression;
    - 7 property keys (1 call).
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a896b3c`.

## Known limitations and follow-up work

- **The viewpoint filter has nothing to follow until workset 8.** The editor tabs set the active view there.
- **Archi's preferences are not yet editable:**
  - the search waits after typing (`TREE_SEARCH_AUTO` is on);
  - the viewpoint filter is on.
- **The menu of filter options scrolls inside the tree panel** when the panel is short.
- **The tree's text and order ignore label expressions on folders,** in the search too. That follows with iteration 8 (backlog).
