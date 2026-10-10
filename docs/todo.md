# Todo

The single source for the current state of work. Updated at the start and end of every workset (see `AGENTS.md`). To resume after an interruption: read this file, check `git status`, and continue with the next step.

Last updated: 2026-10-10

## Current

- **Iteration:** 7, workbench, model tree, and properties (read-only) ([development-plan.md](development-plan.md))
- **Branch:** `iteration07`, from `main` at `432f48c` (2026-10-10, asked for by the user)
- **HealthyData:** `main` `a896b3c`, with incremental validation and a worker heap of 2048 MB in both stacks
- **Preview:** install profile `demo` (Archisurance), since 2026-10-10 at the user's request

Iteration 6 is merged through pull request [#9](https://github.com/SynArch-NL/WebArchi/pull/9) (`432f48c`); decision C is taken ([ADR-0012](adr/0012-diagram-engine.md)). Its worksets are described in the development plan and in `commit-summaries/commit-summary-iteration06-*.md`.

## Worksets of iteration 7

All commit summaries are in [commit-summaries/](commit-summaries/). Every screen part follows the GUI slice protocol (development agreements §11): screen intent, information architecture, contract matrix, app-api slice, mock/fixture slice, GUI slice, and validation.

| # | Workset | Status | Commit summary |
| --- | --- | --- | --- |
| 1 | Refine iteration 7 into worksets: the screen intents, the contract matrix, the Archi sources, and the libraries of technology choices §4 | done | `commit-summary-iteration07-refinement.md` |
| 2 | Remove JointJS from the web app (ADR-0012): the spike page keeps the own engine, and `pnpm measure:engines` measures it alone | done | `commit-summary-iteration07-remove-jointjs.md` |
| 3 | The contracts of the workbench: the app-api client generated from the app-api's OpenAPI (types, a contract check, and MSW fixtures in the same shape); the folder's documentation and properties; the end types of a relationship in the tree (for the viewpoint filter); and a limit with a count on the search (backlog) | done | `commit-summary-iteration07-contracts.md` |
| 4 | The workbench shell: dockable panels (model tree, editor area with tabs, properties, outline, hints) with `dockview`; the model library as the start screen, with import (upload) and export (download) of `.archimate`; TanStack Query; an i18n structure with English (decision G, proposed) | done | `commit-summary-iteration07-workbench-shell.md` |
| 5 | The model tree: Archi's folders and order, icons per concept type (generated from Archi's icons), italics for concepts that no view shows, lazy folders, virtualisation, keyboard, and selection that drives the properties and hints | done | `commit-summary-iteration07-model-tree.md` |
| 6 | The tree filters: Archi's search filter (name, documentation, properties, specializations, element and relationship types, views) and the viewpoint filter, which greys what the viewpoint of the active view does not allow | done | `commit-summary-iteration07-tree-filters.md` |
| 7 | The properties panel: the tabs Main (name, documentation as Markdown), Properties (user properties), and Analysis (model relations and "used in views", both clickable) for the model, folders, concepts, and views | done | `commit-summary-iteration07-properties.md` |
| 8 | Views in the editor area: a view opens read-only in a tab, drawn by the own engine, with pan and zoom and selection linked to the tree and the properties; the outline panel shows the active view | done | `commit-summary-iteration07-views.md` |
| 9 | The hints panel: Archi's hint pages generated into an asset (a generator in `scripts/`, MIT notice), shown for the selected concept type | done | `commit-summary-iteration07-hints.md` |
| 10 | GUI tests: Playwright on desktop against the smoke stack (tree, search, properties, a view, hints, import and export), the visual check, a smoke step for the workbench, and Playwright in CI | done | `commit-summary-iteration07-gui-tests.md` |
| 11 | Iteration close: plan update, acceptance, ADR-0013 for decision G, full smoke suite, pull request with GitHub review | done | `commit-summary-iteration07-close.md` |
| R | The fixes of the 11 findings of the review of pull request [#10](https://github.com/SynArch-NL/WebArchi/pull/10), each with a regression test | done | `commit-summary-iteration07-review-fixes.md` |

**The reference model** is Archisurance (the demo model): the acceptance asks that tree and properties show it completely and that search results equal Archi's for the same searches.

## Waiting for the user

- **Reference exports from Archi** (the user will make them, 2026-10-10; iteration 8 needs them for its pixel comparison). For the comparison of the drawing with Archi's own pixels (archi-analysis §4.3). In Archi 5.x:
  1. open `archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate`;
  2. open the views Layered View (`4056`), Business Function View (`3722`), and Actor Cooperation View (`4165`), and export each with *File > Export > View As Image…* (or right-click on the canvas), format *SVG Image*, at 100%;
  3. place the files in `packages/notation/test/fixtures/archi-exports/` as `layered-view.svg`, `business-function-view.svg`, and `actor-cooperation-view.svg`.
- **Decision G:** the UI language. [ADR-0013](adr/0013-ui-language.md) proposes English with the i18n structure, as built in iteration 7. Accept it, or choose Dutch or both.
- **The pull request of iteration 7** ([#10](https://github.com/SynArch-NL/WebArchi/pull/10), `iteration07` to `main`): reviewed on GitHub, and all 11 findings are fixed (`commit-summary-iteration07-review-fixes.md`). Merge it after green CI, or ask for the merge.
- **The GUI tests in CI:** their first run in CI is in this pull request.

## Next step

Iteration 7 is complete; waiting for the user (see above). After the merge, iteration 8 (complete view rendering, milestone M1) starts with its refinement into worksets: read its section in the development plan and what iteration 7 left it.

## Decisions taken

| Decision | Outcome | Record |
| --- | --- | --- |
| A | Diagrams stored as triples, as ADR-0007 maps them | [ADR-0008](adr/0008-diagram-storage.md) |
| B | The current state with provenance as the last change; no history in the validated dataset | [ADR-0009](adr/0009-current-state-with-provenance.md) |
| E | Several models per dataset within a capacity budget of 200,000 triples (raised from 120,000 by the user on 2026-10-09); option 1 stays since HealthyData validates incrementally | [ADR-0010](adr/0010-models-per-dataset.md) |
| C | The diagram engine: an own SVG engine (`packages/diagram`) on the notation package; JointJS leaves the web app at the start of iteration 7 | [ADR-0012](adr/0012-diagram-engine.md) |
| D | Relationship rules as data in OneDB, enforced in the app-api | [ADR-0003](adr/0003-relationship-rules-as-data.md) |
| NS | Own vocabularies `am:` and `mdl:` under `https://synarch.nl/ns/`, aligned to `purl.org/archimate`; instance base configurable, default `https://synarch.nl/id/` | [ADR-0005](adr/0005-rdf-namespaces.md) |
| K | Images in OneDB, at most 2 MiB each: SVG images as their SVG source (`xsd:string`), other images as `xsd:hexBinary`; new images preferably SVG (revised by the user on 2026-10-09) | [ADR-0007](adr/0007-rdf-mapping-of-models.md) |
| R | Hybrid kitchen sink model: written by the agent, opened, checked, and saved again by the user in Archi 5.x desktop | development plan §5, iteration 3 |
| I | Commit summaries in `docs/commit-summaries/` | [ADR-0004](adr/0004-commit-summaries-folder.md) |

## Backlog

Known follow-up work from earlier commit summaries, not yet scheduled in an iteration:

- Branch protection for `main` in GitHub (pull request required, CI green).
- Switch to Node 26 LTS once it is available; Node 25+ no longer ships corepack (ADR-0002).
- Add knip and Renovate with the first shared packages.
- Decide the licence of WebArchi itself.
- Check the licence terms of the Open Group XSDs before redistribution (iteration 17).
- The `xsd:string` bug of rdf-validation 0.1.1 is reported upstream (2026-10-09, with the user's approval): issue [rdf-ext/rdf-validation#17](https://github.com/rdf-ext/rdf-validation/issues/17) and pull request [rdf-ext/rdf-validation#18](https://github.com/rdf-ext/rdf-validation/pull/18), from the fork `SynArch-NL/rdf-validation`. Follow them; return to `sh:datatype xsd:string` once a fixed release reaches shacl-engine and HealthyData (`commit-summary-iteration04-string-shapes.md`, analysis in `commit-summary-iteration04-rdf-validation-analysis.md`).
- Before the editing iterations (iteration 9): under the install variant `demo`, every update restores the demo model to the file, so edits to it would not survive an update. Decide then whether the demo model is installed only when it is missing, or stays a fixture (`commit-summary-iteration04-followup-review-fixes.md`).
- Iteration 8: apply the label expressions of folders to the text and order of the model tree (`getAncestorFolderRenderText` of Archi's `TreeModelViewer`), with the port of the label expressions (`commit-summary-iteration07-model-tree.md`).
- Iteration 8: measure opening a view in the workbench for its budget of 500 objects; the spike page and `pnpm measure:engines` of iteration 6 left in workset 8 of iteration 7 (`commit-summary-iteration07-views.md`).
- HealthyData accepts inserts through `POST /triples` and `POST /triples/batch` without the mutation token; only `POST /triples/transaction` requires it. The stacks listen on `127.0.0.1` only; production hosting (iteration 22) has to close this, generically in HealthyData or in the network.
