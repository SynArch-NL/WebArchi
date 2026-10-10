# Commit summary: iteration 7, the hints panel

## Scope

Workset 9 of iteration 7, on the branch `iteration07`: the Hints panel of the workbench shows Archi's hint of the selected object, following the GUI slice protocol (development agreements §11).

- **Screen intent.** Learn what an ArchiMate concept, a viewpoint, a folder, the model, or a view is while browsing, as in Archi's Hints view.
- **Contract matrix.** No app-api contract. The hints are a static asset, generated from Archi's help plugin into the web app.
- **GUI slice.** The Hints panel replaces its placeholder, the last placeholder of the workbench.

## Archi sources

From `archi-master/com.archimatetool.help/` (MIT):

- **Generated:**
  - the `hints` extensions of `plugin.xml` (109: class name, page, title, and the key of a viewpoint);
  - their titles in `plugin.properties`;
  - the bodies of the pages in `hints/*.html`.
- **Rebuilt:**
  - `getHintForObject` of `src/com/archimatetool/help/hints/HintsView.java`: the hint of an object is found by its class name, with the viewpoint appended for an ArchiMate view (`ArchimateDiagramModel` + `layered`, or the general view hint without a viewpoint);
  - the text style of `hints/style.css`.

### Deviations from Archi

- **The pages are shown as checked HTML,** not in an embedded browser. The generator keeps only text and simple tags without attributes, which is all the pages have; JavaScript, which Archi can enable for hints, has nothing to run.
- **No "Pin" action.** Archi's view can keep a hint while the selection changes.
- **No hints yet** for palette tools and diagram components. They come with the editing iterations and the component selection.
- **An object without a hint shows an empty panel,** as in Archi; a canvas view is one.

## Main changes

- **`scripts/lib/archi-hints.mjs`** and **`scripts/generate-hints.mjs`** (new; `pnpm generate:hints`):
  - they read the registrations, titles, and page bodies;
  - they refuse a page with another tag, an attribute, or a stray `<`, and two hints with one key;
  - they write `apps/web/src/generated/hints.ts` (109 hints, 51 kB).
  - `--check` is part of `pnpm generate:check`.
- **`apps/web/src/workbench/hints/HintsPanel.tsx`** (with CSS module):
  - `hintKey` builds the key of a selection;
  - the panel loads the hints when it first shows one (a chunk of their own) and shows the title with the class icon and the page's body.
- **`Selected` gets the viewpoint of an ArchiMate view.** The tree and the view editor give it, for the viewpoint's hint.
- **`apps/web/src/workbench/panels.tsx`:** the last placeholder and its text are gone.
- **`apps/web/src/icons.tsx`, `styles.css`:** in the dark theme, Archi's black icons get a light backing, so that they stay legible in the tree, the properties, and the hints.
- **Tests:**
  - **`scripts/lib/archi-hints.test.mjs`:**
    - the parsing of registrations and properties;
    - the body of a page, and the refusal of scripts, attributes, links, and pages without a body;
    - that every element and relationship type, the folder, the model, the view, the sketch, and every viewpoint has a hint;
    - the titles.
  - **`apps/web/test/hints.test.tsx`:**
    - the keys of HintsView;
    - no selection;
    - a concept's hint with its title and icon;
    - a viewpoint's hint and the general view hint;
    - nothing for an object without a hint.
  - **`apps/web/test/views.test.tsx`:** the properties title is found apart from the hint's heading.
- **Documentation:**
  - `docs/testing.md`: the hints generator;
  - `THIRD_PARTY_NOTICES.md`: the generated hints and the rebuilt panel;
  - `docs/todo.md`: workset 9 done, and the next step.

## Validation

- **Tests:** 54 web tests, two runs in a row without failures or noise; the 4 tests of the generator.
- **In headless Chromium,** against the smoke stack through the dev server, in the dark theme:
  - the Layered View in the tree showed "Layered Viewpoint";
  - Client showed "Business Actor" with its category and examples;
  - the icons are legible with their light backing.
- **`pnpm check`:** passed with 857 tests:
  - the generate check, now with the hints (109);
  - typecheck, lint, and format;
  - dependency rules (261 modules);
  - tests and performance.
- **Build:** the hints load as a chunk of their own (49 kB, 12 kB gzipped); the workbench chunk is 665 kB.
- **Integration smoke:** 41/41 steps passed on a fresh smoke stack, with HealthyData at `main` `a896b3c` (`pnpm healthydata:check`: preview and test OK).
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a896b3c`.

## Known limitations and follow-up work

- **Not yet built:**
  - the "Pin" action;
  - hints for palette tools and diagram components;
  - Archi's cheat sheets.
- **The hints are English, as Archi ships them.** A translated catalogue would need translated pages too (decision G).
