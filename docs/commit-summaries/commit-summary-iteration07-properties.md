# Commit summary: iteration 7, the properties panel

## Scope

Workset 7 of iteration 7, on the branch `iteration07`: the Properties panel of the workbench, read-only, following the GUI slice protocol (development agreements §11).

- **Screen intent.** See the properties of what is selected, as Archi's Properties view shows them, and go from a concept to its relations and views.
- **Information architecture:**
  - a title with the icon and Archi's text of the selection;
  - the tabs Main, Properties, and Analysis on the left, as Eclipse's tabbed property sheet. Each selection shows the tabs that apply to it.
- **Contract matrix:**

| Need | Contract | Status |
| --- | --- | --- |
| Model: name, file, purpose, properties | `GET /api/models/{modelId}` | iteration 5 |
| Folder: name, documentation, properties | `GET /api/models/{modelId}/tree/{folderId}` | workset 3 |
| Concept: name, documentation, properties, specialization, access type, directed, strength, junction type, ends | `GET /api/models/{modelId}/concepts/{conceptId}` | iteration 5 |
| "Model Relations", with the italics of unused relationships | `…/concepts/{conceptId}/relations` | iteration 5; **`usedInViews` of each relationship added** |
| "Used in Views" | `…/concepts/{conceptId}/views` | iteration 5 |
| View: name, documentation, viewpoint, properties | `GET /api/models/{modelId}/views/{viewId}` | iteration 5, its in-memory view |
| Show an item of the analysis in the tree | **`GET /api/models/{modelId}/tree-path/{objectId}`** | **new** |

- **Mock/fixture slice.** The fixtures are recorded again:
  - the relations now carry `usedInViews`;
  - the tree paths of the recorded concepts, their relationships and views, and the Layered View.
- **GUI slice.** The Properties panel replaces its placeholder.

## Archi sources

All rebuilt, no code ported. In `archi-master/com.archimatetool.editor/src/com/archimatetool/editor/propertysections/`:

- **The title:** `PropertiesLabelProvider`. For a concept it is "name (Type)", or the type; a relationship adds "(source - target)"; anything else shows its label.
- **The tabs and their sections** come from the editor's `plugin.xml`, with the sections' `Filter`s:
  - **Main** of the model: `ArchimateModelSection` (name, file, purpose);
  - **Main** of a folder: `FolderSection`;
  - **Main** of a concept:
    - `ArchimateConceptSection` and `SpecializationSection`;
    - `AccessRelationshipSection`, `AssociationRelationshipSection`, `InfluenceRelationshipSection`, and `JunctionTypeSection`;
  - **Main** of a view: `DiagramModelSection` and `ViewpointSection` (ArchiMate views only);
  - **Properties:** `UserPropertiesSection`;
  - **Analysis:** `UsedInRelationshipsSection` and `UsedInViewsSection`, for concepts.
- **The fields:** `AbstractNameDocumentationSection` and the labels of `messages.properties`.
- **Documentation and purpose:** `MarkdownControl`. It starts as text (`MARKDOWN_MODE` 0) and switches to the rendered Markdown; the choice holds for every documentation. The Markdown follows `MarkdownConverter` of `com.archimatetool.markdown`: CommonMark with autolinks, inserted text, strikethrough, and tables.
- **"Model Relations":**
  - each relation is "label (source - target)" with the relationship's icon;
  - it is in italics when no view shows it;
  - a double click selects it in the model tree (`setSelection(…, true)`).
- **"Used in Views":** each view has Archi's view icon, the same for every kind of view.

### Deviations from Archi

- **Read-only.** The fields are read-only text fields: they can be selected and copied.
- **The HTML in documentation is sanitised** with DOMPurify, and links open in a new tab. Archi's embedded browser shows the HTML as it is and opens links inside itself. The Markdown is rendered by markdown-it, not commonmark-java.
- **The mode button of the documentation** reads "Preview" and "Text", not Archi's "View" and "Edit". Nothing is edited here.
- **"Used in Views": a double click shows the view in the model tree for now.** Archi opens the view and selects the concept in it; that comes with the views in the editor area in workset 8.
- **No tooltips with the folder path** in the analysis lists. They would need the path of every item up front.
- **The chosen tab** is kept per workbench, as Eclipse keeps it per property sheet.

## Main changes

- **`apps/app-api/src/models/reader.ts`:**
  - `relations`: each relationship tells whether a view shows it. This is one more search, in parallel with the ends, for 4 calls instead of 3;
  - `treePath` (new): the object by its Archi ID, then one read per folder above it to the model. An unknown object gives `ObjectNotFound`.
- **`apps/app-api/src/models/read-contract.ts`:** `Relation.relationship.usedInViews`, `ObjectParams`, and `TreePathResponse`.
- **`apps/app-api/src/routes/read-models.ts`:** `GET /api/models/{modelId}/tree-path/{objectId}`, and `ObjectNotFound` as 404.
- **`packages/app-api-client`:** regenerated, with `TreePathResponse`, `Relation`, and `ViewRef`.
- **`apps/web/src/workbench/properties/`:**
  - `PropertiesPanel.tsx`: the title, the vertical tabs (arrow keys move between them), and a sheet per kind of selection, each from its read models;
  - `sections.tsx`:
    - the fields;
    - the documentation with its Markdown preview, kept per browser;
    - the properties table;
    - the analysis lists. A double click or Enter shows the item in the tree, through `tree-path` and the workbench's `reveal`; the panel then follows the tree's selection, as in Archi.
- **`apps/web/src/markdown.ts`:**
  - markdown-it 15 with linkify and `markdown-it-ins`, sanitised by DOMPurify 3;
  - links open in a new tab with `noopener noreferrer`;
  - it loads only when a preview is asked for: a chunk of its own (127 kB, 52 kB gzipped).
- **`apps/web/src/api/queries.ts`:** the queries of concepts, relations, views, the view, and the tree path.
- **`apps/web/src/types/markdown-it-ins.d.ts`:** the types of the plugin.
- **New dependencies of `apps/web`:**
  - `markdown-it` `^15.0.2` and `markdown-it-ins` `^4.0.0` (MIT);
  - `dompurify` `^3.4.16` (MPL-2.0 or Apache-2.0);
  - for the tests: `jsdom` `^30.1.2` (MIT).
- **Tests:**
  - **`apps/app-api/test/reader.test.ts`:**
    - `usedInViews` of every relation against the file;
    - the tree path of every folder, concept, and view against the file, with its calls;
    - unknown objects and models.
  - **`apps/app-api/test/read-routes.test.ts`** and **`health.test.ts`:** the new route.
  - **`apps/web/test/properties.test.tsx`:**
    - no selection;
    - the model, a folder, a concept with its title and analysis, and a relationship with its ends;
    - a view's viewpoint;
    - an unused relation in italics;
    - documentation as text and as Markdown, with the choice kept;
    - the tab kept across selections;
    - a relation shown in the tree on a double click, with the panel following;
    - a read that fails.
  - **`apps/web/test/markdown.test.ts`** (jsdom): Archi's Markdown extensions, and the sanitising of scripts, event handlers, and `javascript:` links.
  - **`apps/web/test/workbench.test.tsx`:**
    - the model's heading is level 1, since the properties title is a heading too;
    - the tree's offset height is stubbed;
    - the layout test waits for the tree's reads before it closes the workbench.
  - **`apps/web/test/render.tsx`:** cancels the reads still under way after each test.
  - **`tests/integration/read-smoke.mjs`,** on the demo model and the kitchen sink:
    - `usedInViews` of every relation;
    - the tree path of every folder, concept, and view.
- **`scripts/record-web-fixtures.mjs`:** the tree paths; the fixtures are recorded again.
- **Documentation:**
  - `docs/adr/0011-read-models-over-healthydata.md`: the calls of the relations and of the new route;
  - `docs/testing.md`: the read smoke, and the test notes (cancelled reads, stubbed heights, Markdown in jsdom);
  - `THIRD_PARTY_NOTICES.md`: the rebuilt property sections and Markdown;
  - `docs/todo.md`: workset 7 done.

## Choices

- **A route for the tree path** instead of a path in every read model:
  - only the items that are opened need it;
  - it costs one read per folder level.
- **The panel reads the whole view** for a view's properties. Its in-memory view holds the documentation, properties, and viewpoint; the editor tabs of workset 8 reuse the same cached read.
- **jsdom only for the Markdown test.** happy-dom stays the environment of the component tests; DOMPurify needs a DOM it supports.

## Validation

- **App-api:** 137 tests.
- **Web:** 43 tests, three runs in a row without failures.
- **In the browser,** headless Chromium against the smoke stack through the dev server, light and dark:
  - the title "Client (Business Actor)" with its tabs;
  - the analysis of Client;
  - a double click on "Assignment relation (Client - Insurant)", which opened Relations > Business > Actors, selected the relationship, and scrolled to it; the panel followed with "Assignment relation (Client - Insurant)";
  - the Main tab of the Layered View with its viewpoint "Layered".
- **`pnpm check`:** passed with 837 tests:
  - the generate check;
  - typecheck, lint, and format;
  - dependency rules (254 modules);
  - tests and performance.
- **Integration smoke:** 42/42 steps passed on a fresh smoke stack, with HealthyData at `main` `a896b3c` (`pnpm healthydata:check`: preview and test OK).
  - The demo model:
    - the relations of its 296 concepts (at most 4 calls);
    - the tree paths of its 339 objects (at most 4 calls).
  - The kitchen sink: 97 concepts, 124 objects (at most 3 calls).
- **Build:**
  - the workbench chunk is 461 kB (111 kB gzipped; 452 kB before);
  - the Markdown chunk loads on demand.
  - The first build carried markdown-it and DOMPurify in the workbench chunk (588 kB); they now load lazily. After that change the web tests, typecheck, lint, format, and dependency rules ran again.
- **Preview:** updated with `pnpm stack:preview:update` after the last change; install profile `demo` and its data kept.
- **HealthyData:** `main` `a896b3c`.

## Known limitations and follow-up work

- **"Used in Views"** opens the view in workset 8.
- **The Hints panel** follows in workset 9.
- **Not yet shown:**
  - the properties of a diagram component;
  - the Appearance, Label, Figure, and Image tabs.
  - They come with the selection in views (workset 8) and the editing iterations.
- **Archi's preference to use label expressions** in the analysis tables waits for the label expressions of iteration 8.
